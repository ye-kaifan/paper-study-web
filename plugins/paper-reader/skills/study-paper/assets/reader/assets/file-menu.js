'use strict';

// The second lookup may finish first. An older lookup must never overwrite
// a newer path or a subsequent native Copy.
(()=>{
  let sequence=0;
  window.cancelPathCopy=()=>{sequence++;};
  document.addEventListener('copy',window.cancelPathCopy,true);
  window.copyFilePath=async function(lookup,notify,label='路径') {
    const id=++sequence;
    let path;
    try {path=await lookup();}
    catch(error) {if(id===sequence) notify(error.message);return;}
    if(id!==sequence || !path) return;
    try {
      await navigator.clipboard.writeText(path);
      if(id===sequence) notify('已复制'+label);
    } catch {if(id===sequence) window.prompt('复制'+label,path);}
  };
})();

// Resolve a file once, on invocation. Lists may be rebuilt while the menu is open.
window.installFileMenu=function({menu,resolve,icon,trigger}) {
  const open=()=>menu.matches(':popover-open');
  let anchor,top,watch;
  function hide() {
    watch?.disconnect();
    if(open()) menu.hidePopover();
  }
  menu.addEventListener('beforetoggle',e=>{if(e.newState==='closed') watch?.disconnect();});
  function focus(item) {
    item.focus({preventScroll:true});
    const start=item.offsetTop,end=start+item.offsetHeight;
    if(start<menu.scrollTop) menu.scrollTop=start;
    else if(end>menu.scrollTop+menu.clientHeight) menu.scrollTop=end-menu.clientHeight;
  }
  function show(e) {
    const pointer=e.type==='contextmenu';
    if(pointer && e.shiftKey) {
      // Let the native menu work even on widgets with their own right-click action.
      hide();
      e.stopImmediatePropagation();
      return;
    }
    if(e.defaultPrevented || !(e.target instanceof Element)) return;
    const spec=resolve(e.target);
    if(!spec) return hide();
    e.preventDefault();
    if(e.type==='click' && open()) return hide();
    hide();
    anchor=spec.anchor;
    const rect=anchor.getBoundingClientRect();
    top=rect.top;
    // A popover outside an open modal would be visible but inert.
    const host=anchor.closest('dialog[open],:popover-open,#ink-tool') || document.body;
    if(menu.parentNode!==host) host.append(menu);
    menu.setAttribute('aria-label',spec.label);
    menu.toggleAttribute('data-table',!!spec.table);
    menu.toggleAttribute('data-editor',!!spec.editor);
    menu.replaceChildren(...spec.items.map(({label,run,id,symbol,disabled,checked})=>{
      const item=document.createElement('button');
      item.type='button';
      item.tabIndex=-1;
      item.setAttribute('role','menuitem');
      item.disabled=!!disabled;
      if(checked!=null) {
        item.setAttribute('role','menuitemradio');
        item.setAttribute('aria-checked',checked);
      }
      if(id) item.id=id;
      if(icon && symbol) item.innerHTML=icon(symbol);
      item.append(label);
      if(spec.editor&&label.endsWith('高亮')) item.dataset.color=label[0];
      item.onclick=()=>{hide();run();};
      return item;
    }));
    menu.showPopover();
    const {width,height}=menu.getBoundingClientRect();
    const x=pointer?e.clientX:rect.left;
    const y=pointer?e.clientY:rect.bottom+4;
    const above=(pointer?e.clientY:rect.top-4)-height;
    menu.style.left=Math.max(8,Math.min(x,innerWidth-width-8))+'px';
    menu.style.top=Math.max(8,Math.min(innerHeight-height-8,y+height+8>innerHeight?above:y))+'px';
    menu.scrollTop=0;
    focus(menu.firstElementChild);
    if(spec.list) {
      // Reconnect the keyboard return target after a quiet refresh. If a
      // different row has taken its place, dismiss the old file's commands.
      watch=new MutationObserver(()=>{
        if(!open()) return;
        if(!anchor.isConnected) anchor=spec.findAnchor?.();
        if(!anchor?.getClientRects().length || anchor.getBoundingClientRect().top!==top) hide();
      });
      watch.observe(spec.list,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
    }
  }
  addEventListener('contextmenu',show,true);
  document.addEventListener('keydown',e=>{
    if(e.key==='ContextMenu' || (e.shiftKey && e.key==='F10')) show(e);
  });
  if(trigger) trigger.onclick=show;
  menu.onkeydown=e=>{
    if(e.key==='Escape' || e.key==='Tab') {
      if(e.key==='Escape') e.preventDefault();
      e.stopPropagation();
      hide();
      anchor?.focus({preventScroll:true});
      return;
    }
    if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key)) return;
    e.preventDefault();
    const items=[...menu.children].filter(b=>!b.disabled),n=items.length;
    const i=items.indexOf(e.target);
    const next=e.key==='Home'?0:e.key==='End'?n-1:(i+(e.key==='ArrowUp'?-1:1)+n)%n;
    focus(items[next]);
  };
  addEventListener('resize',hide);
  addEventListener('blur',hide);
  document.addEventListener('close',e=>{
    if(menu.parentNode===e.target) {hide();document.body.append(menu);}
  },true);
  document.addEventListener('scroll',()=>{
    if(open() && (!anchor?.isConnected || anchor.getBoundingClientRect().top!==top)) hide();
  },true);
};
