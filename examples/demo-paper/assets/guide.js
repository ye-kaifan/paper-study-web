'use strict';

// Mount the original details elements in their own scroll area. Passage IDs,
// math, interactive examples and saved annotations continue to refer to them.
window.createReadingGuide=function({$,icon,notes,resolvePlace,sidebar,fitDisplays,savePosition}) {
  const pane=$('#reader-guide');
  const list=$('#guide-list'), expand=$('#expand'), all=$('#guide-all');
  const entries=new Map();
  const quick=document.createElement('button');
  quick.innerHTML=icon('bulb')+'逐段讲解<span>'+notes.length+'</span>';
  quick.setAttribute('aria-controls',pane.id);
  quick.hidden=expand.closest('label').hidden=!notes.length;
  $('.quick h2').after(quick);
  let current=null;

  function mark(note) {
    if(current) {
      entries.get(current).button.setAttribute('aria-expanded','false');
      current.classList.remove('current');
    }
    current=note;
    if(note) {
      entries.get(note).button.setAttribute('aria-expanded','true');
      note.classList.add('current');
    }
  }

  function visible() {
    if(pane.hidden) return [];
    const {top,bottom}=list.getBoundingClientRect();
    return notes.filter(note=>{
      if(!note.open) return false;
      const r=note.getBoundingClientRect();
      return r.top<bottom && r.bottom>top;
    }).map(n=>n.id);
  }
  let visited=false;
  sidebar.onChange(view=>{
    const showing=view==='guide';
    quick.setAttribute('aria-expanded',showing);
    if(current) entries.get(current).button.setAttribute('aria-expanded',showing);
    // Browsing the tab should not move the paper. Start near the current
    // paragraph once, then keep the reader's place across tab switches.
    if(showing && !visited) {
      visited=true;
      align(nearest());
    }
    syncExpand();
  });
  function align(target) {
    list.scrollTop+=target.getBoundingClientRect().top-list.getBoundingClientRect().top-9;
  }
  function snapshot() {
    return {view:sidebar.active,note:current,scroll:list.scrollTop};
  }
  function restore(state) {
    if(state.view!=='guide') {
      if(sidebar.active==='guide') {
        if(state.view) sidebar.show(state.view);
        else sidebar.hide();
      }
      return;
    }
    sidebar.show('guide');
    mark(state.note?.open?state.note:null);
    fitDisplays();
    list.scrollTop=state.scroll;
  }
  function reveal(target,syncPaper=false) {
    const note=target.closest('.note'), entry=entries.get(note);
    if(!entry) return;
    sidebar.show('guide',entry.button);
    note.open=true;
    mark(note);
    fitDisplays();
    const r=entry.anchor.getBoundingClientRect();
    const start=$('.top').offsetHeight+18;
    const dock=$('#notebook').getBoundingClientRect();
    const limit=dock.top>start?dock.top:innerHeight;
    if(syncPaper || r.top<start-18 || r.top>limit-48) scrollBy(0,r.top-start);
    align(target);
  }
  function nearest() {
    const y=$('.top').offsetHeight+40;
    return notes.find(note=>entries.get(note).unit.getBoundingClientRect().bottom>y) || notes.at(-1);
  }
  function syncExpand() {
    const count=pane.hidden?0:notes.filter(note=>note.open).length;
    expand.checked=!!count && count===notes.length;
    expand.indeterminate=!!count && !expand.checked;
    all.textContent=expand.checked?'收起全部':'展开全部';
  }
  function expandAll(value) {
    const note=current || nearest();
    for(const el of notes) el.open=value;
    if(value) reveal(note);
    else {mark(null);if(!pane.hidden) align(note);}
    syncExpand();
  }
  for(const note of notes) {
    const place=resolvePlace(note.id), unit=note.parentElement;
    const anchor=$('.pair',unit)||unit;
    const button=document.createElement('button');
    button.className='guide-marker';
    button.innerHTML=icon('bulb');
    button.title='讲解 · '+place.title;
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-controls',note.id);
    button.setAttribute('aria-expanded','false');
    button.onclick=e=>{
      if(current===note && note.open && visible().includes(note.id)) {sidebar.hide();return;}
      reveal(note);
      if(!e.detail) $('summary',note).focus({preventScroll:true});
    };
    anchor.append(button);
    entries.set(note,{unit,anchor,button});
    const summary=$('summary',note);
    $('strong',summary).textContent=place.section+' · 第 '+place.page+' 页';
    summary.addEventListener('click',e=>{
      if(!getSelection().isCollapsed && summary.contains(getSelection().anchorNode)) {
        e.preventDefault();
        return;
      }
      if(note.open) return;
      e.preventDefault();
      reveal(note,true);
    });
    note.ontoggle=()=>{
      if(!note.open && current===note) mark(null);
      syncExpand();
    };
    list.append(note);
  }

  quick.onclick=()=>reveal(nearest());
  all.onclick=()=>expandAll(!expand.checked);
  expand.onchange=()=>expandAll(expand.checked);
  let timer;
  list.addEventListener('scroll',()=>{
    clearTimeout(timer);
    timer=setTimeout(savePosition,180);
  },{passive:true});
  new ResizeObserver(()=>{if(!pane.hidden) fitDisplays();}).observe(list);
  return {reveal,visible,snapshot,restore};
};
