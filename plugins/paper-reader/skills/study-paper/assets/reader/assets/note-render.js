'use strict';
// Keep all Markdown transformations in the display layer. No resource URLs
// are fetched directly from pasted HTML or the contents of a notebook.
window.noteRich=(()=>{
  const {Prism,footnotes,Turndown,gfm}=NotePackages;
  const colors={yellow:'#ffdf80',green:'#95e4bc',blue:'#9ed2ff',pink:'#ffafc7'};
  const esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
  let resource,notify;
  const images=new Map(),formulas=new Map();
  function local(href) {
    try {
      const s=decodeURIComponent(href).replace(/^(\.\/)+/,'');
      if(s.length>512 || /[:\\\0]/.test(s) || s.split('/').some(p=>!p||p.startsWith('.'))) return '';
      return s;
    } catch {return '';}
  }
  function image(path,label) {
    const src=local(path),alt=label.match(/^(.*?)(?:\|(\d{1,4})(?:x(\d{1,4}))?)?$/s);
    if(!src || !/\.(?:png|jpe?g|webp|gif)$/i.test(src))
      return '<span class="missing-image" title="仅加载笔记目录内的本地图片">'+esc(label||path)+'</span>';
    const size=alt[2]?' width="'+alt[2]+'"'+(alt[3]?' height="'+alt[3]+'"':''):'';
    return '<img class="note-image" data-note-image="'+esc(src)+'" alt="'+esc(alt[1]||'图片')+'"'+size+'>';
  }
  async function fill(el) {
    const path=el.dataset.noteImage;
    if(!resource || el.src || el.dataset.loading) return;
    el.dataset.loading='1';
    try {
      if(!images.has(path)) {
        if(images.size>=12) images.delete(images.keys().next().value);
        images.set(path,resource({image:path}).then(r=>r.url));
      }
      const url=await images.get(path);
      if(!url?.startsWith('data:image/')) throw Error();
      el.src=url;
      el.title=path+' · 单击编辑路径和宽度';
      await el.decode();
      el.closest('.note-surface')?.cm?.requestMeasure();
    } catch {
      images.delete(path);
      el.removeAttribute('src');
      el.title='暂时无法读取 '+path;
      el.classList.add('missing-image');
    } finally {delete el.dataset.loading;}
  }
  function connect(api,toast) {
    resource=api;notify=toast;
    const match='img[data-note-image]';
    new MutationObserver(list=>{
      for(const m of list) for(const el of m.addedNodes) if(el.nodeType===1) {
        if(el.matches(match)) fill(el);
        else if(el.closest('.prose,.note-surface,#notebook,#ink-tool')) el.querySelectorAll(match).forEach(fill);
      }
    }).observe(document.body,{childList:true,subtree:true});
    const refresh=()=>document.querySelectorAll(match).forEach(fill);
    addEventListener('online',refresh);
    addEventListener('focus',refresh);
    refresh();
    document.addEventListener('click',async e=>{
      const a=e.target.closest('a[data-note-link],.footnote-ref a,.footnote-backref');
      if(!a) return;
      e.preventDefault();e.stopPropagation();
      if(a.dataset.noteLink) {
        try {
          if((await resource({open:a.dataset.noteLink})).status==='opened') return;
        } catch {}
        toast('无法打开本地文件，请检查笔记旁的相对路径');
      } else {
        const node=a.closest('.prose')?.querySelector('#'+CSS.escape(a.hash.slice(1)));
        node?.scrollIntoView({block:'center'});
        node?.animate([{background:'var(--tint)'},{background:'transparent'}],900);
      }
    },true);
  }
  function dataURL(file) {
    return new Promise((resolve,reject)=>{
      const r=new FileReader();
      r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(file);
    });
  }
  async function upload(files) {
    const paths=[];
    for(const f of files) {
      if(!/^image\/(png|jpe?g|webp|gif)$/i.test(f.type)||f.size>16*1024*1024)
        throw Error('支持 16 MB 以内的 PNG、JPEG、WebP、GIF 图片');
      const {path}=await resource({upload:await dataURL(f)});
      const alt=f.name.replace(/\.[^.]+$/,'').replace(/[\\[\]|\r\n]/g,' ').trim()||'图片';
      paths.push('!['+alt+']('+path+')');
    }
    return paths.join('\n\n');
  }
  function warn(s){notify?.(s);}

  // Resolve labels per document, including forward references. The tag is
  // derived again on each parse, independently of which widgets are mounted.
  function resolveMath(tokens) {
    const items=tokens.flatMap(t=>t.type==='reader_math'?[t]:(t.children||[]).filter(x=>x.type==='reader_math'));
    const labels=new Map();
    let n=0;
    for(const item of items) {
      const id=item.content.match(/\\label\{([^{}]+)\}/)?.[1];
      if(!id) continue;
      const tag=item.content.match(/\\tag\*?\{([^{}]+)\}/)?.[1];
      const name=tag||String(++n);
      labels.set(id,name);
      item.number=!tag&&item.block?name:'';
    }
    for(const item of items) {
      item.tex=item.content.replace(/\\label\{[^{}]+\}/g,'').replace(/\\(eqref|ref)\{([^{}]+)\}/g,
        (_,cmd,id)=>cmd==='eqref'?'('+(labels.get(id)||'??')+')':labels.get(id)||'??');
      if(item.number) item.tex+='\\tag{'+item.number+'}';
    }
  }
  function fallback(tex,display) {
    const key=JSON.stringify([tex,display]);
    if(formulas.has(key)) return formulas.get(key);
    if(tex.length>12000||/\\(?:href|url|style|class|cssId|includegraphics|require|html\w*)\b/.test(tex)) throw Error();
    const html=NoteJax.render(tex,display);
    if(!html.includes('<svg')||html.includes('merror')) throw Error();
    if(formulas.size>60) formulas.clear();
    const result='<span class="note-jax" data-tex="'+esc(tex)+'">'+html+'</span>';
    formulas.set(key,result);
    return result;
  }
  function language(name) {
    const alias={sh:'bash',shell:'bash',zsh:'bash',python3:'python',py:'python',tex:'latex',f90:'fortran','c++':'cpp',jl:'julia'};
    name=name.trim().split(/\s/)[0].toLowerCase();
    name=Object.hasOwn(alias,name)?alias[name]:name;
    return Object.hasOwn(Prism.languages,name)&&typeof Prism.languages[name]==='object'?name:null;
  }
  function codeMarks(block,doc) {
    const lang=language(block.info);
    if(!lang || block.content.length>120000) return [];
    const marks=[],[a,b]=block.map;
    let row=a+2,col=0;
    function walk(token,kind) {
      if(Array.isArray(token)) return token.forEach(t=>walk(t,kind));
      if(typeof token!=='string') return walk(token.content,token.type);
      for(const [i,text] of token.split('\n').entries()) {
        if(i) {row++;col=0;}
        if(row>b || !text) continue;
        const line=doc.line(row),start=line.from+col;
        if(kind && col+text.length<=line.length) marks.push([start,start+text.length,kind]);
        col+=text.length;
      }
    }
    try {walk(Prism.tokenize(block.content,Prism.languages[lang]));} catch {return [];}
    return marks;
  }
  function install(md) {
    md.use(footnotes);
    md.renderer.rules.footnote_caption=(tokens,i)=>'['+(tokens[i].meta.id+1)+']';
    md.options.highlight=(s,name)=>{
      const lang=language(name);
      try {return lang&&s.length<120000?Prism.highlight(s,Prism.languages[lang],lang):'';} catch {return '';}
    };
    md.renderer.rules.image=(tokens,i)=>image(tokens[i].attrGet('src'),tokens[i].content);
    md.inline.ruler.before('emphasis','note_mark',(state,silent)=>{
      const start=state.pos,src=state.src;
      if(src[start]!=='='&&src[start]!=='<') return false;
      const marker=src.startsWith('==',start)?['==']:src.slice(start,start+65).match(/^<mark style="background-color: (#[0-9a-f]{6})">/i);
      if(!marker || marker[1]&&!Object.values(colors).includes(marker[1])) return false;
      const close=marker[1]?'</mark>':'==',left=start+marker[0].length;
      const end=src.indexOf(close,left);
      if(end<=left||end+close.length>state.posMax||/[\r\n]/.test(src.slice(left,end))) return false;
      if(!silent) {
        const open=state.push('mark_open','mark',1);
        const color=marker[1]||colors.yellow;
        open.attrSet('style','--note-color:'+color);
        open.meta={start,left,right:end,end:end+close.length,color};
        const max=state.posMax;
        state.pos=left;state.posMax=end;md.inline.tokenize(state);state.posMax=max;
        state.push('mark_close','mark',-1);
      }
      state.pos=end+close.length;
      return true;
    });
    for(const name of ['image','footnote_ref','footnote_inline']) {
      const rule=md.inline.ruler.__rules__.find(t=>t.name===name).fn;
      md.inline.ruler.at(name,(state,silent)=>{
        const start=state.pos;
        if(!rule(state,silent)) return false;
        if(!silent) {
          const t=state.tokens.at(-1);
          t.meta={...t.meta,start,end:state.pos};
        }
        return true;
      });
    }
  }
  // Parse clipboard HTML in an inert template. Only emit Markdown, never HTML.
  const converter=new Turndown({headingStyle:'atx',codeBlockStyle:'fenced',bulletListMarker:'-'});
  converter.use(gfm);
  converter.remove(['script','style','iframe','object','embed','noscript','svg','video','audio']);
  converter.addRule('formula',{filter:node=>node.classList.contains('katex')||node.classList.contains('note-jax'),
    replacement:(s,n)=>{const tex=n.dataset.tex||n.querySelector('annotation')?.textContent;return tex?'$'+tex+'$':s;}});
  converter.addRule('skipExternalImages',{filter:'img',replacement:(_,node)=>node.getAttribute('alt')||''});
  function fragment(html) {
    const t=document.createElement('template');
    t.innerHTML=html;
    t.content.querySelectorAll('script,style,iframe,object,embed,link,meta,form,button,input,svg').forEach(n=>n.remove());
    return t.content;
  }
  function matrix(data) {
    const html=data.getData('text/html');
    if(html) {
      const table=fragment(html).querySelector('table');
      if(table) return Array.from(table.rows,row=>Array.from(row.cells,cell=>converter.turndown(cell).replace(/\s*\n\s*/g,' ')));
    }
    const text=data.getData('text/plain');
    if(text.includes('\t')||/\r?\n./.test(text)) return text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(line=>line.split('\t'));
  }
  function tableText(rows) {
    rows.splice(1,0,rows[0].map(()=>'---'));
    return rows.map(row=>'| '+row.map(s=>s.replace(/(?<!\\)\|/g,'\\|')).join(' | ')+' |').join('\n');
  }
  function paste(data) {
    const html=data.getData('text/html');
    if(!html || html.length>2000000) return '';
    const root=fragment(html);
    if(!root.querySelector('h1,h2,h3,h4,h5,h6,p,li,blockquote,a,b,strong,em,i,s,del,code,pre,table')) return '';
    if(root.querySelector('.cm-line,.note-surface')) return '';
    const table=root.querySelector('table');
    if(table && root.textContent.trim()===table.textContent.trim()) {
      const rows=matrix(data);
      if(rows.length) return tableText(rows);
    }
    return converter.turndown(root);
  }
  return {colors,esc,local,connect,upload,fill,install,resolveMath,fallback,codeMarks,image,warn,matrix,tableText,paste};
})();
