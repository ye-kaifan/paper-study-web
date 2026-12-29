'use strict';
// Keep the original browser records as a recovery cache and migration source.
window.openReadingStore=async function({storageKey,read,write,paper,toast}) {
  const db=await new Promise((resolve,reject)=>{
    const request=indexedDB.open('paper-reader-notes',1);
    request.onupgradeneeded=()=>request.result.createObjectStore('collections');
    request.onsuccess=()=>resolve(request.result);
    request.onerror=request.onblocked=()=>reject();
  }).catch(()=>null);
  if(db) db.onversionchange=()=>db.close();

  async function collection(key) {
    const name=storageKey+key, stamp=key+'.revision';
    const disk=db && await new Promise((resolve,reject)=>{
      const request=db.transaction('collections').objectStore('collections').get(name);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject();
    }).catch(()=>null);
    const cache=read(key,null);
    const cachedRevision=read(stamp,0);
    // An older tab can still edit an unversioned array after the first migration.
    const useDisk=Array.isArray(disk?.rows) && (!Array.isArray(cache) ||
      (disk.revision>0 && disk.revision>=cachedRevision));
    let revision=useDisk?disk.revision:cachedRevision;
    const data={initial:useDisk?disk.rows:cache,local:true,save,hasSnapshot};
    // Never pair the previous cached rows with a newer project baseline.
    // Quota failures and writes from a second tab can both leave them different.
    function hasSnapshot(rows) {
      return read(stamp,0)<=revision && JSON.stringify(read(key,null))===JSON.stringify(rows);
    }
    if(useDisk && (!Array.isArray(cache) || disk.revision>cachedRevision)) {
      if(write(key,disk.rows)) write(stamp,revision);
    } else if(!useDisk && Array.isArray(cache) &&
      (disk?.revision!==revision || JSON.stringify(cache)!==JSON.stringify(disk.rows))) {
      // Preserve existing notes and bookmarks without waiting for their next edit.
      await commitRows(cache,revision);
    }

    function commitRows(rows,revision) {
      return db && new Promise((resolve,reject)=>{
        const tx=db.transaction('collections','readwrite',{durability:'strict'});
        // Wait for the transaction, not just the individual put request.
        tx.oncomplete=()=>resolve(true);
        tx.onabort=()=>reject();
        tx.objectStore('collections').put({revision,rows},name);
      }).catch(()=>false);
    }

    // Apply the same ordering to edits, deletes, imports and undo.
    async function save(rows) {
      const latest=read(stamp,0);
      if(latest>revision) {
        data.local=false;
        data.onchange?.();
        return 'conflict';
      }
      const current=revision=Math.max(Date.now(),revision+1);
      const cached=write(key,rows) && write(stamp,current);
      data.local=cached || !!db;
      const committed=await commitRows(rows,current);
      if(current!==revision) return 'superseded';
      const verified=committed || (cached && read(stamp,0)===current &&
        JSON.stringify(read(key,null))===JSON.stringify(rows));
      data.local=!!verified;
      data.onchange?.();
      return committed?'committed':verified?'cached':'failed';
    }
    return data;
  }

  function editMemo(host,save,done,label) {
    const field=host.querySelector('textarea'), hint=host.querySelector('small');
    const button=host.querySelector('button');
    const backup=document.querySelector('#export');
    const offerBackup=message=>backup.disabled?toast(message):toast(message,'下载备份',()=>backup.click());
    let change=0, last=field.value;
    hint.textContent=project.state()[0]==='已保存到项目'?'自动保存到项目':project.state()[0];
    async function commit(finish) {
      if(button.disabled) return;
      const seq=++change;
      last=field.value;
      if(finish) button.disabled=field.readOnly=true;
      hint.textContent='正在保存…';
      const result=await save(last);
      if(seq!==change || !field.isConnected) return;
      button.disabled=field.readOnly=false;
      if(result==='failed' || result==='conflict' || result==='superseded') {
        hint.textContent=result==='conflict'?'未保存，其他页面已更新':'未保存，请重试或复制内容';
        if(finish) {
          field.focus({preventScroll:true});
          offerBackup(result==='conflict'?'请先备份当前内容再刷新':'本地保存失败，请重试');
        }
        return;
      }
      const empty=!last.trim();
      if(result==='browser' || result==='separate') {
        hint.textContent=result==='separate'?'已另存冲突副本':'仅暂存于浏览器';
        if(finish) {
          done();
          if(result==='separate') toast('已另存冲突副本，刷新后查看项目版本');
          else offerBackup('未写入项目。'+project.state()[1]);
        }
        return;
      }
      hint.textContent=empty?'空白内容不保留':'已自动保存到项目';
      if(!finish) return;
      done();
      if(result==='empty') return;
      toast(empty?'已清空'+label:label+'已保存到项目');
    }
    field.oninput=e=>{
      if(!e.isComposing) commit(false);
    };
    field.oncompositionend=()=>{if(field.value!==last) commit(false);};
    button.onclick=()=>commit(true);
    field.onkeydown=e=>{
      if(!e.isComposing && (e.key==='Escape' || (e.key==='Enter'&&(e.metaKey||e.ctrlKey)))) {
        e.preventDefault();
        commit(true);
      }
    };
    field.focus({preventScroll:true});
  }
  const [notes,books,drafts]=await Promise.all([
    collection('annotations.'+paper.version),collection('bookmarks'),collection('drafts.'+paper.version)
  ]);
  const project=await window.attachProjectStore({paper,read,write,toast,notes,books,drafts});
  return {notes,books,drafts,editMemo,project};
};
