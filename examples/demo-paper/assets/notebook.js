'use strict';
window.createNotebook=function({$,all,esc,icon,store,toast,sidebar,paper,download,
    items,blocks,sorted,swatches,setColor,quote,title,fresh,remove,put,noteField,goTo,follow,
    filter,query,closeTool,positionTool,colors}) {
  const pane=$('#note-panel'),tools=$('#note-tools'),add=$('#new-note');
  const fmt=window.noteFormat;
  const mobile=matchMedia('(max-width:980px)');
  pane.insertAdjacentHTML('beforeend',
    '<div class="nb-footer"><button id="nb-file" title="复制注释汇总路径">'+icon('file')+'注释汇总</button>'+
    '<span id="nb-status" role="status"></span><button id="nb-more" aria-expanded="false" aria-label="更多注释操作">•••</button></div>'+
    '<div id="nb-actions" hidden><button data-do="export-md">导出 Markdown 摘录</button>'+
    '<button data-do="export">备份注释、书签和草稿 (JSON)</button><button data-do="import">导入备份</button></div>');
  const list=$('#nb-list'),files=$('#nb-actions'),more=$('#nb-more'),search=$('#nb-search');
  add.disabled=search.disabled=false;
  list.before(tools);
  function searchBar(show) {
    tools.hidden=!show;
    search.setAttribute('aria-expanded',show);
    if(show) query.focus();
    else reset();
  }
  search.onclick=()=>{
    searchBar(tools.hidden);
    if(tools.hidden) {render();if(current) toRow(current.item.id);}
  };
  query.placeholder='搜索注释和引文';
  for(const [key,name] of Object.entries(colors)) filter.add(new Option(name+'色高亮',key));
  const status=()=>{
    const [label,hint]=store.project.state();
    const state=$('#nb-status');
    state.textContent=label;
    state.title=hint;
    state.classList.toggle('warning',label!=='已保存到项目' && !label.startsWith('正在'));
    $('#nb-file').title='复制注释汇总路径'+(store.project.notebookPath?' · '+store.project.notebookPath:'');
  };
  new MutationObserver(status).observe($('#project-status'),{childList:true,attributes:true});
  status();
  $('#nb-file').onclick=()=>window.copyFilePath(()=>{
    const path=store.project.notebookPath;
    if(!path) throw Error('项目尚未连接，文件位于本篇的 data/读书笔记.md');
    return path;
  },toast,'注释文件路径');
  function menu(show) {
    files.hidden=!show;
    more.setAttribute('aria-expanded',show);
    for(const btn of all('[data-do]',files)) btn.disabled=$('#'+btn.dataset.do).disabled;
  }
  more.onclick=()=>menu(files.hidden);
  files.onclick=e=>{
    if(e.target.dataset.do) {menu(false);$('#'+e.target.dataset.do).click();}
  };
  document.addEventListener('pointerdown',e=>{
    if(!files.hidden&&!e.target.closest('#nb-more,#nb-actions')) menu(false);
  });

  let current=null,marked=new Set(),dirty=true;
  sidebar.onChange(view=>{
    if(view!=='notes') menu(false);
    else if(dirty) render();
  });
  function toRow(id) {
    const target=$('[data-entry="'+id+'"]',list);
    if(target) list.scrollTop+=target.getBoundingClientRect().top-list.getBoundingClientRect().top-5;
    return target;
  }
  function open(ids,trigger) {
    closeTool();
    marked=new Set(ids||[]);
    searchBar(false);
    render();
    sidebar.show('notes',trigger);
    if(marked.size) {
      const first=sorted().find(x=>marked.has(x.id));
      if(first) toRow(first.id)?.focus({preventScroll:true});
    } else if(current) toRow(current.item.id);
    else list.scrollTop=0;
  }
  for(const el of all('[data-index="annotations"]')) {
    el.setAttribute('aria-controls','notebook');
    el.removeAttribute('aria-haspopup');
    el.onclick=()=>open(null,el);
  }
  $('#notebook').addEventListener('keydown',e=>{
    if(pane.hidden) return;
    if(e.key==='Escape'&&!e.defaultPrevented&&!e.isComposing) {
      if(!files.hidden) menu(false);
      else if(e.target===query && query.value) {query.value='';render();}
      else if(!tools.hidden) {searchBar(false);render();search.focus();}
      else if(sidebar.full) sidebar.expand(false);
      else sidebar.hide();
      e.preventDefault();
    }
  });

  function row(item) {
    const source=item.parts.length?'<button class="nb-origin" title="回到原句"><small>'+esc(title(item))+'</small>'+
      '<div class="ink-excerpt" data-color="'+item.color+'">'+quote(item)+'</div></button>':'<small>'+esc(title(item))+'</small>';
    return '<section class="ink-row" data-entry="'+item.id+'" tabindex="-1">'+source+
      '<div class="book-actions"><button class="edit" title="编辑注释" aria-label="编辑注释">'+icon('edit')+(item.note.trim()?'':'写注释')+'</button>'+
      '<button class="delete" title="删除" aria-label="删除高亮或注释">'+icon('trash')+'</button></div>'+
      (item.note.trim()?'<div class="ink-text prose" title="点击编辑注释">'+fmt.html(item.note)+'</div>':'')+'</section>';
  }
  function render() {
    // Preserve the existing editor, caret and scroll when only the tab changes.
    dirty=pane.hidden;
    if(dirty) return;
    const q=query.value.toLowerCase().trim(),kind=filter.value;
    const rows=sorted().filter(x=>{
      if(kind==='notes' && !x.note.trim()) return false;
      if(kind==='plain' && (x.parts.length||fmt.citations(x.note).length)) return false;
      if(kind==='marks' && x.note.trim()) return false;
      if(Object.hasOwn(colors,kind)&&(!x.parts.length||x.color!==kind)) return false;
      return !q||[title(x),x.note,...x.parts.map(p=>p.text)].some(s=>s.toLowerCase().includes(q));
    });
    const y=list.scrollTop;
    if(current&&!rows.some(x=>x.id===current.item.id)&&!q&&!kind) rows.push(current.item);
    $('#nb-count').textContent=rows.length||'';
    list.innerHTML=rows.map(x=>current?.item.id===x.id?'<div class="nb-slot"></div>':row(x)).join('') ||
       '<div class="empty-books">'+icon('notebook')+'<strong>'+(q||kind?'没有匹配的注释':'还没有注释')+'</strong><p>'+
       (q||kind?'换个关键词或筛选条件试试。':'选中论文中的文字，点「写注释」。<br>也可以点「新建」写独立注释。')+'</p></div>';
    if(current) $('.nb-slot',list)?.replaceWith(current.el);
    for(const node of all('[data-entry]',list)) node.classList.toggle('nb-match',marked.has(node.dataset.entry));
    list.scrollTop=y;
  }
  function changed(id) {
    if(id!==current?.item.id) render();
    else if(!pane.hidden && !query.value && !filter.value) $('#nb-count').textContent=items.size||'';
  }
  function reset(){query.value=filter.value='';}
  query.oninput=filter.onchange=()=>{marked.clear();render();list.scrollTop=0;};
  query.onkeydown=e=>{
    if(!e.isComposing&&e.key==='Enter') $('.nb-origin',list)?.click();
  };
  function back(item) {
    if(mobile.matches && !blocks.get(item.parts[0]?.key)?.node.closest('#reader-guide')) sidebar.hide();
    goTo(item);
  }
  function navigate(e) {
    const a=e.target.closest('a[data-source]');
    if(!a) return false;
    e.preventDefault();
    if(mobile.matches && !pane.hidden && !document.getElementById(a.dataset.source)?.closest('#reader-guide')) sidebar.hide();
    follow(a.dataset.source,a.dataset.anchor,a.closest('[data-entry]')?.dataset.entry);
    return true;
  }
  list.addEventListener('keydown',e=>{
    if((e.key==='Enter'||e.key===' ') && e.target.matches('.prose [data-math]')) {
      e.preventDefault();
      e.target.click();
    }
  });
  list.addEventListener('click',e=>{
    if(navigate(e)||e.target.closest('a')) return;
    const math=e.target.closest('.prose [data-math]');
    if(math && getSelection().isCollapsed) {
      const id=math.closest('[data-entry]').dataset.entry;
      const item=items.get(id);
      if(!item) return;
      edit(item,Number(math.dataset.math),math.getBoundingClientRect().top);
      return;
    }
    const node=e.target.closest('.ink-row');
    if(!node) return;
    const item=items.get(node.dataset.entry);
    if(!item) return;
    if(e.target.closest('.delete')) remove(item);
    else if(e.target.closest('.nb-origin')) back(item);
    else if(e.target.closest('.edit')||e.target.closest('.ink-text')&&getSelection().isCollapsed) edit(item);
  });

  function edit(item,formula,y) {
    searchBar(false);
    sidebar.show('notes');
    if(current?.item.id===item.id) {
      render();
      current.mode('live');
      if(formula!==undefined) current.surface.reveal(formula,y);
      else {toRow(item.id);current.surface.focus();}
      return;
    }
    current?.surface.destroy();
    const el=document.createElement('section');
    el.className='ink-draft';
    el.dataset.entry=item.id;
    el.tabIndex=-1;
    current={item,el};
    const state=current;
    el.innerHTML='<div class="draft-title"><span>'+esc(title(item))+'</span>'+
      (item.parts.length?'<div class="swatches" aria-label="更改颜色">'+swatches(item.color)+'</div>':'')+'</div>'+
      (item.parts.length?'<button class="ink-excerpt nb-origin" title="回到原句" data-color="'+item.color+'">'+quote(item)+'</button>':'')+
      '<div class="field"></div>';
    render();
    if(formula===undefined) toRow(item.id);
    if(item.parts.length) {
      $('.nb-origin',el).onclick=()=>back(state.item);
      $('.swatches',el).onclick=e=>{
        const btn=e.target.closest('button');
        if(!btn) return;
        const color=btn.dataset.color;
        state.item={...state.item,color};
        setColor(el,color);
        $('.ink-excerpt',el).dataset.color=color;
        put(state.item);
      };
    }
    const host=$('.field',el);
    noteField(host,state,()=>{
      if(state!==current) return;
      const anchor=state.surface.formulaAnchor();
      state.surface.destroy();
      current=null;
      marked=new Set([item.id]);
      render();
      const math=anchor && $('[data-entry="'+item.id+'"] [data-math="'+anchor.from+'"]',list);
      if(math) list.scrollTop+=math.getBoundingClientRect().top-anchor.y;
      else toRow(item.id);
    });
    const field=$('textarea',el);
    field.placeholder='写下想法，或选中论文文字，点「引用到注释」…';
    const done=$('.memo-box button',host);
    const preview=document.createElement('div');
    preview.className='prose nb-preview';
    field.after(preview);
    const toolbar=window.noteToolbar(icon);
    done.before(toolbar);
    function refresh() {
      $('.draft-title span',el).textContent=title({...state.item,note:field.value});
    }
    state.surface=window.createNoteEditor(field,done,refresh);
    function mode(view) {
      el.dataset.view=view;
      for(const b of all('[data-view]',toolbar)) {
        const active=b.dataset.view===view;
        b.setAttribute('aria-pressed',active);
        b.title=active?'返回实时编辑':b.dataset.view==='edit'?'Markdown 源码':'预览';
      }
      for(const b of all('[data-format]',toolbar)) b.hidden=view==='preview';
      preview.hidden=view!=='preview';
      preview.innerHTML=preview.hidden?'':field.value.trim()?fmt.html(field.value):'<p class="nb-placeholder">还没有内容</p>';
      state.surface.display(view);
    }
    state.mode=mode;
    mode('live');
    if(formula!==undefined) state.surface.reveal(formula,y);
    else state.surface.focus();
    toolbar.onmousedown=e=>e.preventDefault();
    toolbar.onclick=e=>{
      const b=e.target.closest('button');
      if(!b) return;
      if(b.dataset.format) state.surface.format(b.dataset.format);
      else {
        mode(el.dataset.view===b.dataset.view?'live':b.dataset.view);
        if(preview.hidden) state.surface.focus();
      }
    };
    status();
  }
  add.onclick=()=>edit(fresh());


  // The editor retains its caret while the paper owns the browser selection.
  const picker=$('#cite-choices'),cite=$('#cite-note');
  function closePicker(){
    picker.hidden=true;
    picker.replaceChildren();
    cite.setAttribute('aria-expanded','false');
  }
  const writing=window.createPaperNote({$,icon,store,toast,sidebar,paper,follow,download});
  let lastEditor=sidebar.active;
  sidebar.onChange(view=>{if(view==='notes'||view==='writing') lastEditor=view;});
  const citeAnnotation=()=>current && lastEditor==='notes';
  function citeLabel() {
    const label=citeAnnotation()?'引用到注释':'引用到笔记';
    $('span',cite).textContent=label;
    cite.setAttribute('aria-label',label);
    cite.title=label+'，插入光标处';
  }
  function insertQuote(item,parts) {
    const text=parts.map(part=>{
      const b=blocks.get(part.key);
      const label=title({id:'',parts:[part],note:''},b).replace(/[\[\]\n]/g,' ');
      return '> ['+label+'](../index.html#'+b.id+' "'+part.key+':'+part.from+'")\n> '+part.text.replaceAll('\n','\n> ');
    }).join('\n\n');
    closeTool();
    if(!item) return writing.insert(text);
    edit(item);
    current.surface.insertQuote(text);
    const box=$('.note-surface',current.el).getBoundingClientRect();
    list.scrollTop+=Math.max(0,box.bottom-list.getBoundingClientRect().bottom+8);
    toast('引文已插入注释');
  }
  function citeInto(parts,choose=false) {
    if(!picker.hidden) {closePicker();positionTool();return;}
    if(!choose) return insertQuote(citeAnnotation()?current.item:null,parts);
    const rows=sorted().filter(x=>x.note.trim()&&x.id!==current?.item.id);
    picker.hidden=false;
    cite.setAttribute('aria-expanded','true');
    const option=(text,fn)=>{
      const btn=document.createElement('button');btn.textContent=text;btn.onclick=fn;picker.append(btn);
    };
    option('引用到论文笔记',()=>insertQuote(null,parts));
    if(current) option('插入正在编辑的注释',()=>insertQuote(current.item,parts));
    option('＋ 新建注释并引用',()=>insertQuote(fresh(),parts));
    for(const row of rows) option(title(row)+'　'+row.note.replace(/\s+/g,' ').slice(0,58),()=>insertQuote(row,parts));
    positionTool();
  }
  function previewQuick(host,state) {
    const field=$('textarea',host);
    state.surface=window.createNoteEditor(field,$('.memo-box button',host),positionTool);
    state.surface.focus();
    const observer=new ResizeObserver(positionTool);
    observer.observe($('.note-surface',host));
    const destroy=state.surface.destroy;
    state.surface.destroy=()=>{observer.disconnect();destroy();};
    host.addEventListener('click',navigate);
    const expand=document.createElement('button');
    expand.className='nb-expand';expand.textContent='侧栏编辑';
    expand.onclick=()=>{closeTool();edit(state.item);};
    $('.memo-box>div:last-child',host).insertBefore(expand,$('.memo-box button',host));
  }
  return {open,edit,changed,render,citeInto,citeLabel,closePicker,previewQuick,
    editing:id=>current?.item.id===id};
};
