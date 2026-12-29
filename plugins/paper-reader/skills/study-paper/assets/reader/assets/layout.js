'use strict';

// One tab, one page transition. Only a reload of this exact paper consumes
// the snapshot. New visits, links and history navigation keep their own rules.
window.createReaderReload=function(storageKey) {
  const key='paper-reader.reload',capture=new Map();
  let previous;
  try {
    const raw=sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
    if(raw && performance.getEntriesByType('navigation')[0]?.type==='reload') {
      const saved=JSON.parse(raw);
      if(saved?.paper===storageKey && saved.url===location.href) previous=saved;
    }
  } catch {} // Reading and editing still work if tab storage is unavailable.
  addEventListener('pagehide',()=>{
    const state={...previous,paper:storageKey,url:location.href};
    for(const [name,read] of capture) {
      try {state[name]=read();} catch {} // A panel may still be mounting.
    }
    try {sessionStorage.setItem(key,JSON.stringify(state));} catch {}
  });
  return (name,read)=>{
    capture.set(name,read);
    return previous?.[name];
  };
};

// The right pane is available immediately, even while the project store loads.
// All views stay mounted so switching tabs preserves scroll, selection and edits.
window.createReaderSidebar=function({$,preserve,dismissMenu,hasGuide,onReload}) {
  const pane=$('#notebook'),top=$('#open-notes'),listeners=[];
  const tabs={notes:$('#tab-notes'),writing:$('#tab-writing'),guide:$('#tab-guide')};
  const views={notes:$('#note-panel'),writing:$('#writing-panel'),guide:$('#reader-guide')};
  tabs.guide.hidden=!hasGuide;
  const names=Object.keys(tabs).filter(name=>!tabs[name].hidden);
  const label=hasGuide?'注释、笔记与讲解':'注释与笔记';
  pane.setAttribute('aria-label',label);
  top.title='打开'+label;
  top.setAttribute('aria-label',top.title);
  if(!hasGuide) {
    $('#query input').placeholder='搜索正文、公式或文献…';
    $('#clip-empty').textContent='选中文字，点「加入草稿」，就能把多处选文放在一起提问。';
  }
  const writing=$('[data-index="writing"]');
  writing.onclick=()=>change('writing',writing);
  const defaultTab='writing';
  let selected=defaultTab,returnTo=top,full=false;
  const toggle=$('#notebook-expand');
  $('#side-paper').textContent=$('#topic').textContent;

  // Keep the paper and all three panels mounted. Only the visible list
  // needs a scroll anchor when changing width. CodeMirror anchors itself.
  function resize(apply,expanded=full) {
    const list=selected==='guide'?$('#guide-list'):selected==='notes'?$('#nb-list'):null;
    const rect=list?.getBoundingClientRect();
    const anchor=rect?.width ? document.elementFromPoint(rect.left+rect.width/2,rect.top+13)
      ?.closest('.explanation > *,summary,.note,.ink-row') : null;
    const previous=anchor?.getBoundingClientRect().top;
    if(full!==expanded) {
      full=expanded;
      document.body.classList.toggle('pane-full',full);
      toggle.title=full?'返回侧栏视图  Esc':'展开为完整视图';
      toggle.setAttribute('aria-label',full?'返回侧栏视图':'展开为完整视图');
      toggle.setAttribute('aria-pressed',full);
      $('path',toggle).setAttribute('d',full?'M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5':'M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5');
    }
    if(apply) apply();
    if(anchor && list.contains(anchor)) list.scrollTop+=anchor.getBoundingClientRect().top-previous;
  }
  function expand(value) {
    if(!pane.hidden && value!==full) resize(null,value);
  }
  toggle.onclick=()=>expand(!full);

  function change(next,trigger) {
    const wasOpen=!pane.hidden,open=!!next;
    if(open) dismissMenu();
    if(trigger) returnTo=trigger;
    if((wasOpen?selected:null)===next) return;
    const focusInside=pane.contains(document.activeElement);
    if(open) selected=next;
    else expand(false);
    function display() {
      pane.hidden=!open;
      document.body.classList.toggle('notebook-open',open);
      for(const name of Object.keys(tabs)) {
        views[name].hidden=name!==next;
        tabs[name].setAttribute('aria-selected',name===selected);
        tabs[name].tabIndex=name===selected?0:-1;
      }
      $('#note-actions').hidden=selected!=='notes';
      $('#writing-actions').hidden=selected!=='writing';
      $('#guide-all').hidden=selected!=='guide';
      top.setAttribute('aria-expanded',open);
      top.title=open?'收起右侧栏':'打开'+label;
      top.setAttribute('aria-label',top.title);
    }
    // Only opening or closing the whole pane changes the paper's width.
    if(wasOpen!==open) preserve(display);
    else display();
    for(const fn of listeners) fn(next);
    if(!open && focusInside) (returnTo.offsetWidth?returnTo:top).focus({preventScroll:true});
  }
  function hide(){change(null);}
  top.onclick=()=>{
    if(!pane.hidden) return hide();
    change(defaultTab,top);
    tabs[selected].focus({preventScroll:true});
  };
  $('#notebook-close').onclick=hide;
  for(const [name,tab] of Object.entries(tabs)) tab.onclick=()=>change(name);
  $('.side-tabs').onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault();
    const step=e.key==='ArrowRight'?1:-1;
    const name=e.key==='Home'?names[0]:e.key==='End'?names.at(-1):names[(names.indexOf(selected)+step+names.length)%names.length];
    change(name);
    tabs[name].focus({preventScroll:true});
  };
  return {show:change,hide,resize,expand,onReload,get full(){return full;},get active(){return pane.hidden?null:selected;},onChange:fn=>listeners.push(fn)};
};

