'use strict';
// Note bodies are ordinary Markdown. Quoted passages carry their source key and
// offset in the optional link title, so the file can be edited without a sidecar.
window.noteFormat=(()=>{
  const md=window.markdownit({html:false,breaks:true,linkify:false}).disable(['autolink']);
  const rich=window.noteRich;
  rich.install(md);
  const closeFor={'$$':'$$','\\[':'\\]','\\(':'\\)','$':'$'};
  const delimiters=Object.keys(closeFor);
  function mathEnd(src,body,close,limit) {
    for(let at=body;;) {
      const end=src.indexOf(close,at);
      if(end<0 || end+close.length>limit) return -1;
      let p=end;
      while(p>body && src[p-1]==='\\') p--;
      if((end-p)%2===0) return end;
      at=end+close.length;
    }
  }
  md.inline.ruler.before('escape','reader_math',(state,silent)=>{
    const start=state.pos, src=state.src;
    const open=delimiters.find(k=>src.startsWith(k,start));
    if(!open) return false;
    const close=closeFor[open], body=start+open.length;
    const end=mathEnd(src,body,close,state.posMax);
    if(end<=body) return false;
    if(!silent) {
      const token=state.push('reader_math','',0);
      token.content=src.slice(body,end);
      token.block=open==='$$'||open==='\\[';
      token.meta={start,end:end+close.length,open,close};
    }
    state.pos=end+close.length;
    return true;
  });

  // A display can start as $$x$$ and grow across lines. Protect blank
  // lines and TeX operators such as "+ y" from Markdown's list parser.
  md.block.ruler.before('fence','reader_display',(state,start,end,silent)=>{
    const from=state.bMarks[start]+state.tShift[start];
    const open=state.src.slice(from,from+2);
    if(open!=='$$' && open!=='\\[') return false;
    const close=closeFor[open];
    const pos=mathEnd(state.src,from+open.length,close,state.eMarks[end-1]);
    if(pos<0) return false;
    const to=pos+close.length;
    let last=start;
    while(state.eMarks[last]<to) last++;
    // Leave displays surrounded by other text to the inline parser.
    if(state.src.slice(to,state.eMarks[last]).trim()) return false;
    if(silent) return true;
    const token=state.push('reader_math','',0);
    token.block=true;
    token.map=[start,last+1];
    const display=state.getLines(start,last+1,state.blkIndent,false).trim();
    token.content=display.slice(open.length,-close.length).replace(/^[ \t]*\n|\n[ \t]*$/g,'');
    token.meta={from,to,open,close};
    state.line=last+1;
    return true;
  },{alt:['paragraph']});

  // markdown-it 14 does not publish inline source maps. Wrap just these four
  // built-in rules on our local parser to record their original input spans.
  // The parser still decides escapes, nesting, link titles and delimiter pairs.
  const rules=md.inline.ruler;
  for(const name of ['backticks','link','emphasis','strikethrough']) {
    const parse=rules.__rules__.find(r=>r.name===name).fn;
    rules.at(name,(state,silent)=>{
      if(silent || !state.env.spans) return parse(state,silent);
      const start=state.pos,first=state.tokens.length+(state.pending?1:0);
      if(!parse(state,silent)) return false;
      const t=state.tokens[first];
      if(!t) return true; // unmatched backticks
      if(name==='link') {
        t.meta={start,end:state.pos,labelEnd:md.helpers.parseLinkLabel(state,start,true)};
      } else if(name==='backticks') {
        t.meta={start,end:state.pos};
      } else {
        // Emphasis is resolved later, one token per marker at this point.
        let offset=start;
        for(let i=first;i<state.tokens.length;i++) {
          const marker=state.tokens[i];
          marker.meta={offset};
          offset+=marker.content.length;
        }
      }
      return true;
    });
  }

  // Inline tokens use offsets in the stripped paragraph, not the document.
  // Map each line back independently for lists, repeated table cells and quotes.
  md.core.ruler.after('inline','reader_offsets',state=>{
    rich.resolveMath(state.tokens);
    const {src,env}=state,lines=src.split('\n'),starts=[];
    let at=0,row,column=0;
    for(const line of lines) {starts.push(at);at+=line.length+1;}
    function math(t,from,to) {
      const {open,close}=t.meta;
      if(from==null || to==null || !src.startsWith(open,from) || !src.startsWith(close,to-close.length)) return;
      t.meta.from=from;
      env.math?.push({from,to,open,close,content:t.content,tex:t.tex,block:t.block});
    }
    for(const token of state.tokens) {
      if(token.type==='tr_open') {row=token.map?.[0];column=0;}
      if(token.type==='tr_close') row=undefined;
      if(token.type==='reader_math') math(token,token.meta.from,token.meta.to);
      if(token.type!=='inline') continue;
      const first=token.map?.[0]??row;
      if(first===undefined) continue;
      let pos=0;
      const map=token.content.split('\n').map((text,i)=>{
        const n=first+i,line=lines[n]||'';
        // Table parsing removes the escape before a literal pipe.
        const raw=row!==undefined?text.replaceAll('|','\\|'):text;
        const offset=line.indexOf(raw,row===undefined?0:column);
        if(row!==undefined && offset>=0) column=offset+raw.length;
        const point={pos,offset:offset<0?null:starts[n]+offset,escaped:raw!==text?text:null};
        pos+=text.length+1;
        return point;
      });
      function absolute(offset) {
        const line=map.findLast(m=>m.pos<=offset);
        if(line?.offset==null) return null;
        const i=offset-line.pos;
        const skipped=line.escaped?line.escaped.slice(0,i).split('|').length-1:0;
        return line.offset+i+skipped;
      }
      function add(type,start,end,head,tail,extra) {
        const from=absolute(start), to=absolute(end);
        const left=absolute(head),right=absolute(tail);
        if([from,to,left,right].some(x=>x==null) || !(from<left && left<=right && right<to)) return;
        env.spans.push({type,from,to,left,right,...extra});
      }
      const stack=[];
      for(const t of token.children) {
        const meta=t.meta;
        if(t.type==='reader_math') math(t,absolute(meta.start),absolute(meta.end));
        if(!env.spans || !meta) continue;
        if(t.type==='mark_open') {
          add('mark',meta.start,meta.end,meta.left,meta.right,{color:meta.color});
        } else if(t.type==='footnote_ref'||t.type==='image') {
          const from=absolute(meta.start),to=absolute(meta.end);
          if(from!=null&&to>from) env.spans.push(t.type==='image'?
            {type:'image',from,to,path:t.attrGet('src'),alt:t.content}:
            {type:'footnote',from,to,id:meta.id,label:meta.label});
        } else if(t.type==='link_open') {
          add('link',meta.start,meta.end,meta.start+1,meta.labelEnd,
            {href:t.attrGet('href'),title:t.attrGet('title')||''});
        } else if(t.type==='code_inline') {
          const a=meta.start+t.markup.length,b=meta.end-t.markup.length;
          const pad=/^ [\s\S]* $/.test(token.content.slice(a,b)) && t.content.trim()?1:0;
          add('code',meta.start,meta.end,a+pad,b-pad);
        } else if(['em_open','strong_open','s_open'].includes(t.type)) {
          // The second star of ** becomes strong_open; the first closing
          // star becomes strong_close. Single emphasis uses one marker.
          stack.push(meta.offset-(t.type==='strong_open'?1:0));
        } else if(['em_close','strong_close','s_close'].includes(t.type)) {
          const start=stack.pop(),len=t.markup.length;
          if(start!=null) add(t.tag,start,meta.offset+len,start+len,meta.offset);
        }
      }
    }
  });

  function equation(t,preview=false) {
    try {
      return katex.renderToString(t.tex??t.content,{displayMode:t.block,throwOnError:true,strict:'ignore',trust:false,maxExpand:600,maxSize:20});
    } catch {
      try {return rich.fallback(t.tex??t.content,t.block);} catch {}
      if(preview) return '<span class="math-unfinished">公式暂时无法预览</span>';
      return '<code class="math-warning">'+md.utils.escapeHtml(t.content)+'</code>';
    }
  }
  md.renderer.rules.reader_math=(tokens,i)=>{
    const t=tokens[i],from=t.meta.from,formula=equation(t);
    if(from===undefined) return formula;
    return '<span class="note-math'+(t.block?' math-block':'')+'" data-math="'+from+
      '" role="button" tabindex="0">'+formula+'</span>';
  };
  function linkInfo(href,title) {
    const m=href.match(/^(?:\.\.\/index\.html)?#([\w.-]+)$/);
    if(m) return {source:m[1],anchor:/^[\w./-]+:\d+$/.test(title)?title:null};
    const path=rich.local(href);
    if(/\.(md|markdown|pdf)$/i.test(path)) return {path};
    return /^https?:\/\//i.test(href)?{href}:null;
  }
  md.renderer.rules.link_open=(tokens,i,opts,env,self)=>{
    const t=tokens[i],link=linkInfo(t.attrGet('href'),t.attrGet('title')||'');
    if(link?.source) {
      t.attrSet('data-source',link.source);
      if(link.anchor) {
        t.attrSet('data-anchor',link.anchor);
        t.attrSet('title','回到论文原句');
        t.attrSet('class','source-link');
      }
    } else {
      if(link?.path) t.attrSet('data-note-link',link.path);
      if(!link||link.path) t.attrSet('href','#');
      t.attrSet('target','_blank');
      t.attrSet('rel','noopener noreferrer');
    }
    return self.renderToken(tokens,i,opts);
  };
  function citations(text) {
    const re=/^> \[.*?\]\(\.\.\/index\.html#([\w.-]+) "([\w./-]+):(\d{1,16})"\)\n((?:> [^\n]*(?:\n|$))+)/gm;
    return Array.from(text.matchAll(re),m=>({id:m[1],key:m[2],from:Number(m[3]),text:m[4].replace(/^> /gm,'').trimEnd()}));
  }
  function scan(text) {
    const env={math:[],spans:[]};
    const blocks=md.parse(text,env);
    for(const math of env.math) {
      math.type='math';
      env.spans.push(math);
    }
    env.spans.sort((a,b)=>a.from-b.from || b.to-a.to);
    return {math:env.math,spans:env.spans,blocks};
  }
  let docId=0;
  return {citations,html:s=>md.render(s,{docId:'note'+(++docId)}),equation,scan,linkInfo,
    renderCell:t=>md.renderer.renderInline(t.children,md.options,{}),
    previewCell:s=>md.renderInline(s)};
})();

window.noteToolbar=function(icon) {
    const shortcut=window.readerPaths?.shortcut || ((k,sp)=>'⌘'+(sp?' ':'')+k);
    const toolbar=document.createElement('div');
    toolbar.className='nb-format';
    toolbar.setAttribute('role','group');
    toolbar.setAttribute('aria-label','格式与显示方式');
    toolbar.innerHTML='<button data-format="heading" aria-label="标题" title="标题">H</button>'+
      '<button data-format="bold" aria-label="粗体" title="粗体  '+shortcut('B',true)+'"><b>B</b></button>'+
      '<button data-format="inline" aria-label="行内公式" title="行内公式  Ctrl M"><i>x</i>²</button>'+
      '<button data-format="block" aria-label="独立公式" title="独立公式  Ctrl Shift M">'+icon('math')+'</button>'+
      '<button data-format="table" aria-label="插入表格" title="插入表格">'+
      '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14.5h18M10 9v11"/></svg></button>'+
      '<button data-format="image" aria-label="插入图片" title="插入图片，也可拖入或粘贴">'+
      '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m4 18 6-6 4 4 3-3 4 4"/></svg></button>'+
      '<button data-view="edit" aria-label="切换 Markdown 源码" title="Markdown 源码">'+
      '<svg viewBox="0 0 24 24"><path d="m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16"/></svg></button>'+
      '<button data-view="preview" aria-label="切换预览" title="预览">'+
      '<svg viewBox="0 0 24 24"><path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button>';
    return toolbar;
};

// CodeMirror holds one unmodified Markdown document. Replacements affect
// presentation only, so copying, undo, selection and saving always use TeX.
window.createNoteEditor=(()=>{
  const {EditorState,StateEffect,StateField,EditorView,WidgetType,Decoration,
    keymap,standardKeymap,history,historyKeymap,placeholder}=ReaderCM;
  const fmt=window.noteFormat;
  const tables=window.noteTables;
  const focus=StateEffect.define(), raw=StateEffect.define();
  const mark=Decoration.mark({class:'math-source'});
  // A long saved note scrolls in the list. Once opened, it can also scroll
  // inside the editor. Align the caret after CodeMirror measures both boxes.
  function align(view,pos,y) {
    if(!Number.isFinite(y)) return;
    requestAnimationFrame(()=>requestAnimationFrame(()=>{
      if(!view.dom.isConnected || view.state.selection.main.head!==pos) return;
      const caret=view.coordsAtPos(pos);
      if(!caret) return;
      const box=view.scrollDOM, bounds=box.getBoundingClientRect();
      const target=Math.min(bounds.bottom-28,Math.max(bounds.top+8,y));
      const before=box.scrollTop;
      box.scrollTop+=caret.top-target;
      if(view.state.field(layout).active?.block) view.requestMeasure(previewScroll);
      const list=view.dom.closest('#nb-list');
      if(list) list.scrollTop+=caret.top-(box.scrollTop-before)-y;
    }));
  }
  function reveal(view,m,y) {
    const table=view.state.field(layout).parsed.tables.find(t=>m.from>=t.from && m.to<=t.to);
    if(table) {
      view.dispatch({selection:{anchor:table.to},effects:raw.of(false),scrollIntoView:true});
      const open=()=>tables.openAt(view,table,m.to-m.close.length);
      if(!open()) requestAnimationFrame(open);
      return;
    }
    const start=m.from+m.open.length;
    const pos=start+view.state.sliceDoc(start,m.to-m.close.length).trimEnd().length;
    view.focus();
    view.dispatch({selection:{anchor:pos},effects:[focus.of(true),raw.of(false)],scrollIntoView:true});
    align(view,pos,y);
  }
  class Formula extends WidgetType {
    constructor(m) {super();this.math=m;}
    eq(other) {
      const a=this.math,b=other.math;
      return a.from===b.from && a.to===b.to && a.open===b.open && a.content===b.content && a.tex===b.tex;
    }
    toDOM(view) {
      const m=this.math, node=document.createElement('span');
      node.className='note-math'+(m.block?' math-block':'');
      node.dataset.math=m.from;
      node.innerHTML=fmt.equation(m);
      node.onmousedown=e=>{if(e.button===0) e.preventDefault();};
      node.onclick=e=>{e.preventDefault();reveal(view,m,node.getBoundingClientRect().top);};
      return node;
    }
  }
  // Live displays sit below the closing delimiter. They have no source
  // range and never participate in Markdown selection, history or saving.
  class MathPreview extends WidgetType {
    constructor(math) {super();this.math=math;}
    eq(other) {return this.math.content===other.math.content && this.math.tex===other.math.tex;}
    toDOM() {
      const node=document.createElement('div');
      node.className='math-preview';
      node.setAttribute('aria-hidden','true');
      node.innerHTML=fmt.equation(this.math,true);
      return node;
    }
  }
  // The arrow owns navigation. The caption remains native CodeMirror
  // text, so a click, drag, or arrow key can enter even a one-character link.
  class OpenLink extends WidgetType {
    constructor(span,info) {super();this.span=span;this.info=info;}
    eq(other) {
      const a=this.span,b=other.span;
      return a.from===b.from && a.href===b.href && a.title===b.title;
    }
    toDOM() {
      const {span,info}=this;
      const a=document.createElement('a');
      a.className='md-open';
      a.dataset.openLink=span.from;
      a.href=info.path?'#':span.href;
      if(info.path) a.dataset.noteLink=info.path;
      a.draggable=false;
      if(info.source) {
        a.dataset.source=info.source;
        if(info.anchor) a.dataset.anchor=info.anchor;
        a.title='回到论文原句';
      } else {
        a.target='_blank';
        a.rel='noopener noreferrer';
        a.title='打开链接 · '+span.href;
      }
      a.setAttribute('aria-label',a.title);
      a.textContent='↗';
      a.onmousedown=e=>e.preventDefault();
      return a;
    }
  }
  const hide=Decoration.replace({});
  const styles=Object.fromEntries(['strong','em','s','code'].map(tag=>[
    tag,Decoration.mark({tagName:tag,class:'md-'+tag})
  ]));
  class Media extends WidgetType {
    constructor(span){super();this.span=span;}
    eq(o){return JSON.stringify(this.span)===JSON.stringify(o.span);}
    toDOM(view) {
      const s=this.span,el=document.createElement('span');
      if(s.type==='image') {
        el.className='note-figure';el.dataset.span=s.from;
        el.innerHTML=noteRich.image(s.path,s.alt);
        el.onmousedown=e=>e.preventDefault();
        el.onclick=()=>{view.focus();view.dispatch({selection:{anchor:s.from+2},scrollIntoView:true});};
      } else {
        el.className='note-ref';
        el.textContent=String(s.id+1);
        el.title='转到脚注';
        el.onmousedown=e=>e.preventDefault();
        el.onclick=()=>{
          const doc=view.state.doc;
          const n=s.label?doc.toString().split('\\n').findIndex(l=>l.trimStart().startsWith('[^'+s.label+']:')):-1;
          view.focus();
          view.dispatch({selection:{anchor:n<0?s.from+2:doc.line(n+1).from},scrollIntoView:true});
        };
      }
      return el;
    }
  }
  function inline(ranges,s) {
    const {from,to,left,right,type}=s;
    if(type==='footnote'||type==='image') {
      ranges.push(Decoration.replace({widget:new Media(s)}).range(from,to));
      return;
    }
    ranges.push(hide.range(from,left));
    if(type==='mark') {
      ranges.push(Decoration.mark({tagName:'mark',class:'note-mark',attributes:{style:'--note-color:'+s.color}}).range(left,right),hide.range(right,to));
      return;
    }
    if(type!=='link') {
      if(right>left) ranges.push(styles[type].range(left,right));
      ranges.push(hide.range(right,to));
      return;
    }
    const info=fmt.linkInfo(s.href,s.title);
    if(right>left) {
      const title=info?'单击编辑链接，按住 ⌘ 或 Ctrl 单击打开':'单击编辑链接';
      ranges.push(Decoration.mark({class:'md-link',attributes:{
        'data-link':String(from),title:title+'\n'+s.href
      }}).range(left,right));
    }
    const end=info?Decoration.replace({widget:new OpenLink(s,info)}):hide;
    ranges.push(end.range(right,to));
  }

  function blockDecorations(doc,blocks,touches,ranges,tables) {
    for(const t of blocks) {
      if(!t.map) continue;
      const [a,b]=t.map;
      if(t.type==='heading_open') {
        const line=doc.line(a+1),last=doc.line(b);
        const underline=t.markup==='=' || t.markup==='-';
        for(let n=a+1;n<=b-(underline?1:0);n++)
          ranges.push(Decoration.line({class:'note-heading level-'+t.tag}).range(doc.line(n).from));
        if(touches(line.from,last.to,true)) continue;
        if(underline) {
          ranges.push(hide.range(last.from-1,last.to));
        } else {
          const match=/^(\s*(?:(?:> ?|[-*+] +|\d+[.)] +)\s*)*)(#{1,6}(?:[ \t]+|$))/.exec(line.text);
          if(!match) continue;
          const begin=line.from+match[1].length;
          const end=begin+match[2].length;
          ranges.push(hide.range(begin,end));
          const suffix=/[ \t]+#+[ \t]*$/.exec(line.text);
          if(suffix && line.from+suffix.index>=end) ranges.push(hide.range(line.from+suffix.index,line.to));
        }
      }
      if(t.type==='blockquote_open' && t.level===0) {
        for(let n=a;n<b;n++) {
          const line=doc.line(n+1);
          if(tables.some(t=>line.from>=t.from&&line.from<t.to)) continue;
          ranges.push(Decoration.line({class:'note-quote'}).range(line.from));
          const prefix=/^ {0,3}>[ \t]?/.exec(line.text);
          if(prefix && !touches(line.from,line.to,true))
            ranges.push(hide.range(line.from,line.from+prefix[0].length));
        }
      }
      if(t.type==='list_item_open' && /^[-*+]$/.test(t.markup)) {
        const line=doc.line(a+1),marker=/^\s*[-*+](?=\s)/.exec(line.text);
        if(marker && !touches(line.from,line.to,true)) {
          const pos=line.from+marker[0].length-1;
          ranges.push(Decoration.mark({class:'md-bullet'}).range(pos,pos+1));
        }
      }
      if(t.type==='fence' && t.level===0 && b>a+1) {
        const first=doc.line(a+1),last=doc.line(b),close=last.text.trim();
        if(close.length<t.markup.length || close!==t.markup[0].repeat(close.length)) continue;
        for(let n=a+1;n<=b;n++)
          ranges.push(Decoration.line({class:'md-fence'}).range(doc.line(n).from));
        for(const [start,end,kind] of (t.highlights??=noteRich.codeMarks(t,doc)))
          ranges.push(Decoration.mark({class:'token '+kind}).range(start,end));
        if(!touches(first.from,last.to,true)) {
          ranges.push(hide.range(first.from,first.to),hide.range(last.from,last.to));
        }
      }
    }
  }

  function decorate(state,parsed,focused,source,folded=[],query='') {
    const {extra,hidden,hides}=noteCommands.decorations(state,parsed,folded,source,query);
    const grids=source?[]:tables.ranges(parsed.tables);
    const ranges=grids.slice(),selection=state.selection;
    if(focused) for(const r of selection.ranges) {
      if(r===selection.main) continue;
      if(!r.empty) extra.push(Decoration.mark({class:'note-extra-range'}).range(r.from,r.to));
      else extra.push(Decoration.widget({widget:noteCommands.caret,side:1}).range(r.head));
    }
    let active;
    // Endpoints just outside inline markup are valid places to keep typing.
    // A nonempty selection opens every element it intersects in either direction.
    const touches=(from,to,line=false)=>focused && selection.ranges.some(r=>r.empty
      ? line ? from<=r.head && r.head<=to : from<r.head && r.head<to
      : r.from<to && r.to>from);
    if(!source) {
      // Walk outermost first. An active link or emphasis shows its complete
      // Markdown, including any nested formatting. Siblings stay independent.
      let openUntil=-1,table=0;
      for(const s of parsed.spans) {
        while(table<parsed.tables.length && parsed.tables[table].to<=s.from) table++;
        if(parsed.tables[table]?.from<=s.from) continue;
        const hit=touches(s.from,s.to);
        if(s.type==='math') {
          if(hit || s.from<openUntil) {
            if(hit && selection.ranges.length===1 &&
                selection.main.from>=s.from && selection.main.to<=s.to) active=s;
            ranges.push(mark.range(s.from,s.to));
          } else ranges.push(Decoration.replace({widget:new Formula(s)}).range(s.from,s.to));
        } else if(hit || s.from<openUntil) {
          openUntil=Math.max(openUntil,s.to);
        } else inline(ranges,s);
      }
      if(active?.block && active.content.trim()) {
        const end=state.doc.lineAt(active.to).to;
        ranges.push(Decoration.widget({widget:new MathPreview(active),block:true,side:1}).range(end));
      }
      blockDecorations(state.doc,parsed.blocks,touches,ranges,parsed.tables);
      for(const def of parsed.definitions) {
        if(!touches(def.from,def.to,true))
          ranges.push(Decoration.replace({widget:new noteCommands.Backlink(def)}).range(def.from,def.to));
      }
    }
    const visible=r=>!hides.some(t=>r.from>t.from&&r.from<=t.to);
    return {parsed,focused,source,active,query,folded,decos:Decoration.set([...ranges.filter(visible),...extra,...hidden],true),
      atomic:Decoration.set([...grids.filter(visible),...hidden],true)};
  }

  function parse(doc) {
    const parsed=fmt.scan(doc.toString());
    parsed.sections=noteCommands.sections(doc,parsed.blocks);
    const refs=new Map();
    for(const r of parsed.spans) if(r.type==='footnote'&&r.label&&!refs.has(r.label)) refs.set(r.label,r);
    parsed.definitions=[];
    if(refs.size) for(const m of doc.toString().matchAll(/^ {0,3}\[\^([^\]\s]+)\]:/gm)) {
      const ref=refs.get(m[1]);
      if(ref&&!parsed.blocks.some(t=>['fence','code_block','reader_math'].includes(t.type)&&t.map&&
          doc.lineAt(m.index).number>t.map[0]&&doc.lineAt(m.index).number<=t.map[1]))
        parsed.definitions.push({from:m.index,to:m.index+m[0].length,ref:ref.from,num:ref.id+1});
    }
    parsed.tables=tables.parse(doc,parsed.blocks);
    return parsed;
  }
  const layout=StateField.define({
    create:state=>decorate(state,parse(state.doc),false,false),
    update(prev,tr) {
      let {focused,source,parsed,folded,query}=prev;
      if(tr.docChanged) folded=folded.map(pos=>tr.changes.mapPos(pos,1));
      for(const e of tr.effects) {
        if(e.is(focus)) focused=e.value;
        if(e.is(raw)) source=e.value;
        if(e.is(noteCommands.fold)) folded=e.value;
        if(e.is(noteCommands.find)) query=e.value;
      }
      if(!tr.docChanged && !tr.selection && focused===prev.focused && source===prev.source&&folded===prev.folded&&query===prev.query) return prev;
      if(tr.docChanged) parsed=parse(tr.newDoc);
      if(tr.selection||tr.docChanged) folded=folded.filter(pos=>{
        const section=parsed.sections.find(s=>s.start===pos);
        return section&&!tr.newSelection.ranges.some(r=>r.to>section.from&&r.from<=section.to);
      });
      return decorate(tr.state,parsed,focused,source,folded,query);
    },
    provide:f=>EditorView.decorations.from(f,value=>value.decos)
  });

  // Scroll just enough to show the result without hiding the caret.
  // For taller derivations leave the viewport under the writer's control.
  const previewScroll={
    read(view) {
      const preview=view.contentDOM.querySelector('.math-preview');
      if(!preview || !view.hasFocus) return 0;
      const box=view.scrollDOM.getBoundingClientRect();
      const dy=preview.getBoundingClientRect().bottom-box.bottom+6;
      if(dy<=0) return 0;
      const caret=view.coordsAtPos(view.state.selection.main.head);
      return caret && caret.top-dy>=box.top+6 ? dy : 0;
    },
    write(dy,view) {if(dy) view.scrollDOM.scrollTop+=dy;}
  };

  function leaveFormula(view) {
    const m=view.state.field(layout).active;
    if(!m) return false;
    view.dispatch({selection:{anchor:m.to},scrollIntoView:true});
    return true;
  }
  function replace(view,text,from,to,anchor,head=anchor) {
    view.focus();
    view.dispatch({changes:{from,to,insert:text},selection:{anchor,head},scrollIntoView:true,userEvent:'input'});
  }
  function format(view,type) {
    const {doc,selection}=view.state,{from,to}=selection.main;
    const cell=view.dom.querySelector('.note-cell-input');
    if(cell && type!=='table' && type!=='image') {
      if(type!=='heading') tables.wrap(cell,type);
      return true;
    }
    if(type==='table') {
      const pos=cell?cell.closest('.note-table').model.to:doc.lineAt(to).to;
      const lead=pos===0?'':doc.lineAt(pos).length?'\n\n':'\n';
      const start=pos+lead.length;
      const grid='|  |  |\n| --- | --- |\n|  |  |';
      const anchor=start+grid.length;
      replace(view,lead+grid+'\n\n',pos,pos,anchor);
      if(!view.state.field(layout).source) tables.activate(view,start,0,0);
      return true;
    }
    return noteCommands.format(view,type,view.state.field(layout).parsed);
  }

  function enter(view) {
    // Let CodeMirror insert a newline in display math. Inline math ends here.
    const active=view.state.field(layout).active;
    if(active) return !active.block && leaveFormula(view);
    // Continue a Markdown list until the user submits an empty item.
    const {doc,selection}=view.state,range=selection.main;
    if(!range.empty || selection.ranges.length!==1) return false;
    if(!noteCommands.enabled('lists')) return false;
    const line=doc.lineAt(range.head);
    const item=/^(\s*)([-*+]|\d+[.)]) +(\[[ xX]\] +)?(.*)$/.exec(line.text);
    if(!item || range.head<line.to-item[4].length) return false;
    if(!view.state.field(layout).parsed.blocks.some(t=>t.type==='list_item_open' && t.map?.[0]===line.number-1))
      return false;
    if(!item[4].trim()) {
      if(item[1].length) return noteCommands.format(view,'outdent',view.state.field(layout).parsed);
      replace(view,'',line.from,line.to,line.from);
    } else {
      const marker=item[2].replace(/^\d+/,s=>String(Number(s)+1));
      const prefix='\n'+item[1]+marker+' '+(item[3]?'[ ] ':'');
      replace(view,prefix,range.head,range.head,range.head+prefix.length);
    }
    return true;
  }

  return function(field,done,redraw) {
    // The same save and composition handlers serve quick and sidebar notes.
    let composing=false;
    function sync(view) {
      field.value=view.state.doc.toString();
      field.dispatchEvent(new InputEvent('input',{bubbles:true,isComposing:composing}));
      redraw();
    }
    const save=()=>{done.click();return true;};
    field.hidden=true;
    const frame=document.createElement('div');
    frame.className='note-surface';
    frame.readOnly=()=>field.readOnly;
    frame.saveNote=save;
    frame.pending=new Set();
    const guard=e=>{
      if(frame.pending.size) {e.stopImmediatePropagation();noteRich.warn('图片正在写入，请稍候再点完成');}
    };
    done.addEventListener('click',guard,true);
    // Widget events are intentionally ignored by CodeMirror. Use the same
    // composition gate as regular typing, including the final IME commit.
    frame.addEventListener('compositionstart',e=>{
      if(e.target.matches('.note-cell-input')) composing=true;
    });
    frame.addEventListener('compositionend',e=>{
      if(!e.target.matches('.note-cell-input')) return;
      composing=false;
      field.dispatchEvent(new Event('compositionend'));
    });
    field.after(frame);
    const view=new EditorView({
      parent:frame,doc:field.value,selection:{anchor:field.value.length},
      extensions:[
        layout,history(),EditorState.allowMultipleSelections.of(true),
        EditorView.clickAddsSelectionRange.of(e=>e.altKey),EditorView.lineWrapping,placeholder(field.placeholder),
        EditorView.atomicRanges.of(v=>v.state.field(layout).atomic),
        EditorState.transactionFilter.of(tr=>{
          const {source,parsed}=tr.startState.field(layout);
          return source?tr:tables.separate(tr,parsed.tables);
        }),
        EditorView.contentAttributes.of({'aria-label':field.getAttribute('aria-label')||'注释内容',spellcheck:'false','aria-multiline':'true'}),
        EditorState.changeFilter.of(()=>!field.readOnly),
        // CodeMirror reports focus asynchronously. A selection transaction
        // can supersede that notification, for example just after opening a
        // citation. Use the actual focus in the same update as the cursor.
        EditorState.transactionExtender.of(tr=>{
          if(!tr.selection && !tr.docChanged) return null;
          const focused=view.hasFocus;
          return focused===tr.startState.field(layout).focused?null:{effects:focus.of(focused)};
        }),
        EditorView.focusChangeEffect.of((_,active)=>focus.of(active)),
        EditorView.domEventHandlers({
          paste(e,v){return !field.readOnly && noteCommands.transfer(v,e);},
          drop(e,v){return !field.readOnly && noteCommands.transfer(v,e);},
          mousedown(e,view) {
            if(e.button!==0 || !(e.metaKey||e.ctrlKey)) return false;
            const id=e.target.closest('[data-link]')?.dataset.link;
            if(!id) return false;
            const arrow=view.dom.querySelector('[data-open-link="'+id+'"]');
            if(!arrow) return false;
            e.preventDefault();
            arrow.click();
            return true;
          },
          // Chromium can drop line breaks while reconciling a multiline
          // insertion with virtualized lines. Apply it as one transaction.
          // Leave active IME composition and ordinary typing to CodeMirror.
          beforeinput(e,view) {
            if(!e.cancelable || composing || e.isComposing || e.inputType!=='insertText' ||
               !e.data || (e.data.length<256 && !/[\r\n]/.test(e.data)) || field.readOnly) return false;
            e.preventDefault();
            view.dispatch(view.state.replaceSelection(e.data),{scrollIntoView:true,userEvent:'input.paste'});
            return true;
          },
          keydown(e,view) {
            if(composing || e.isComposing || e.keyCode===229) return false;
            if(field.readOnly) return false;
            const lay=view.state.field(layout);
            if((e.key==='Backspace'||e.key==='Delete')&&lay.folded.length&&!lay.source) {
              const caret=view.state.selection.main.head;
              if(lay.parsed.sections.some(s=>lay.folded.includes(s.start) && (e.key==='Delete'?s.from===caret:s.to+1===caret))) {
                noteCommands.foldAll(view,false);return true;
              }
            }
            if(noteCommands.keydown(view,e,lay.parsed)) {
              e.preventDefault();e.stopPropagation();return true;
            }
            if(e.key==='Backspace'||e.key==='Delete') {
              const {source,parsed}=view.state.field(layout);
              if(!source && tables.edge(view,parsed,e.key==='Backspace')) {
                e.preventDefault();
                return true;
              }
            }
            if(e.ctrlKey && !e.altKey && e.key.toLowerCase()==='m')
              return format(view,e.shiftKey?'block':'inline');
            return false;
          },
          compositionstart(){composing=true;},
          compositionend(){composing=false;field.dispatchEvent(new Event('compositionend'));},
        }),
        EditorView.updateListener.of(update=>{
          if((update.selectionSet || update.docChanged || update.geometryChanged || update.focusChanged) &&
             update.state.field(layout).active?.block) update.view.requestMeasure(previewScroll);
          if(update.docChanged) {
            for(const entry of frame.pending) {
              entry.from=update.changes.mapPos(entry.from,1);
              entry.to=Math.max(entry.from,update.changes.mapPos(entry.to,-1));
            }
            sync(update.view);
          }
          if(update.selectionSet || update.docChanged)
            frame.dispatchEvent(new Event('reader-selection',{bubbles:true}));
        }),
        keymap.of([
          {key:'Mod-Enter',run:save},{key:'Ctrl-Enter',run:save},
          {key:'Enter',run:enter},
          {key:'Escape',run:v=>leaveFormula(v)||save()},
          {key:'Mod-b',run:v=>format(v,'bold')},{key:'Ctrl-b',run:v=>format(v,'bold')},
          ...historyKeymap,...standardKeymap
        ])
      ]
    });
    frame.cm=view;
    frame.layout=()=>view.state.field(layout);
    frame.format=type=>format(view,type);
    return {
      cm:view,
      moveSection:(first,last,after)=>noteCommands.moveSection(view,first,last,after),
      focus(){if(!frame.querySelector('.note-cell-input')) view.focus();},
      measure(){view.requestMeasure();},
      headings() {
        const blocks=view.state.field(layout).parsed.blocks;
        return blocks.flatMap((t,i)=>t.type==='heading_open' && t.map?
          [{line:t.map[0]+1,level:Number(t.tag.slice(1)),label:blocks[i+1]?.content||'无标题'}]:[]);
      },
      setHeading(level) {
        if(frame.querySelector('.note-cell-input')) return;
        const {doc,selection}=view.state,pos=selection.main.head;
        const line=doc.lineAt(pos), old=/^#{1,6}(?: +|$)/.exec(line.text)?.[0]||'';
        const prefix=level?'#'.repeat(level)+' ':'';
        const anchor=Math.max(line.from,pos-old.length)+prefix.length;
        replace(view,prefix,line.from,line.from+old.length,anchor);
      },
      jumpTo(line) {
        const pos=view.state.doc.line(line).from;
        view.focus();
        view.dispatch({selection:{anchor:pos},effects:EditorView.scrollIntoView(pos,{y:'start',yMargin:12})});
      },
      destroy(){done.removeEventListener?.('click',guard,true);view.destroy();frame.remove();},
      display(mode) {
        const cell=frame.querySelector('.note-cell-input');
        const pos=mode==='edit' && cell?cell.closest('.note-table').sourcePosition():undefined;
        const previous=view.state.field(layout);
        if(mode!=='live') cell?.blur();
        frame.hidden=mode==='preview';
        frame.classList.toggle('note-source',mode==='edit');
        view.dispatch({effects:raw.of(mode==='edit'),selection:pos==null?undefined:{anchor:pos},
          scrollIntoView:pos!=null});
        if(previous.source && mode==='live') {
          const sel=view.state.selection.main;
          const table=sel.empty && previous.parsed.tables.find(t=>t.from<sel.head && sel.head<t.to);
          if(table) tables.openAt(view,table,sel.head);
        }
        if(!frame.hidden) view.requestMeasure();
      },
      formulaAnchor() {
        const state=view.state,pos=state.selection.main.head;
        const m=state.field(layout).parsed.math.find(m=>m.from<pos&&pos<=m.to);
        if(!m) return null;
        const math=view.dom.querySelector('[data-math="'+m.from+'"]');
        const y=(math?.getBoundingClientRect()||view.coordsAtPos(pos))?.top;
        const bounds=view.scrollDOM.getBoundingClientRect();
        return y>=bounds.top-4 && y<bounds.bottom?{from:m.from,y}:null;
      },
      reveal(from,y) {
        const math=view.state.field(layout).parsed.math.find(m=>m.from===from);
        if(math) reveal(view,math,y);
        else view.focus();
      },
      format:type=>format(view,type),
      insertQuote(text) {
        const {selection,doc}=view.state;
        const at=view.state.field(layout).active?.to??selection.main.to;
        const before=doc.sliceString(Math.max(0,at-2),at);
        const glue=before?(before.endsWith('\n\n')?'':before.endsWith('\n')?'\n':'\n\n'):'';
        const chunk=glue+text+'\n\n';
        replace(view,chunk,at,at,at+chunk.length);
      }
    };
  };
})();
