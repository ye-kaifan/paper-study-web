'use strict';
// Draft text and excerpt order are separate records, so writing in one window
// doesn't overwrite passages collected in another. Neither is a highlight.
window.createDraft=function({$,icon,store,toast,close,panel,show,hide}) {
  const tray=$('#clip-list'), opener=$('#clip-open'), count=$('b',opener);
  const text=$('#draft-text'), include=$('#draft-include'), copy=$('#draft-copy');
  const clear=$('#clip-clear'), undo=$('#clip-undo');
  const preview=$('.chat-quote',panel);
  const api={valid,records,merge,add,paint,suspend,
    clip:el=>clips[Number(el.closest('.clip-row').dataset.clip)]};
  const initial=valid(store.drafts.initial)?store.drafts.initial:[];
  let clips=initial.find(r=>r.id==='clips')?.clips || [], previous=null, copyTimer;
  text.value=initial.find(r=>r.id==='text')?.note || '';

  function valid(rows) {
    return Array.isArray(rows) && rows.every(row=>typeof row?.note==='string' &&
      (row.id==='text' || (row.id==='clips' && !row.note && Array.isArray(row.clips) &&
        row.clips.every(c=>c && ['text','start','where'].every(k=>typeof c[k]==='string') &&
          ['explanation','translated','example'].every(k=>typeof c[k]==='boolean'))))) &&
      new Set(rows.map(r=>r.id)).size===rows.length;
  }
  function records() {
    const rows=[];
    if(text.value) rows.push({id:'text',note:text.value});
    if(clips.length) rows.push({id:'clips',note:'',clips});
    return rows;
  }
  function contains(entry) {
    return clips.some(c=>c.start===entry.start && c.text===entry.text);
  }
  function merge(rows) {
    const messages=[], note=rows.find(r=>r.id==='text')?.note;
    let changed=false;
    if(note && note!==text.value) {
      if(text.value) messages.push('草稿文字保留本地版本');
      else {text.value=note;changed=true;messages.push('已恢复草稿文字');}
    }
    const size=clips.length;
    for(const item of rows.find(r=>r.id==='clips')?.clips || []) {
      if(!contains(item)) clips=[...clips,item];
    }
    if(size!==clips.length) {changed=true;messages.push('补入 '+(clips.length-size)+' 处选文');}
    if(changed) {previous=null;save();}
    return messages;
  }

  function update() {
    count.hidden=!clips.length;
    count.textContent=clips.length;
    opener.classList.toggle('written',!!text.value);
    opener.title=clips.length?'打开草稿本 · '+clips.length+' 处选文':'打开草稿本';
    opener.setAttribute('aria-label',opener.title);
    copy.disabled=!text.value;
    if(!text.value.trim() || !clips.length) include.checked=false;
    include.disabled=!text.value.trim();
    include.parentElement.hidden=!clips.length;
    $('.clip-bar strong').textContent='选文'+(clips.length?' · '+clips.length:'');
    $('#clip-empty').hidden=!!clips.length;
    clear.hidden=!clips.length;
    undo.hidden=!previous;
  }
  // Temporarily lend the chat panel to a single selection. Preserve the
  // expanded rows, scroll position and the reader's choice to include text.
  function suspend() {
    const entries=clips, rows=Array.from(preview.querySelectorAll('.clip-row'));
    const scroll=tray.scrollTop, y=preview.scrollTop;
    tray.style.height=tray.offsetHeight+'px';
    return ()=>{
      tray.append(panel);
      tray.style.height='';
      refresh();
      if(entries===clips) preview.querySelectorAll('.clip-row').forEach((row,i)=>row.replaceWith(rows[i]));
      preview.scrollTop=y;
      tray.scrollTop=scroll;
    };
  }
  function refresh() {
    if(panel.parentNode!==tray) return;
    if(!clips.length) {hide();return;}
    const y=preview.scrollTop;
    show(clips,include.checked?text.value:'');
    preview.scrollTop=y;
  }
  function save(textOnly=false) {
    // Replace arrays on every edit so pending async writes keep their snapshots.
    store.drafts.save(records());
    update();
    api.onchange?.();
    if(!textOnly || include.checked || $('.clip-question',preview)) refresh();
  }
  function add({range,...entry}) {
    // Freeze the displayed TeX and live demo output, never the DOM or a reader's note.
    close();
    if(contains(entry)) return toast('这处选文已在草稿本中');
    previous=null;
    clips=[...clips,entry];
    save();
    toast('已加入草稿 · 共 '+clips.length+' 处选文','查看',()=>tray.showPopover());
  }
  function remove(next) {
    previous=clips;
    clips=next;
    save();
  }
  clear.onclick=()=>remove([]);
  undo.onclick=()=>{
    clips=previous;
    previous=null;
    save();
  };
  function paint(labels) {
    preview.replaceChildren();
    clips.forEach((c,i)=>{
      const row=document.createElement('div'), actions=document.createElement('div');
      row.className='clip-row';
      row.dataset.clip=i;
      actions.className='clip-actions';
      function button(title,glyph,onclick) {
        const el=document.createElement('button');
        el.title=title;
        el.setAttribute('aria-label',title+'第 '+(i+1)+' 处选文');
        el.innerHTML=icon(glyph);
        el.onclick=onclick;
        actions.append(el);
        return el;
      }
      function move(delta) {
        const next=clips.slice();
        [next[i],next[i+delta]]=[next[i+delta],next[i]];
        clips=next;
        previous=null;
        save();
        const target=preview.children[i+delta];
        target.scrollIntoView({block:'nearest'});
        $('button:not([aria-expanded])',target).focus({preventScroll:true});
      }
      const label=document.createElement('span'), body=document.createElement('div');
      label.textContent=labels[i];
      body.className='clip-body';
      body.textContent=c.text;
      const expand=button('展开','down',()=>{
        const open=row.classList.toggle('expanded');
        expand.title=open?'收起':'展开';
        expand.setAttribute('aria-label',expand.title+'第 '+(i+1)+' 处选文');
        expand.setAttribute('aria-expanded',open);
      });
      expand.setAttribute('aria-expanded','false');
      requestAnimationFrame(()=>{expand.hidden=body.scrollHeight<=body.clientHeight+1;});
      if(i) button('上移','up',()=>move(-1));
      if(i<clips.length-1) button('下移','down',()=>move(1));
      button('移除','close',()=>remove(clips.filter((_,j)=>j!==i)));
      row.append(actions,label,body);
      if(i<clips.length-1) row.append('\n\n');
      preview.append(row);
    });
  }

  tray.addEventListener('beforetoggle',e=>{
    // Sharing a draft is opt-in each time. Only this panel can add the free text.
    include.checked=false;
    if(e.newState==='open') {
      close();
      $('#toast').classList.remove('show');
      tray.append(panel);
      update();
      refresh();
      tray.scrollTop=0;
    } else {
      hide();
      $('#ink-tool').append(panel);
    }
  });
  include.onchange=refresh;
  text.oninput=e=>{if(!e.isComposing) save(true);};
  text.oncompositionend=()=>save(true);
  copy.onclick=async()=>{
    try {
      window.cancelPathCopy?.();
      await navigator.clipboard.writeText(text.value);
      copy.textContent='已复制';
    } catch {
      text.focus();
      text.select();
      copy.textContent='请手动复制';
    }
    clearTimeout(copyTimer);
    copyTimer=setTimeout(()=>{copy.innerHTML=icon('copy')+'复制草稿文字';},1800);
  };
  update();
  opener.disabled=false;
  return api;
};
