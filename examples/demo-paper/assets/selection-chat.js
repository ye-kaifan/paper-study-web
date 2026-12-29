'use strict';
// Share text outside the paper's highlightable passages. Never use the entire
// field, the editor DOM, or an enclosing note as a fallback for a selection.
window.createSelectionChat=function({$,icon,tool,panel,share,ordered,annotation,queue}) {
  const tray=$('#clip-list'), menu=$('#chat-share'), toggle=$('#add-chat');
  const box=document.createElement('div'), bar=document.createElement('div');
  box.id='selection-chat';
  box.setAttribute('role','group');
  box.setAttribute('aria-label','选文操作');
  bar.className='ink-buttons';
  bar.innerHTML='<button type="button" aria-label="关闭选文菜单" title="关闭">'+icon('close')+'</button>';
  box.append(bar);
  const slot=document.createComment('chat action');
  toggle.before(slot);
  const zones='#writing-body,#nb-list,.ink-edit,#clip-list,.panel-body,.front,.section-title,main footer,#contents,#writing-outline,#paper-entries,#panel.lightbox #panel-title';
  const fields='#draft-text,.book-row textarea,.note-cell-input';
  const element=node=>node.nodeType===1?node:node.parentElement;
  const join=(...parts)=>parts.filter(Boolean).join(' · ');
  const byId=new Map(ordered.map(p=>[p.id,p]));
  let current=null, composing=false;

  function source(el,lines) {
    if(el.matches('.paper-entry')) {
      const index=el.matches('button')?'index.html':el.href;
      return {kind:'catalog',where:el.dataset.reference,index};
    }
    if(el.matches('#panel-title')) return {where:'插图标题'};
    if(el.closest('#writing-body,#writing-outline')) {
      return {where:join('论文笔记',lines),kind:'writing'};
    }
    if(el.closest('[data-entry],.ink-edit')) {
      const item=annotation(el);
      if(!item) return;
      const quote=!!el.closest('.ink-excerpt');
      const origin=item.origin, anchor=item.anchor;
      const label=quote?'注释引文':origin?'段落注释':'独立注释';
      return {where:join(label,origin?.where,anchor && !origin?.explanation && '#'+anchor,lines),
        ...(!quote && {kind:'annotation',noteId:item.id}),
        translated:origin?.translated,explanation:origin?.explanation,example:origin?.example};
    }
    if(el.closest('#draft-text,.clip-question')) return {where:'草稿本 · 手写文字'};
    if(el.closest('.clip-body')) {
      const clip=share.draft.clip(el);
      if(!clip) return;
      const {where,translated,explanation,example}=clip;
      return {where:join('草稿本选文',where),translated,explanation,example};
    }
    const bookmark=el.closest('.book-row'), link=el.closest('a.item');
    if(bookmark || link) {
      const id=bookmark?.dataset.id || link.hash.slice(1);
      const p=byId.get(id.replace(/-line-\d+$/,''));
      const memo=el.matches('.memo,textarea');
      const label=bookmark?(memo?'书签备注':'书签引文'):$('#panel-title').textContent;
      const explanation=p?.label==='讲解';
      return {where:join(label,p?.section,p?.label,p?.page&&'第 '+p.page+' 页','#'+id),explanation,
        translated:!memo && (bookmark?p?.label==='正文' && document.body.dataset.mode!=='en':link.dataset.language==='zh'),
        example:explanation && !!document.getElementById(id)?.matches('.example')};
    }
    if(el.closest('.panel-body')) return {where:$('#panel-title').textContent};
    if(el.closest('.front')) return {where:'论文题录',translated:!!el.closest('.subtitle')};
    if(el.closest('footer')) return {where:'文献信息'};
    return {where:el.closest('#contents')?'论文目录':'章节标题',translated:!!el.closest('.zh,#contents')};
  }

  // CodeMirror only mounts a viewport of its document. Slice the real Markdown
  // even when the selection extends past the screen or over rendered widgets.
  function editing(el) {
    if(el.matches(fields)) {
      const text=el.value.slice(el.selectionStart,el.selectionEnd);
      const line=el.dataset.line;
      const where=line?(el.closest('#writing-body')?'第 ':'注释内第 ')+line+' 行':undefined;
      if(text.trim()) return {parts:[{...source(el,where),text}],rect:el.getBoundingClientRect(),forward:el.selectionDirection!=='backward'};
      return;
    }
    const view=window.ReaderCM.EditorView.findFromDOM(el);
    if(!view?.hasFocus || view.composing) return;
    const {selection,doc}=view.state;
    const parts=[];
    for(const {from,to} of selection.ranges) {
      if(from===to) continue;
      const text=doc.sliceString(from,to);
      if(!text.trim()) continue;
      const a=doc.lineAt(from).number, b=doc.lineAt(to-1).number;
      const label=el.closest('#writing-body')?'第 ':'注释内第 ';
      const origin=source(el,label+a+(a===b?'':'–'+b)+' 行');
      if(origin) parts.push({...origin,text});
    }
    const {head,anchor}=selection.main;
    if(parts.length) return {parts,rect:view.coordsAtPos(head)||view.dom.getBoundingClientRect(),forward:head>=anchor};
  }

  // Intersect with each content field separately. In particular, never copy
  // adjacent action labels, collapsed rows, or the second layer of a formula.
  function renderedText(range,el) {
    const r=document.createRange();
    r.selectNodeContents(el);
    if(range.compareBoundaryPoints(Range.START_TO_START,r)>0) r.setStart(range.startContainer,range.startOffset);
    if(range.compareBoundaryPoints(Range.END_TO_END,r)<0) r.setEnd(range.endContainer,range.endOffset);
    if(r.collapsed) return '';
    const start=element(r.startContainer).closest('.katex');
    const end=element(r.endContainer).closest('.katex');
    if(start) r.setStartBefore(start);
    if(end) r.setEndAfter(end);
    const frag=r.cloneContents();
    for(const math of frag.querySelectorAll('.note-jax')) {
      const tex=math.dataset.tex;
      if(tex) math.replaceWith(math.closest('.math-block')?'\\['+tex+'\\]':'\\('+tex+'\\)');
    }
    for(const math of frag.querySelectorAll('.katex')) {
      const tex=$('annotation',math)?.textContent;
      if(tex) math.replaceWith(math.closest('.katex-display')?'\\['+tex+'\\]':'\\('+tex+'\\)');
    }
    for(const child of frag.querySelectorAll('svg,[hidden],.nb-placeholder,script,style')) child.remove();
    for(const child of frag.querySelectorAll('br,p,li,h1,h2,h3,h4,h5,h6,pre,blockquote,tr,.math-block')) {
      if(!child.nextSibling?.textContent.startsWith('\n')) child.after('\n');
    }
    for(const cell of frag.querySelectorAll('td+td,th+th')) cell.before('\t');
    return frag.textContent.replace(/\n+$/,'');
  }
  function rendered() {
    const sel=getSelection();
    if(!sel.rangeCount || sel.isCollapsed) return;
    const range=sel.getRangeAt(0), root=element(range.commonAncestorContainer).closest(zones);
    if(!root || box.contains(sel.anchorNode) || box.contains(sel.focusNode)) return;
    let selector;
    if(root.matches('#writing-body')) selector='#writing-preview';
    else if(root.matches('#nb-list,.ink-edit')) selector='.ink-excerpt,.ink-text,.nb-preview';
    else if(root===tray) selector='.clip-body,.clip-question';
    else if(root.matches('.panel-body')) selector=panel.matches('.bookmarks')?'.book-preview,.memo':'.item, :scope > :not(.item)';
    else if(root.matches('.front')) selector='.publication,h1,.subtitle,#authors';
    else if(root.matches('.section-title')) selector='h2';
    else if(root.matches('#paper-entries')) selector='.paper-entry';
    else if(root.matches('#contents,#writing-outline')) selector='a,button';
    else selector='p';
    const parts=[];
    const targets=root.matches('#panel-title')?[root]:root.querySelectorAll(selector);
    for(const el of targets) {
      if(!el.getClientRects().length || !range.intersectsNode(el)) continue;
      const text=renderedText(range,el);
      const origin=text.trim() && source(el);
      if(origin) parts.push({...origin,text});
    }
    if(!parts.length) return;
    const rects=[...range.getClientRects()].filter(r=>r.width && r.height && r.bottom>0 && r.top<innerHeight);
    const reverse=sel.focusNode===range.startContainer && sel.focusOffset===range.startOffset;
    const rect=reverse?rects[0]:rects.at(-1);
    if(rect) return {parts,rect,forward:!reverse};
  }

  function position() {
    if(!current) return;
    const {rect}=current, v=window.visualViewport, pad=8;
    const top=(v?.offsetTop||0)+pad, bottom=top+(v?.height||innerHeight)-2*pad;
    const left=(v?.offsetLeft||0)+pad, right=left+(v?.width||innerWidth)-2*pad;
    box.style.setProperty('--available-height',Math.max(90,bottom-top-62)+'px');
    const w=box.offsetWidth,h=box.offsetHeight;
    // EditorView.coordsAtPos returns edges, not a DOMRect with a width.
    const x=(rect.left+rect.right-w)/2;
    const above=rect.top-h-pad, below=rect.bottom+pad;
    const y=(current.forward && below+h<=bottom) || above<top?below:above;
    box.style.left=Math.max(left,Math.min(right-w,x))+'px';
    box.style.top=Math.max(top,Math.min(bottom-h,y))+'px';
  }
  function close() {
    if(!current) return;
    const saved=current;
    current=null;
    const restore=menu.parentNode===box;
    if(restore) share.hide();
    slot.after(toggle);
    box.remove();
    if(restore) {
      if(saved.resumeDraft) saved.resumeDraft();
      else tool.append(menu);
    }
  }
  function open() {
    if(!current) return false;
    if(menu.parentNode===box) {close();return true;}
    // Reuse the original buttons, native Codex bridge and guarded app handoff.
    // Only borrow the draft panel once the reader explicitly opens this menu.
    if(menu.parentNode===tray) current.resumeDraft=share.draft.suspend();
    share.hide();
    box.append(menu);
    share.show(current.parts);
    return true;
  }
  function update() {
    if(composing || menu.parentNode===box) return true;
    const el=document.activeElement;
    const result=el.matches('.cm-content,'+fields)?editing(el):rendered();
    if(!result) {close();return false;}
    current=result;
    if(!box.isConnected) {
      bar.prepend(toggle);
      const parent=panel.open?panel:tray.matches(':popover-open')?tray:document.body;
      parent.append(box);
    }
    position();
    return true;
  }

  bar.onmousedown=e=>e.preventDefault();
  $('button',bar).onclick=close;
  document.addEventListener('keydown',e=>{
    if(!current || e.isComposing || e.defaultPrevented) return;
    if(e.key==='Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if(!box.contains(e.target) && !['Shift','Meta','Alt','Control'].includes(e.key)) close();
  },true);
  document.addEventListener('compositionstart',()=>{composing=true;close();});
  document.addEventListener('compositionend',()=>{composing=false;queue();});
  document.addEventListener('select',e=>{if(e.target.matches(fields)) queue();},true);
  document.addEventListener('reader-selection',queue);
  document.addEventListener('click',e=>{
    // Releasing a drag over a link, excerpt or memo must not navigate or edit.
    if(!e.detail || !e.target.closest('.nb-origin,.memo,.book-link,.panel-body a,.prose a,#authors,.front a,#contents a,.paper-entry,#writing-outline button,#guide-list summary')) return;
    const sel=getSelection();
    if(!sel.isCollapsed && sel.containsNode(e.target,true)) {
      e.preventDefault();
      e.stopPropagation();
    }
  },true);
  document.addEventListener('scroll',e=>{
    if(current && !box.contains(e.target) && menu.parentNode!==box) close();
  },true);
  panel.addEventListener('close',close);
  tray.addEventListener('beforetoggle',close,true);
  return {open,update,position,close,contains:el=>box.contains(el),supports:el=>!!el.closest(zones)};
};