window.installReaderLayout=function({read,write,preserve,media,sidebar}) {
  const body=document.body,rail=document.getElementById('rail');
  function divider(pane,label,property,key,min,right=false) {
    const handle=document.createElement('div');
    handle.className='width-handle';
    handle.setAttribute('role','separator');
    handle.setAttribute('aria-orientation','vertical');
    handle.setAttribute('aria-controls',pane.id);
    handle.setAttribute('aria-label','调整'+label+'宽度');
    handle.title=right?'向左拖动可展开为完整视图，向右拖回侧栏。双击恢复默认宽度':'拖动调整左侧栏宽度，双击恢复默认。也可使用左右方向键';
    handle.tabIndex=0;
    pane.append(handle);
    let saved=read(key,null),drag=null,frame=0;
    const maxWidth=()=>right?Math.max(min,Math.min(760,Math.round(innerWidth*.51))):
      media.matches?Math.floor(innerWidth*.87):Math.max(360,Math.min(innerWidth-620,Math.round(innerWidth*.55)));
    // The paper has a minimum reading width in split view. Use the actual
    // boundary even if the left rail is wider than its default.
    const available=()=>innerWidth-rail.offsetWidth;
    const splitLimit=()=>Math.max(min,Math.min(maxWidth(),available()-540));
    const clamp=value=>Math.min(maxWidth(),Math.max(min,Math.round(value)));
    function paint(value) {
      if(Number.isFinite(value)) body.style.setProperty(property,clamp(value)+'px');
      else body.style.removeProperty(property);
    }
    function measure() {
      if(!pane.offsetWidth || !handle.offsetWidth) return;
      handle.setAttribute('aria-valuemin',min);
      handle.setAttribute('aria-valuemax',right?available():maxWidth());
      handle.setAttribute('aria-valuenow',pane.offsetWidth);
      handle.setAttribute('aria-valuetext',right && sidebar.full?'完整视图':pane.offsetWidth+' 像素');
    }
    function apply(value,commit,expanded=false) {
      sidebar.resize(()=>preserve(()=>paint(value)),right?expanded:sidebar.full);
      if(commit) {
        saved=value;
        write(key,saved);
      }
      measure();
    }
    paint(saved);
    const observer=new ResizeObserver(measure);
    observer.observe(pane);
    if(right) observer.observe(rail);
    window.addEventListener('resize',()=>{if(!drag){paint(saved);measure();}});
    handle.onpointerdown=e=>{
      if(e.button!==0 || !e.isPrimary) return;
      e.stopPropagation();
      drag={id:e.pointerId,x:e.clientX,width:pane.offsetWidth,full:right && sidebar.full,
        limit:right?splitLimit():maxWidth(),dx:0};
      handle.setPointerCapture(e.pointerId);
      handle.focus({preventScroll:true});
      body.classList.add('resizing-pane');
    };
    function move(commit) {
      const {width,dx,full,limit}=drag;
      // Pull past the split limit to snap open. Do not persist a transient
      // drag width: returning to the sidebar restores the pre-drag setting.
      if(right) {
        const threshold=36;
        const expanded=full?dx<threshold:width-dx>=limit+threshold;
        if(expanded || full) return apply(saved,false,expanded);
      }
      const next=Math.min(limit,clamp(width+(right?-dx:dx)));
      if(next===width) apply(saved,false);
      else apply(next,commit);
    }
    handle.onpointermove=e=>{
      if(e.pointerId!==drag?.id) return;
      drag.dx=e.clientX-drag.x;
      if(!frame) frame=requestAnimationFrame(()=>{frame=0;move(false);});
    };
    function finish(e) {
      if(e.pointerId!==drag?.id) return;
      cancelAnimationFrame(frame);
      frame=0;
      body.classList.remove('resizing-pane');
      if(e.type==='pointerup') {
        drag.dx=e.clientX-drag.x;
        move(true);
      } else apply(saved,false,drag.full);
      drag=null;
    }
    handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=finish;
    handle.ondblclick=()=>apply(null,true);
    handle.onkeydown=e=>{
      const step=(e.shiftKey?40:12)*(right?-1:1);
      switch(e.key) {
        case 'ArrowLeft':
          if(right && pane.offsetWidth>=splitLimit()) sidebar.expand(true);
          else apply(Math.min(right?splitLimit():maxWidth(),clamp(pane.offsetWidth-step)),true);
          break;
        case 'ArrowRight':
          if(right && sidebar.full) sidebar.expand(false);
          else apply(clamp(pane.offsetWidth+step),true);
          break;
        case 'Home':apply(min,true);break;
        case 'End':if(right) sidebar.expand(true);else apply(maxWidth(),true);break;
        case 'Enter':apply(null,true);break;
        default:return;
      }
      e.preventDefault();
    };
  }
  divider(document.getElementById('notebook'),'右侧栏','--note-width','noteWidth',320,true);
  divider(rail,'左侧栏','--rail-width','railWidth',196);
};
