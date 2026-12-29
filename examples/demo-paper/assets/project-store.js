'use strict';
// The regular file:// page and the optional loopback page share one project file.
// A project folder may be copied. Never send notes to another copy's running process.
window.attachProjectStore=async function({paper,read,write,toast,notes,books,drafts}) {
  const file='data/'+paper.id+'-'+paper.version+'.json';
  const session=crypto.randomUUID();
  const localPage=document.querySelector('meta[name="project-reader"]') && location.hostname==='127.0.0.1';
  const staticPage=!localPage && location.protocol!=='file:';
  const statusButton=document.querySelector('#project-status');
  let connection, problem='', conflict='', pending=0;
  let notebookPath='', notebookError='';
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const offline=staticPage?'静态预览仅在浏览器暂存标注。请下载到本机并启动保存服务以使用论文笔记。':'连接暂时中断，恢复后会自动补存改动';
  const missing='尚未写入项目';
  const damaged='项目文件无法读写，已保留原文件';

  async function findService() {
    if(localPage) return {url:'/reading'};
    if(location.protocol!=='file:') throw Error(offline);
    const config=await new Promise(resolve=>{
      const script=document.createElement('script');
      script.src='data/connection.js?'+Date.now();
      script.onerror=()=>{script.remove();resolve(null);};
      script.onload=()=>{
        const link=window.readerConnection;
        delete window.readerConnection;
        script.remove();
        resolve(link);
      };
      document.head.append(script);
    });
    if(!config || typeof config.key!=='string' || !Number.isInteger(config.port) ||
       !readerPaths.matchesRoot(new URL(location.href),config.root)) throw Error(offline);
    return {...config,url:'http://127.0.0.1:'+config.port+'/reading'};
  }

  async function request(update,link=connection,signal,leaving=false) {
    const headers={'Content-Type':'application/json'};
    if(link.key) headers['X-Reader-Key']=link.key;
    const body=JSON.stringify({paper:paper.id,version:paper.version,...update});
    const res=await fetch(link.url,{method:'POST',headers,credentials:'omit',redirect:'error',
      keepalive:leaving && new Blob([body]).size<60000,signal:signal || AbortSignal.timeout((update?.document||update?.noteResource)?15000:4000),body});
    if(update?.document) {
      if(!res.ok) throw Object.assign(Error('无法读写论文笔记'),{status:res.status});
      const reply=await res.json();
      if((link.instance && link.instance!==reply.instance) || !reply.document?.version || !reply.document.path)
        throw Error('请检查本篇的保存服务');
      if(update.document.name && readerPaths.basename(reply.document.path).normalize()!==update.document.name)
        throw Error('笔记文件名与请求不符');
      if((update.document.text!==undefined || update.document.create) && !reply.document.conflict)
        dispatchEvent(new Event('paper-edited'));
      return reply.document;
    }
    if(!update?.prefill && res.status===409) {
      notebookError=(await res.json()).notebookError;
      throw Error(damaged);
    }
    if(!res.ok) throw Error(res.status===403?offline:damaged);
    const reply=await res.json();
    if(link.instance && link.instance!==reply.instance) throw Error(damaged);
    if(update?.noteResource) return reply.noteResource;
    if(update?.revealNote) return reply.revealNote;
    if(update?.fileAction) return reply.fileAction;
    if(update?.prefill) return reply;
    if(update?.library) {
      if(!Array.isArray(reply.papers)) throw Error(offline);
    } else if(reply.data?.format!=='paper-reader/1' || reply.data.paper!==paper.id ||
              reply.data.version!==paper.version) throw Error(damaged);
    if(update?.field && !reply.conflict) dispatchEvent(new Event('paper-edited'));
    if(!update?.library) {
      notebookPath=reply.notebookPath||'';
      notebookError=reply.notebookError||'';
    }
    return reply;
  }

  async function prefill(job,signal) {
    signal.throwIfAborted();
    const link=await Promise.race([findService().catch(()=>null),new Promise((_,reject)=>{
      signal.addEventListener('abort',()=>reject(signal.reason),{once:true});
    })]);
    if(!link) return 'unavailable';
    const reply=await request({prefill:job},link,signal);
    return reply.prefill || 'unavailable';
  }

  async function listPapers(change={}) {
    if(staticPage) return {folder:'',papers:[],preferences:{}};
    // Re-read the link after a worker or port change. The directory can be
    // healthy even when a notebook cannot be read.
    const link=await findService();
    const {folder,papers,modified,preferences}=await request({library:true,change},link,undefined,true);
    connection=link;
    if(problem===offline && !pending) {
      try {await connect();} catch(e) {if(e.message===damaged) problem=damaged;}
      refresh();
    }
    return {folder,papers,modified,preferences};
  }

  function state() {
    if(notebookError) return ['请检查注释文件',notebookError];
    if(conflict) return ['已另存冲突副本','文件 data/'+conflict+' 保留了你的改动，刷新后查看项目版本。'];
    if(pending) return ['正在写入项目…','正在保存到 '+file];
    if(problem || notes.error || books.error || drafts.error) {
      const cached=notes.local && books.local && drafts.local;
      return [cached?'仅暂存于浏览器':'保存失败，请备份',problem||notes.error||books.error||drafts.error];
    }
    if(unseen) return ['有新记录，请刷新','重新连接后发现项目里的记录与当前页面不同，刷新后可见。'];
    return ['已保存到项目',file+' · 其他浏览器刷新后可见'];
  }
  function refresh() {
    const [label,hint]=state();
    const warning=!!(unseen || notebookError || conflict || problem || notes.error || books.error || drafts.error);
    statusButton.textContent=label;
    statusButton.title=hint;
    statusButton.classList.toggle('warning',warning);
    const footer=document.querySelector('#book-footer span');
    footer.textContent=label;
    footer.title=hint;
    footer.classList.toggle('warning',warning);
    const draftStatus=document.querySelector('#draft-status');
    draftStatus.textContent=label;
    draftStatus.title=hint;
    draftStatus.classList.toggle('warning',warning);
  }
  statusButton.onclick=()=>toast(state()[1]);

  const collections=[[notes,'annotations'],[books,'bookmarks'],[drafts,'drafts']];
  let project, connecting, initialized=false, unseen=false;
  function connect() {
    if(!connecting) connecting=(async()=>{
      connection=await findService();
      const latest=(await request()).data;
      // A page opened offline is already displaying its browser records.
      // Never replace an open editor or claim unseen disk rows are on screen.
      if(!project && initialized) {
        unseen=collections.some(([cache,field])=>cache.needsRefresh(latest[field]));
      }
      project=latest;
      problem='';
    })().finally(()=>{connecting=null;});
    return connecting;
  }
  try {
    await connect();
  } catch(e) {
    problem=e.message===damaged?damaged:offline;
    // At login the first connection can precede the per-user listener.
    if(problem===offline && connection) {
      await new Promise(resolve=>setTimeout(resolve,600));
      try {await connect();} catch {}
    }
  }

  async function bind(cache,field) {
    const mark='project.'+paper.version+'.'+field;
    const browserSave=cache.save;
    let base=read(mark,[]);
    if(!Array.isArray(base)) base=[];
    let rows=cache.initial;
    // Pre-note releases saved bookmarks as an array of paragraph IDs.
    if(Array.isArray(rows) && field==='bookmarks')
      rows=rows.map(x=>typeof x==='string'?{id:x,note:''}:x);

    // Offline edits in this browser are pending writes, not remote changes.
    cache.needsRefresh=disk=>!same(disk,rows||[]) && !(Array.isArray(rows) && same(disk,base));
    function remember(snapshot) {
      base=snapshot;
      if(cache.hasSnapshot(snapshot)) write(mark,snapshot);
    }
    // The server can accept some rows and keep others in a conflict copy.
    // Confirm just this tab's accepted edits, including accepted deletions.
    // Adopting the whole remote list would delete unseen rows on the next save.
    function confirm(snapshot,disk) {
      const old=new Map(base.map(row=>[row.id,row]));
      const local=new Map(snapshot.map(row=>[row.id,row]));
      const remote=new Map(disk.map(row=>[row.id,row]));
      for(const [id,row] of local) if(same(remote.get(id),row)) old.set(id,row);
      for(const id of old.keys()) if(!local.has(id) && !remote.has(id)) old.delete(id);
      base=[...old.values()];
    }
    let unconfirmed;
    async function send(snapshot) {
      // A lost reply is ambiguous: the previous write may already be on
      // disk. Only advance the baseline if a fresh read confirms it.
      if(unconfirmed) confirm(unconfirmed,project[field]);
      unconfirmed=snapshot;
      const reply=await request({session,field,base,rows:snapshot});
      unconfirmed=null;
      return reply;
    }
    if(project) {
      try {
        let latest=project[field];
        if(!Array.isArray(latest)) throw Error(offline);
        // A clean cache always follows the file, including deletions from another
        // browser. A dirty cache contributes just its changes, even after a restart.
        if(Array.isArray(rows) && !same(rows,base)) {
          const reply=await send(rows);
          latest=reply.data[field];
          if(reply.conflict) conflict=reply.conflict;
        }
        if(!same(rows,latest) && await browserSave(latest)==='conflict') throw Error('conflict');
        cache.initial=latest;
        remember(latest);
        cache.local=true;
      } catch(e) {
        cache.error=e.message==='conflict'?'其他页面已有改动，请刷新':e.message===damaged?damaged:offline;
      }
    }

    let queue=Promise.resolve(), change=0, retry, delay=1500;
    // Retry only outstanding edits. Leave an idle reader and its worker asleep.
    function retryLater(snapshot) {
      if(staticPage) return;
      const seq=change;
      clearTimeout(retry);
      retry=setTimeout(async()=>{
        try {await connect();}
        catch(e) {
          if(seq!==change) return;
          if(e.message===damaged) {cache.error=damaged;refresh();return;}
          delay=Math.min(30000,delay*2);
          retryLater(snapshot);
          return;
        }
        if(seq===change) await cache.save(snapshot);
      },delay);
    }
    if((problem===offline || cache.error===offline) && Array.isArray(rows) && !same(rows,base)) {
      cache.error=offline;
      retryLater(rows);
    }
    cache.save=rows=>{
      clearTimeout(retry);
      const seq=++change, browser=browserSave(rows);
      pending++;
      refresh();
      // Serialize writes for each collection. A slower early keystroke must not
      // overwrite the last one or acknowledge the user's Done action.
      queue=queue.then(async()=>{
        const result=await browser;
        if(seq!==change || result==='superseded') return 'superseded';
        // A newer tab owns the shared browser cache. Leave it alone and
        // let the project's three-way merge save this tab's own changes.
        try {
          if(!project || cache.error===offline || unconfirmed) await connect();
          if(seq!==change) return 'superseded';
          const reply=await send(rows);
          delay=1500;
          cache.local=true;
          cache.error='';
          if(reply.conflict) {
            conflict=reply.conflict;
            confirm(rows,reply.data[field]);
            // On reload prefer the main file. The alternate has its own copy.
            if(cache.hasSnapshot(rows)) write(mark,rows);
            return 'separate';
          }
          // The UI may not know about new rows in another browser yet. Save
          // only its own view as the baseline, never mark unseen rows deleted.
          remember(rows);
          return 'project';
        } catch(e) {
          cache.error=e.message===damaged?damaged:offline;
          if(cache.error===offline && seq===change) retryLater(rows);
          if(result==='conflict') return 'conflict';
          return cache.local?'browser':'failed';
        }
      }).finally(()=>{
        pending--;
        refresh();
        if(!pending && (cache.error || problem || conflict)) toast(conflict?'已另存冲突副本，刷新后查看项目版本':missing+'。'+(cache.error||problem));
      });
      return queue;
    };
  }
  await Promise.all(collections.map(([cache,field])=>bind(cache,field)));
  initialized=true;
  refresh();
  if(conflict) toast('旧记录与项目内容不同，已另存冲突副本');
  if(!staticPage && (problem || notes.error || books.error || drafts.error)) toast(state()[1]);
  if(notebookError) toast(notebookError);
  // File actions and read-backs may be the first operation after the service
  // changed ports. Keep writes on the fast path, particularly at pagehide.
  async function currentService() {
    connection=await findService();
    return connection;
  }
  async function paperNote(name,edit,leaving=false) {
    const writing=edit?.text!==undefined;
    const link=writing && connection ? connection : await currentService();
    const job=writing?{...edit,session}:{...edit};
    if(name!=='论文笔记.md') job.name=name;
    return request({document:job},link,undefined,leaving);
  }
  async function revealNote(target) {
    return request({revealNote:target},await currentService());
  }
  async function fileAction(options) {
    return request({fileAction:options},await currentService());
  }
  async function noteResource(job) {
    return request({noteResource:job},await currentService());
  }
  return {staticPage,refresh,state,noteResource,paperNote,revealNote,fileAction,listPapers,prefill,get notebookPath(){return notebookPath;}};
};
