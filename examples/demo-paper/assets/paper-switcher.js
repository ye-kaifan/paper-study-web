'use strict';

// Both navigation panels stay mounted. Switching between them should not
// reset the table of contents, the filter or the folders the reader opened.
window.createPaperSwitcher=function({$,icon,paper,dismissMenu,onReload,list}) {
  const outline=$('#rail-outline'), panel=$('#paper-list'), entries=$('#paper-entries');
  const contents=$('#tab-contents'), library=$('#switch-paper');
  const search=$('input',panel), status=$('[role=status]',panel), count=$('#paper-count');
  const scroll=$('.rail-scroll',panel), folders=new Map();
  const prior=onReload('rail',()=>({
    library:!panel.hidden,top:(panel.hidden?outline:scroll).scrollTop,
    folders:Array.from(folders,([name,group])=>[name,group.open])
  }));
  const expanded=new Map(prior?.folders);
  const cacheKey='paper-reader.library.'+location.href.split(/[?#]/)[0];
  let notice='',cached,rendered=false;

  // Folder labels come from the server. A drive or a parent directory name
  // cannot distinguish a collection from a single standalone article.
  function folderOf(item) {
    return typeof item.folder==='string'?item.folder:'';
  }
  function localIndex(value) {
    try {
      const url=new URL(value);
      return !url.search && !url.hash && /\/index\.html$/.test(url.pathname) &&
        !!readerPaths.fromURL(url);
    } catch { return false; }
  }
  function valid(item) {
    return typeof item?.id==='string' && typeof item.topic==='string' &&
      (location.protocol==='file:' ? localIndex(item.url) :
        !item.url || /^http:\/\/127\.0\.0\.1:\d+\/$/.test(item.url));
  }
  try {
    const data=JSON.parse(localStorage.getItem(cacheKey));
    const catalog=Array.isArray(data)?{papers:data}:data;
    if(Array.isArray(catalog?.papers) && catalog.papers.every(valid)) cached=catalog;
  } catch {}

  const sort=$('#library-sort'), menu=$('#library-order');
  const choices=[...menu.querySelectorAll('[data-order]')];
  const keyFor=item=>'paper/'+item.id+'/'+item.version;
  const key=keyFor(paper);
  const pinIcon='<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.65"><path d="m14 3 7 7-2.8.5-4.4 4.4-.4 4.1L5 10.6l4.1-.4 4.4-4.4Z"/><path d="m9.2 14.8-6 6"/></svg>';
  let pending={}, loading=false, reload=false;
  try { pending=JSON.parse(localStorage.getItem(cacheKey+'.pending'))||{}; } catch {}

  function preferences() {
    const state=cached?.preferences;
    const pinned=new Set(state?.pinned||[]);
    for(const [id,on] of Object.entries(pending.pins||{})) {
      if(on) pinned.add(id);
      else pinned.delete(id);
    }
    const recent={...state?.recent};
    if(pending.opened) recent[key]=Math.max(recent[key]||0,pending.opened);
    return {order:pending.sort||state?.sort||'modified',pinned,recent};
  }
  function menuOpen(open,keyboard=false) {
    menu.hidden=!open;
    sort.setAttribute('aria-expanded',open);
    if(keyboard) (open?$('[aria-checked=true]',menu):sort).focus({preventScroll:true});
  }
  sort.onclick=e=>menuOpen(menu.hidden,!e.detail);
  for(const option of choices) option.onclick=e=>{
    menuOpen(false,!e.detail);
    if(preferences().order!==option.dataset.order) change({sort:option.dataset.order});
  };
  document.addEventListener('pointerdown',e=>{
    if(!menu.hidden && !sort.contains(e.target) && !menu.contains(e.target)) menuOpen(false);
  });
  document.addEventListener('focusin',e=>{
    if(!menu.hidden && e.target!==sort && !menu.contains(e.target)) menuOpen(false);
  });
  function sortKeys(e) {
    if(!menu.hidden && e.key==='Escape') {
      e.preventDefault();
      menuOpen(false,true);
      return true;
    }
    if(e.target!==sort && !menu.contains(e.target)) return false;
    if(e.key==='Tab') {menuOpen(false);return true;}
    if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)) {
      e.preventDefault();
      if(menu.hidden) menuOpen(true,true);
      else {
        const i=choices.indexOf(e.target), n=choices.length;
        const next=e.key==='Home'?0:e.key==='End'?n-1:(i+(e.key==='ArrowUp'?-1:1)+n)%n;
        choices[next].focus();
      }
    }
    return true;
  }

  function withPin(el,id,title,pinned) {
    const row=document.createElement('div'), pin=document.createElement('button');
    row.className='library-row';
    row.dataset.key=id;
    pin.className='library-pin';
    pin.type='button';
    pin.innerHTML=pinIcon;
    pin.title=pinned?'取消置顶':'置顶';
    pin.setAttribute('aria-label',pin.title+'「'+title+'」');
    pin.setAttribute('aria-pressed',pinned);
    pin.onclick=()=>change({pins:{[id]:!pinned}});
    row.append(el,pin);
    return row;
  }

  function article(item) {
    const current=item===paper, el=document.createElement(current?'button':'a');
    el.className='paper-entry';
    el.dataset.reference=item.id+(item.version||'');
    const label=document.createElement('span');
    label.textContent=item.topic;
    el.append(label);
    el.title=[item.translation,item.title,item.id+' · '+item.version].filter(Boolean).join('\n');
    if(current) {
      el.setAttribute('aria-current','page');
      el.onclick=()=>{select(false);dismissMenu();};
    } else if(item.url) {
      el.href=item.url;
      setTheme(el);
    } else {
      el.setAttribute('aria-disabled','true');
      el.title+='\n仅本地文件可用';
    }
    return el;
  }
  function setTheme(el) {
    el.hash='@resume-'+(document.documentElement.dataset.theme==='dark'?'dark':'light');
  }
  // The library can remain open while the reader changes the palette.
  new MutationObserver(()=>entries.querySelectorAll('a[href]').forEach(setTheme))
    .observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});

  function expand(group,open) {
    group.button.setAttribute('aria-expanded',open);
    group.rows.hidden=!open;
  }
  function render() {
    const {order,pinned,recent}=preferences();
    for(const choice of choices) {
      const on=order===choice.dataset.order;
      choice.setAttribute('aria-checked',on);
      if(on) sort.title='排序方式 · '+choice.textContent;
    }
    const compare=(a,b)=>Number(pinned.has(b.id))-Number(pinned.has(a.id)) ||
      (order==='recent' && b.read-a.read) || b.modified-a.modified ||
      a.label.localeCompare(b.label,'zh-CN',{numeric:true}) || a.id.localeCompare(b.id);
    const grouped=new Map(), current=folderOf({folder:cached?.folder});
    for(const item of [paper,...(cached?.papers||[])]) {
      const name=item===paper?current:folderOf(item), id=keyFor(item);
      const modified=(item===paper?cached?.modified:item.modified)||0, read=recent[id]||0;
      if(!grouped.has(name)) grouped.set(name,{id:'folder/'+name,label:name||'根目录',items:[],read:0,modified:0});
      const group=grouped.get(name);
      group.items.push({item,id,label:item.topic,read,modified});
      group.modified=Math.max(group.modified,modified);
      group.read=Math.max(group.read,read);
    }

    const focused=document.activeElement, focusId=focused?.closest('.library-row')?.dataset.key;
    const tree=document.createDocumentFragment();
    for(const [i,[name,folder]] of [...grouped].sort((a,b)=>compare(a[1],b[1])).entries()) {
      const group=document.createElement('div'), button=document.createElement('button');
      const rows=document.createElement('div');
      group.className='paper-folder';
      button.className='folder-toggle';
      button.innerHTML=icon('right')+icon('folder')+'<span></span><small></small>';
      $('span',button).textContent=button.title=folder.label;
      rows.id='paper-folder-'+i;
      rows.className='folder-items';
      button.setAttribute('aria-controls',rows.id);
      for(const entry of folder.items.sort(compare)) {
        rows.append(withPin(article(entry.item),entry.id,entry.label,pinned.has(entry.id)));
      }
      const state={button,rows,group,open:folders.get(name)?.open ?? expanded.get(name) ?? (name===current)};
      button.onclick=()=>{
        const open=rows.hidden;
        if(!search.value.trim()) state.open=open;
        expand(state,open);
      };
      folders.set(name,state);
      group.append(withPin(button,folder.id,folder.label,pinned.has(folder.id)),rows);
      tree.append(group);
    }
    for(const name of folders.keys()) if(!grouped.has(name)) folders.delete(name);
    entries.replaceChildren(tree);
    rendered=true;
    filter();
    if(focusId) {
      const row=[...entries.querySelectorAll('.library-row')].find(el=>el.dataset.key===focusId);
      row?.children[focused.matches('.library-pin')?1:0].focus({preventScroll:true});
    }
  }
  function filter() {
    const query=search.value.trim().toLowerCase();
    let hits=0;
    for(const {button,rows,open,group} of folders.values()) {
      let n=0;
      for(const row of rows.children) {
        const link=row.firstElementChild;
        row.hidden=![button.title,link.title,link.textContent].join(' ').toLowerCase().includes(query);
        if(!row.hidden) n++;
      }
      group.hidden=!n;
      $('small',button).textContent=n;
      expand({button,rows},query?true:open);
      hits+=n;
    }
    count.textContent=hits+' 篇';
    status.textContent=hits?notice:'没有匹配的文献';
    status.hidden=!status.textContent;
  }

  function remember() {
    try {
      if(Object.keys(pending).length) localStorage.setItem(cacheKey+'.pending',JSON.stringify(pending));
      else localStorage.removeItem(cacheKey+'.pending');
    } catch {}
  }
  function change(patch) {
    if(patch.pins) patch.pins={...pending.pins,...patch.pins};
    pending={...pending,...patch};
    remember();
    if(rendered) render();
    load();
  }
  async function load() {
    if(!panel.hidden && (!rendered || !Object.keys(pending).length)) {
      notice=cached?'正在更新目录…':'正在查找本地文献…';
      if(rendered) filter();
      else render();
    }
    if(loading) {reload=true;return;}
    loading=true;
    const sent=pending;
    try {
      const catalog=await list(sent);
      if(!catalog.papers.every(valid)) throw Error('无效的文献目录');
      if(catalog.preferences) {
        // Clear only acknowledged edits. A second click may have changed the
        // order or pinned another row while the first request was in flight.
        const outstanding={...pending};
        for(const field of ['opened','sort']) if(outstanding[field]===sent[field]) delete outstanding[field];
        if(sent.pins) {
          const pins={...pending.pins};
          for(const [id,value] of Object.entries(sent.pins)) if(pins[id]===value) delete pins[id];
          if(Object.keys(pins).length) outstanding.pins=pins;
          else delete outstanding.pins;
        }
        pending=outstanding;
        remember();
      }
      notice=!catalog.preferences?'等待本机服务更新，排序和置顶暂存于浏览器。':
        catalog.papers.length?'':location.protocol!=='file:' && !$('meta[name="project-reader"]')?
          '静态预览只显示本篇。启动本机服务后可切换文献。':'新建的精读页会自动出现在这里。';
      const data=JSON.stringify(catalog);
      const changed=data!==JSON.stringify(cached);
      // Until the first response the placeholder has no known subject.
      // Do not remember its open state as the root group's preference.
      if(!cached && catalog.folder) folders.clear();
      cached=catalog;
      if(changed) try {localStorage.setItem(cacheKey,data);} catch {}
      if(rendered) {
        if(changed) render();
        else filter();
      }
    } catch {
      notice=cached?'本机服务暂时不可用，显示上次读取的目录。':'暂时无法读取目录，点「文献库」重试。';
      if(pending.pins || pending.sort) notice+='排序和置顶待同步。';
      if(rendered) filter();
    } finally {
      loading=false;
      if(reload) {reload=false;load();}
    }
  }
  function select(showLibrary,focus=false) {
    menuOpen(false);
    outline.hidden=showLibrary;
    panel.hidden=!showLibrary;
    const active=showLibrary?library:contents;
    for(const tab of [contents,library]) {
      tab.setAttribute('aria-selected',tab===active);
      tab.tabIndex=tab===active?0:-1;
    }
    if(focus) active.focus({preventScroll:true});
    if(showLibrary) load();
  }
  contents.onclick=()=>select(false);
  library.onclick=()=>select(true);
  $('#rail-tabs').onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
    e.preventDefault();
    select(e.key==='End' || (e.key!=='Home' && panel.hidden),true);
  };
  search.oninput=()=>{filter();scroll.scrollTop=0;};
  panel.onkeydown=e=>{
    if(e.isComposing || e.defaultPrevented || sortKeys(e)) return;
    if(e.key==='Escape') {
      e.preventDefault();
      if(search.value) {search.value='';search.oninput();search.focus();}
      else select(false,true);
      return;
    }
    if(e.key==='Enter' && e.target===search) {
      e.preventDefault();
      entries.querySelector('.folder-items:not([hidden]) .library-row:not([hidden]) a[href]')?.click();
    }
    if(!['ArrowDown','ArrowUp'].includes(e.key)) return;
    const rows=[...entries.querySelectorAll('.folder-toggle,.paper-entry:not([aria-disabled])')].filter(el=>el.offsetWidth);
    if(!rows.length) return;
    e.preventDefault();
    const index=rows.indexOf(e.target);
    rows[(e.key==='ArrowDown'?index+1:index<=0?rows.length-1:index-1)%rows.length].focus();
  };
  // Reading and editing are independent. Opening the library, changing the
  // theme, printing, or loading a background tab must not count as a visit.
  let lastVisit=0;
  function visit() {
    const now=Date.now();
    if(document.hidden || location.search==='?print' || now-lastVisit<250) return;
    lastVisit=now;
    change({opened:now});
  }
  addEventListener('focus',visit);
  document.addEventListener('visibilitychange',visit);
  addEventListener('pageshow',e=>{if(e.persisted) visit();});
  addEventListener('online',load);
  let refreshTimer;
  addEventListener('paper-edited',()=>{
    clearTimeout(refreshTimer);
    if(!panel.hidden) refreshTimer=setTimeout(load,150);
  });
  visit();

  // Keep browsing the collection after following a peer. Ordinary opens
  // still start in the paper's outline.
  if(prior?.library || /^#@resume-(dark|light)$/.test(location.hash)) select(true);
  if(prior) (prior.library?scroll:outline).scrollTop=prior.top;
};
