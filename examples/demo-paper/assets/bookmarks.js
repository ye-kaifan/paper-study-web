'use strict';
// Store the id and the reader's own note together, in insertion order, per paper.
window.createBookmarks=function({$,all,icon,esc,inline,paper,ordered,resolvePlace,showPanel,panel,panelBody,toast,here,download,annotations,store}) {
  const saved=new Map();
  const {books}=store, {draft}=annotations;
  const initial=books.initial;
  for (const entry of Array.isArray(initial)?initial:[]) {
    // The first release stored an array of unit ids, e.g. ["part-13"].
    const p=resolvePlace(typeof entry==='string'?entry:entry?.id);
    if (p) saved.set(p.id,typeof entry?.note==='string'?entry.note:'');
  }
  const input=$('#book-tools input'), order=$('#book-tools select');
  const hereButton=$('#save-here'), counter=$('#open-books b');
  const inLibrary=()=>panel.open && panel.classList.contains('bookmarks');
  let current;
  const records=()=>Array.from(saved,([id,note])=>({id,note}));
  function status() {
    store.project.refresh();
    $('#export').disabled=!saved.size && !annotations.count && !draft.records().length;
  }
  annotations.onchange=store.notes.onchange=books.onchange=draft.onchange=status;
  function persist() {
    const saving=books.save(records());
    status();
    return saving;
  }
  function sync() {
    const count=saved.size;
    $('.quick [data-index="bookmarks"] span').textContent=count;
    counter.hidden=!count;
    counter.textContent=count;
    $('#open-books').title='我的书签（'+count+'）';
    $('#open-books').setAttribute('aria-description','已收藏 '+count+' 处');
    status();
    if(inLibrary()) {
      const marked=saved.has(current.id);
      hereButton.innerHTML=icon('bookmark')+(marked?'已收藏此处':'收藏此处');
      hereButton.disabled=marked;
      hereButton.title=current.section+' · '+current.label+' · P. '+current.page;
    }
  }
  function save(p) {
    if(saved.has(p.id)) return;
    saved.set(p.id,'');
    persist();
    sync();
    if (inLibrary()) {
      input.value='';
      render();
      focusRow(p.id);
      if (!books.local) toast('仅本次有效，请导出备份');
    } else toast(books.local?'已添加书签':'书签仅本次有效','写备注',()=>openLibrary(p.id));
  }
  function remove(id) {
    const memo=saved.get(id);
    const next=[...saved.keys()];
    const after=next[next.indexOf(id)+1];
    saved.delete(id);
    persist();
    sync();
    if(inLibrary()) render();
    toast(books.local?'已移除书签':'仅从当前页面移除','撤销',()=>{
      const entries=[...saved];
      const anchor=entries.findIndex(([key])=>key===after);
      entries.splice(anchor<0?entries.length:anchor,0,[id,memo]);
      saved.clear();
      for(const [key,note] of entries) saved.set(key,note);
      persist();
      sync();
      if(inLibrary()) render();
      toast(books.local?'已恢复书签':'已恢复到当前页面');
    });
  }
  // Keep the same place IDs for old bookmarks, links and reading positions.
  const toggle=$('#bookmark-selection');
  annotations.onselect=(place,multiple)=>{
    toggle.hidden=!place;
    if(!place) return;
    const marked=saved.has(place.id);
    const label=marked?'移除书签':'添加书签';
    toggle.setAttribute('aria-pressed',marked);
    toggle.setAttribute('aria-label',label);
    toggle.title=label+(multiple?'（选文起点）':'')+' · '+place.section+' · '+place.label;
    toggle.onclick=()=>{
      annotations.close();
      if(saved.has(place.id)) remove(place.id);
      else save(place);
    };
  };
  sync();
  const matches=(p,q)=>!q || [p.section,p.label,p.title,saved.get(p.id),...p.fields.map(f=>f.text)]
    .some(t=>t && t.toLowerCase().includes(q));
  function bookRow(p) {
    const note=saved.get(p.id);
    const title=p.label==='正文' && document.body.dataset.mode==='en'?p.fields[0].text:p.title;
    return '<div class="book-row" data-id="'+p.id+'">'+
      '<a href="#'+p.id+'" class="book-link"><small><b>'+esc(p.label)+'</b>'+esc(p.section)+' · P. '+esc(p.page)+'</small>'+
      '<div class="book-preview">'+inline(title,false)+'</div></a>'+
      '<div class="book-actions"><button class="edit" title="编辑备注">'+icon('edit')+(note.trim()?'编辑':'写备注')+'</button>'+
      '<button class="delete" aria-label="移除书签" title="移除书签">'+icon('trash')+'</button></div>'+
      (note.trim()?'<button class="memo" title="编辑备注">'+esc(note)+'</button>':'')+'</div>';
  }
  function render() {
    const q=input.value.trim().toLowerCase();
    const list=(order.value==='paper'?ordered.filter(p=>saved.has(p.id)):[...saved.keys()].reverse().map(resolvePlace))
      .filter(p=>matches(p,q));
    $('#panel-title').textContent='我的书签 · '+(q?list.length+' / ':'')+saved.size;
    hereButton.hidden=$('#book-tools').hidden=!saved.size && !q;
    panelBody.innerHTML=list.map(bookRow).join('') || (q?
      '<div class="empty-books"><strong>没有匹配的书签</strong><button id="reset-filter">清除筛选</button></div>':
      '<div class="empty-books">'+icon('bookmark')+'<strong>从想再读的地方开始</strong>'+
      '<p>选中正文、公式、图注或讲解中的文字，点击「书签」。<br>跨段选择时，书签指向选文的起点。</p>'+
      '<button id="first-book">收藏当前位置</button></div>');
    $('#reset-filter')?.addEventListener('click',()=>{input.value='';render();input.focus();});
    $('#first-book')?.addEventListener('click',()=>save(current));
  }
  function focusRow(id,editing=false) {
    const row=$('.book-row[data-id="'+id+'"]',panelBody);
    if(!row) return;
    if(editing) edit(row);
    else {
      row.classList.add('located');
      row.scrollIntoView({block:'nearest'});
    }
  }
  function edit(row) {
    const id=row.dataset.id;
    if($('.memo-box',row)) return $('textarea',row).focus();
    const editor=document.createElement('div');
    editor.className='memo-box';
    editor.innerHTML='<textarea rows="3" placeholder="写下疑问或想回看的细节…" aria-label="书签备注"></textarea>'+
      '<div><small role="status"></small><button>完成</button></div>';
    const field=$('textarea',editor);
    field.value=saved.get(id);
    $('.memo',row)?.remove();
    row.append(editor);
    store.editMemo(editor,text=>{
      saved.set(id,text);
      return persist();
    },()=>{
      const y=panelBody.scrollTop;
      render();
      panelBody.scrollTop=y;
      $('.book-row[data-id="'+id+'"] .edit',panelBody)?.focus({preventScroll:true});
    },'书签备注');
    editor.scrollIntoView({block:'nearest'});
  }
  panelBody.addEventListener('click',e=>{
    if(!inLibrary()) return;
    const row=e.target.closest('.book-row');
    if(!row) return;
    if(e.target.closest('.delete')) remove(row.dataset.id);
    if(e.target.closest('.edit,.memo')) edit(row);
  });
  function openLibrary(editId) {
    current=here();
    showPanel('我的书签','','bookmarks');
    input.value='';
    status();
    sync();
    render();
    if(editId) focusRow(editId,true);
  }
  for(const trigger of all('[data-index="bookmarks"]')) trigger.onclick=()=>openLibrary();
  hereButton.onclick=()=>save(current);
  input.oninput=()=>{render();panelBody.scrollTop=0;};
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing) $('.book-link',panelBody)?.click();};
  order.onchange=()=>{render();panelBody.scrollTop=0;};

  // Portable local backup. Only accept known targets from this edition of this paper.
  $('#export').onclick=()=>{
    const data={format:'paper-reader/1',paper:paper.id,version:paper.version,bookmarks:records(),annotations:annotations.records(),drafts:draft.records()};
    download(paper.id+paper.version+'-阅读备份.json',JSON.stringify(data,null,2),'application/json');
  };
  const fileInput=$('#backup');
  $('#import').onclick=()=>fileInput.click();
  fileInput.onchange=async()=>{
    const file=fileInput.files[0];
    fileInput.value='';
    if(!file) return;
    let data;
    try {
      data=JSON.parse(await file.text());
      if(data?.format!=='paper-reader/1'||!Array.isArray(data.bookmarks)||!annotations.valid(data.annotations??[])||
        !draft.valid(data.drafts??[]) || data.bookmarks.some(b=>typeof b?.id!=='string'||typeof b?.note!=='string')) throw Error();
    } catch {return toast('请选择阅读器导出的 JSON 备份文件');}
    if(data.paper!==paper.id||data.version!==paper.version) return toast('这份备份属于其他论文或版本');
    let added=0, filled=0, conflicts=0, skipped=0;
    for(const {id,note} of data.bookmarks) {
      const p=resolvePlace(id);
      if(!p) {skipped++;continue;}
      if(!saved.has(p.id)) {saved.set(p.id,note);added++;}
      else if (note.trim() && !saved.get(p.id).trim()) {saved.set(p.id,note);filled++;}
      else if (note.trim() && note!==saved.get(p.id)) conflicts++;
    }
    persist();
    sync();
    if(inLibrary()) {
      input.value='';
      render();
      panelBody.scrollTop=0;
    }
    const messages=annotations.merge(data.annotations??[]);
    messages.push(...draft.merge(data.drafts??[]));
    if(added) messages.push('新增 '+added+' 条书签');
    if(filled) messages.push('补入 '+filled+' 条备注');
    if(conflicts) messages.push(conflicts+' 条备注保留本地内容');
    if(skipped) messages.push('跳过 '+skipped+' 个未知位置');
    if(!books.local || !annotations.local || !store.drafts.local) messages.push('仅本次有效');
    toast(messages.join('，')||'本地记录已是最新');
  };
};
