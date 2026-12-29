'use strict';
window.noteCommands=(()=>{
  const {Decoration,WidgetType,StateEffect}=ReaderCM;
  const punctuation={'(':')','[':']','{':'}','（':'）','【':'】','「':'」','“':'”','‘':'’','"':'"',"'":"'",'`':'`','*':'*','_':'_','$':'$','~':'~','=':'='};
  const shortcut=window.readerPaths?.shortcut || ((k)=>'⌘'+k);
  const labels={bold:'粗体　'+shortcut('B'),italic:'斜体　'+shortcut('I'),strike:'删除线',code:'行内代码',link:'链接　'+shortcut('K'),inline:'行内公式',block:'独立公式',
    yellow:'黄色高亮',green:'绿色高亮',blue:'蓝色高亮',pink:'粉色高亮',footnote:'插入脚注',heading:'标题 / 正文',
    bullet:'无序列表',order:'有序列表',task:'任务列表',quote:'引用',table:'插入表格',image:'插入图片',foldAll:'折叠全部',expandAll:'展开全部'};
  const keys={bold:'**',italic:'*',strike:'~~',code:'`',inline:'$',block:'$$',yellow:'=='};
  const kinds={bold:'strong',italic:'em',strike:'s',code:'code',link:'link',inline:'math',block:'math'};
  const prefs={pair:'括号自动配对',markdown:'标记自动配对',lists:'智能列表'};
  function enabled(name){try{return localStorage.getItem('reader.edit.'+name)!=='off';}catch{return true;}}
  function toggle(name){try{localStorage.setItem('reader.edit.'+name,enabled(name)?'off':'on');}catch{noteRich.warn('无法在浏览器中保存偏好');}}
  function command(e) {
    if(e.isComposing || e.keyCode===229 || !(e.metaKey||e.ctrlKey)) return;
    const key=e.key.toLowerCase();
    if(e.ctrlKey&&key==='m') return e.shiftKey?'block':'inline';
    if(e.altKey) return;
    return e.shiftKey?({x:'strike',h:'yellow'})[key]:({b:'bold',i:'italic',k:'link','`':'code'})[key];
  }
  function wrapped(text,range,type,spans,cell=false) {
    const {from,to}=range,kind=kinds[type]||'mark',color=noteRich.colors[type];
    const m=spans.find(s=>s.type===kind && (s.type!=='math'||s.block===(type==='block')) &&
      (from===s.from&&to===s.to || from>s.from&&to<s.to || from===to&&from===s.to));
    let left=keys[type],right=left,body=text.slice(from,to);
    if(type==='link') {left='[';right='](https://)';}
    if(color && type!=='yellow') {left='<mark style="background-color: '+color+'">';right='</mark>';}
    if(m) {
      const base=m.left??(m.from+m.open.length),end=m.right??(m.to-m.close.length);
      const plain=text.slice(base,end).replace(/^\n|\n$/g,'');
      const changeColor=color&&color!==m.color;
      const insert=changeColor?left+plain+right:plain;
      const pos=m.from+(changeColor?left.length:0);
      const caret=Math.min(plain.length,Math.max(0,from-base));
      return {from:m.from,to:m.to,insert,anchor:pos+(from===to?caret:0),head:pos+(from===to?caret:plain.length)};
    }
    if(!left) return;
    if(from===to && text.slice(0,from).endsWith(left)&&text.startsWith(right,to))
      return {from:from-left.length,to:to+right.length,insert:'',anchor:from-left.length};
    if(type==='block'&&!cell) {
      left=(from&&text[from-1]!=='\n'?'\n':'')+'$$\n';
      right='\n$$'+(to<text.length&&text[to]!=='\n'?'\n':'');
    }
    const insert=left+body+right,anchor=from+left.length;
    if(type==='link'&&body) return {from,to,insert,anchor:anchor+body.length+2,head:from+insert.length-1};
    return {from,to,insert,anchor,head:anchor+body.length};
  }
  function batch(view,make) {
    const {state}=view,Sel=state.selection.constructor;
    const edits=state.selection.ranges.map(make);
    if(edits.some(x=>!x)) return false;
    // Two carets inside the same element may request the same unwrap.
    const ranges=[],changes=[];
    let delta=0,last=-1;
    for(const {from,to,insert,anchor,head=anchor} of edits) {
      if(from<last) continue;
      ranges.push(Sel.range(anchor+delta,head+delta));
      if(insert!=null) {
        changes.push({from,to,insert});
        delta+=insert.length-(to-from);
      }
      last=to;
    }
    view.focus();
    view.dispatch({changes,selection:Sel.create(ranges,Math.min(ranges.length-1,state.selection.mainIndex)),
      userEvent:'input.format',scrollIntoView:true});
    return true;
  }
  function lines(view,type) {
    const {state}=view,{doc,selection}=state;
    const edits=[],seen=new Set();
    let count=1;
    for(const r of selection.ranges) {
      const a=doc.lineAt(r.from).number,b=doc.lineAt(Math.max(r.from,r.to-1)).number;
      if(type==='indent' || type==='outdent') {
        if(!enabled('lists') || !/^\s*(?:[-*+]|\d+[.)])\s/.test(doc.line(a).text)) return false;
      }
      for(let i=a;i<=b;i++) {
        if(seen.has(i)) continue;
        seen.add(i);
        const line=doc.line(i),s=line.text,from=line.from;
        if(type==='indent'||type==='outdent') {
          const prefix=/^(?: {1,4}|\t)/.exec(s)?.[0]||'';
          edits.push({from,to:from+(type==='indent'?0:prefix.length),insert:type==='indent'?'    ':''});
        } else {
          const marker={heading:'### ',order:(count++)+'. ',task:'- [ ] ',quote:'> ',bullet:'- '}[type];
          const old=/^(?:#{1,6}\s+|>\s+|(?:[-*+]|\d+[.)]) +(?:\[[ xX]\] +)?)/.exec(s.trimStart())?.[0]||'';
          const at=from+s.length-s.trimStart().length;
          const remove=old===marker || type==='heading'&&old.startsWith('#') || type==='order'&&/^\d/.test(old);
          edits.push({from:at,to:at+old.length,insert:remove?'':marker});
        }
      }
    }
    const changes=state.changes(edits);
    view.focus();
    view.dispatch({changes,selection:selection.map(changes,1),userEvent:'input.list',scrollIntoView:true});
    return true;
  }
  function format(view,type,parsed) {
    const {doc,selection}=view.state,text=doc.toString();
    if(type==='image') return choose(view);
    if(type==='foldAll'||type==='expandAll') return foldAll(view,type==='foldAll');
    if(['heading','bullet','task','quote','order','indent','outdent'].includes(type)) return lines(view,type);
    if(type==='footnote') {
      let i=1;
      while(text.includes('[^'+i+']')) i++;
      const at=selection.main.to,key='[^'+i+']';
      const extra=key+text.slice(at)+'\n\n'+key+': ';
      view.focus();
      view.dispatch({changes:{from:at,to:text.length,insert:extra},selection:{anchor:at+extra.length},userEvent:'input.footnote',scrollIntoView:true});
      return true;
    }
    return batch(view,r=>wrapped(text,r,type,parsed.spans));
  }
  function pair(view,key,parsed) {
    if(key===' '&&enabled('lists')) {
      const {doc,selection}=view.state;
      const {head,empty}=selection.main;
      if(selection.ranges.length===1&&empty&&/^\s*\*\*$/.test(doc.lineAt(head).text)&&doc.sliceString(Math.max(0,head-1),head+1)==='**') {
        view.dispatch({changes:{from:head,to:head+1,insert:' '},selection:{anchor:head+1},userEvent:'input.list'});
        return true;
      }
    }
    if(key!=='Backspace'&&!punctuation[key]&&!Object.values(punctuation).includes(key)) return false;
    if(!enabled(/[*_$`~=]/.test(key)?'markdown':'pair')) return false;
    const {doc}=view.state;
    return batch(view,({from,to})=>{
      const before=doc.sliceString(Math.max(0,from-1),from),after=doc.sliceString(to,to+1);
      const lineNumber=doc.lineAt(from).number;
      const stop=parsed.blocks.some(t=>{
        if(!['fence','code_block'].includes(t.type)||!t.map||t.map[0]>=lineNumber) return false;
        if(lineNumber<=t.map[1]) return true;
        // Markdown-it omits a trailing empty line from an unfinished fence.
        if(t.type!=='fence'||lineNumber!==t.map[1]+1) return false;
        const end=doc.line(t.map[1]).text.trim();
        return t.map[1]===t.map[0]+1||end.length<t.markup.length||end!==t.markup[0].repeat(end.length);
      });
      if(key==='Backspace') {
        if(from===to&&after&&punctuation[before]===after&&!stop&&enabled(/[*_$`~=]/.test(before)?'markdown':'pair'))
          return {from:from-1,to:to+1,insert:'',anchor:from-1};
        return;
      }
      const close=punctuation[key];
      if(stop&&key==='`'&&doc.lineAt(from).text==='````'&&from===doc.lineAt(from).from+2)
        return {from,to:to+2,insert:key,anchor:from+1};
      if(stop||before==='\\') return;
      if(from===to && after===key && (close===key||!close)) {
        // Only grow an empty, balanced pair. When typing the last two
        // markers of **text** or $$x$$, step over both existing closers.
        let n=0,m=0;
        const text=doc.lineAt(from),idx=from-text.from;
        while(text.text[idx-n-1]===key) n++;
        while(text.text[idx+m]===key) m++;
        if(n===2&&m===2&&key==='`')
          return {from,to:to+2,insert:key,anchor:from+1};
        if(parsed.spans.some(s=>s.from<from-n&&s.to===to+m)||n!==m||!n||!/[*_$`]/.test(key)||n>=(key==='$'?2:3))
          return {from,to,anchor:to+1};
      }
      if(!close || from===to&&/['"_]/.test(key)&&/\w/.test(before)) return;
      if(from===to&&/[*_$`~=]/.test(key)) {
        if(parsed.math.some(m=>from>m.from&&from<m.to) && !(key==='$'&&before==='$'&&after==='$')) return;
        if(key==='='||key==='~') {
          if(before!==key) return;
          return {from,to,insert:key.repeat(3),anchor:from+1};
        }
        if(/\w/.test(after)) return;
      }
      return {from,to,insert:key+doc.sliceString(from,to)+close,anchor:from+1,head:to+1};
    });
  }
  function addNext(view,all=false) {
    const {state}=view,{selection,doc}=state,Sel=selection.constructor;
    const range=selection.main.empty?state.wordAt(selection.main.head):selection.main;
    if(!range||range.empty) return false;
    const text=doc.toString(),needle=text.slice(range.from,range.to);
    let ranges=all?[]:selection.ranges.map(r=>r.empty&&r===selection.main?range:r);
    let start=all?0:range.to;
    for(let i=text.indexOf(needle,start);i!==-1;i=text.indexOf(needle,i+needle.length)) {
      if(ranges.some(r=>r.from<i+needle.length && r.to>i)) continue;
      ranges.push(Sel.range(i,i+needle.length));
      if(!all) break;
    }
    view.dispatch({selection:Sel.create(ranges,ranges.length-1),scrollIntoView:true});
    return true;
  }
  function keydown(view,e,parsed) {
    const key=e.key.toLowerCase(),mod=e.metaKey||e.ctrlKey;
    const action=command(e);
    if(action) return format(view,action,parsed);
    if(mod&&!e.altKey&&key==='d') return addNext(view,e.shiftKey);
    if(mod||e.altKey) return false;
    if(key==='tab') return lines(view,e.shiftKey?'outdent':'indent');
    if(key==='escape'&&view.state.selection.ranges.length>1) {
      view.dispatch({selection:view.state.selection.main});return true;
    }
    return pair(view,e.key,parsed);
  }

  // Keep the drop caret stable while the file is being written. Refuse to
  // insert into another note if this editor was closed in the meantime.
  async function attach(view,files,drop) {
    const frame=view.dom.closest('.note-surface');
    if(!frame || frame.readOnly()||!files.length) return;
    const sel=drop==null?view.state.selection.main:{from:drop,to:drop};
    const target={from:sel.from,to:sel.to};
    frame.pending.add(target);
    try {
      const md=await noteRich.upload(files);
      if(!frame.isConnected || frame.readOnly()) return noteRich.warn('图片已存入附件目录，请在笔记中重新插入');
      const {from,to}=target;
      view.focus();
      view.dispatch({changes:{from,to,insert:md},selection:{anchor:from+md.length},scrollIntoView:true,userEvent:'input.image'});
    } catch(e){noteRich.warn(e.message.startsWith('支持')?e.message:'图片写入失败，请检查本篇的本机服务');}
    finally {frame.pending.delete(target);}
  }
  function choose(view) {
    const input=document.createElement('input');
    input.type='file';input.multiple=true;input.accept='image/png,image/jpeg,image/webp,image/gif';
    input.onchange=()=>attach(view,Array.from(input.files));
    input.click();return true;
  }
  function transfer(view,e) {
    const data=e.clipboardData||e.dataTransfer;
    if(!data||e.target.closest('.note-table')) return false;
    if(data.files.length) {
      e.preventDefault();
      const pos=e.type==='drop'?view.posAtCoords({x:e.clientX,y:e.clientY}):null;
      attach(view,Array.from(data.files),pos);
      return true;
    }
    if(e.type==='paste' && !view.dom.closest('.note-source')) {
      const raw=data.getData('text/plain');
      let text=noteRich.paste(data);
      if(!text&&raw.includes('\t')&&raw.trimEnd().includes('\n')&&!view.dom.closest('.note-surface').layout().parsed.blocks.some(t=>
          t.type==='fence'&&t.map&&t.map[0]<view.state.doc.lineAt(view.state.selection.main.head).number&&
          view.state.doc.lineAt(view.state.selection.main.head).number<=t.map[1])) {
        const rows=noteRich.matrix(data);
        if(rows?.length>1&&rows[0].length>1&&rows.every(r=>r.length===rows[0].length)) text=noteRich.tableText(rows);
      }
      if(text) {
        e.preventDefault();
        view.dispatch(view.state.replaceSelection(text),{scrollIntoView:true,userEvent:'input.paste'});
        return true;
      }
    }
    return false;
  }
  function menu(frame,target) {
    if(!frame||frame.readOnly()) return;
    const figure=target.closest('.note-figure');
    if(figure) {
      const span=frame.layout().parsed.spans.find(t=>t.type==='image'&&t.from===Number(figure.dataset.span));
      if(span) {
        const {from,to}=span,view=frame.cm;
        const items=[180,320,640,0].map(w=>({label:w?'宽度 '+w+' px':'原图宽度',run:()=>{
          const alt=span.alt.replace(/\|\d+(?:x\d+)?$/,'')+(w?'|'+w:'');
          const insert='!['+alt+']('+span.path+')';
          view.dispatch({changes:{from,to,insert},selection:{anchor:from+insert.length},userEvent:'input.resize'});
        }}));
        return {anchor:figure,items,label:'图片大小'};
      }
    }
    const items=Object.entries(labels).map(([key,label])=>({label,run:()=>frame.format(key)}));
    for(const [key,label] of Object.entries(prefs)) items.push({label,checked:enabled(key),run:()=>toggle(key)});
    return {anchor:frame.cm.contentDOM,label:'编辑与格式',items,editor:true};
  }
  const fold=StateEffect.define(),find=StateEffect.define();
  function sections(doc,blocks) {
    const entries=[];
    for(const [i,t] of blocks.entries()) {
      if(!t.map || (t.type!=='heading_open'&&t.type!=='list_item_open')) continue;
      const line=t.map[0]+1,head=t.type==='heading_open';
      const level=head?Number(t.tag.slice(1)):0;
      let end=t.map[1];
      if(head) {
        end=doc.lines;
        for(let j=i+1;j<blocks.length;j++) {
          const next=blocks[j];
          if(next.type==='heading_open'&&next.map && Number(next.tag.slice(1))<=level) {end=next.map[0];break;}
        }
      }
      const last=end;
      while(end>line&&!doc.line(end).text.trim()) end--;
      if(end>line) entries.push({line,head,last,level,start:doc.line(line).from,from:doc.line(line).to,to:doc.line(end).to});
    }
    return entries;
  }
  function collapse(view,list) {
    const pos=view.state.selection.main.head;
    const parent=list.find(r=>r.from<pos && r.to>=pos);
    view.dispatch({effects:fold.of(list.map(t=>t.start)),selection:parent?{anchor:parent.from}:undefined});
  }
  function foldAll(view,on) {collapse(view,on?view.dom.closest('.note-surface').layout().parsed.sections:[]);return true;}
  class FoldButton extends WidgetType {
    constructor(entry,closed){super();this.entry=entry;this.closed=closed;}
    eq(o){return this.entry.start===o.entry.start&&this.closed===o.closed;}
    toDOM(view) {
      const b=document.createElement('button');
      b.className='fold-control';b.type='button';b.ariaExpanded=String(!this.closed);
      b.title=b.ariaLabel=this.closed?'展开内容':'折叠内容';
      b.onmousedown=e=>e.preventDefault();
      b.onclick=e=>{
        e.preventDefault();e.stopPropagation();
        const {parsed,folded}=view.dom.closest('.note-surface').layout();
        const starts=new Set(folded);
        if(starts.has(this.entry.start)) starts.delete(this.entry.start);else starts.add(this.entry.start);
        collapse(view,parsed.sections.filter(r=>starts.has(r.start)));
      };
      return b;
    }
  }
  function decorations(state,parsed,folded,source,query) {
    const hides=[],extra=[];
    if(!source) {
      for(const entry of parsed.sections) {
        if(hides.some(t=>entry.start>t.from&&entry.start<=t.to)) continue;
        const closed=folded.includes(entry.start);
        if(closed) hides.push(entry);
        extra.push(Decoration.widget({widget:new FoldButton(entry,closed),side:-1}).range(entry.start));
      }
    }
    if(query) {
      const text=state.doc.toString();
      for(let at=text.indexOf(query),n=0;at>=0&&n<5000;at=text.indexOf(query,at+query.length),n++)
        extra.push(Decoration.mark({class:'note-found'}).range(at,at+query.length));
    }
    const hidden=hides.map(r=>Decoration.replace({}).range(r.from,r.to));
    return {hidden,extra,hides};
  }
  function moveSection(view,first,target,after) {
    const {doc}=view.state;
    const blocks=view.dom.closest('.note-surface').layout().parsed.blocks;
    const heads=blocks.filter(t=>t.type==='heading_open' && t.map).map(t=>({n:t.map[0],level:Number(t.tag.slice(1))}));
    const a=heads.find(h=>h.n===first-1),b=heads.find(h=>h.n===target-1);
    if(!a||!b) return;
    const end=h=>heads.find(t=>t.n>h.n&&t.level<=h.level)?.n??doc.lines;
    const stop=end(a),dest=after?end(b):b.n;
    if(b.n>=a.n&&b.n<stop || dest>=a.n&&dest<=stop) return;
    const lines=doc.toString().split('\n'),len=stop-a.n;
    const chunk=lines.splice(a.n,len),pos=dest>stop?dest-len:dest;
    lines.splice(pos,0,...chunk);
    const anchor=lines.slice(0,pos).reduce((n,l)=>n+l.length+1,0);
    view.dispatch({changes:{from:0,to:doc.length,insert:lines.join('\n')},selection:{anchor},
      effects:fold.of([]),scrollIntoView:true,userEvent:'input.section'});
  }
  class Backlink extends WidgetType {
    constructor(def){super();this.def=def;}
    eq(o){return o.def.ref===this.def.ref&&o.def.num===this.def.num;}
    toDOM(view) {
      const button=document.createElement('span');
      button.className='note-ref';button.textContent=this.def.num+' ↩';button.title='返回首次引用';
      button.onmousedown=e=>e.preventDefault();
      button.onclick=()=>{view.focus();view.dispatch({selection:{anchor:this.def.ref},scrollIntoView:true});};
      return button;
    }
  }
  const caret=new class extends WidgetType {
    toDOM(){const el=document.createElement('span');el.className='note-extra-caret';return el;}
  }();
  return {Backlink,caret,format,wrapped,keydown,transfer,command,menu,sections,decorations,moveSection,fold,find,enabled,foldAll};
})();
