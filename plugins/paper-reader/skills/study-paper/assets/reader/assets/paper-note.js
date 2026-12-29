'use strict';

// Each document has its own authoritative Markdown file, cache and history.
// Browser state is a recovery copy, never part of the annotation collection.
window.createPaperNote=function({$,icon,store,toast,sidebar,paper,follow,download}) {
  const pane=$('#writing-panel'), dock=$('#notebook'), area=$('#writing-body');
  const field=$('#writing-text'),preview=$('#writing-preview'),tools=$('#writing-tools');
  const done=$('#writing-done'),outline=$('#writing-outline');
  const headings=$('#writing-headings'),path=$('#writing-path'),status=$('#writing-status');
  const message=$('#writing-message'),retry=$('button',message),saveCopy=$('#writing-download');
  const toolbar=window.noteToolbar(icon);
  done.before(toolbar);
  const heading=$('[data-format="heading"]',toolbar),menu=document.createElement('div');
  menu.id='writing-head-options';
  menu.hidden=true;
  heading.setAttribute('aria-controls',menu.id);
  heading.setAttribute('aria-expanded','false');
  const holder=document.createElement('div');
  holder.id='writing-heading-tool';
  heading.before(holder);
  holder.append(heading,menu);
  for(const [level,label] of ['正文','一级标题','二级标题','三级标题','四级标题'].entries()) {
    const button=document.createElement('button');
    button.dataset.level=level;
    button.innerHTML='<b>'+(level?'H'+level:'¶')+'</b>'+label;
    menu.append(button);
  }
  function showHeadings(show) {
    menu.hidden=!show;
    heading.setAttribute('aria-expanded',show);
  }

  const {manager,basename}=readerPaths;
  const fmt=window.noteFormat;
  const main='论文笔记.md',select=$('#writing-select'),add=$('#writing-new');
  const baseKey='paper-reader.writing.'+paper.id+':'+paper.version+':'+location.pathname;
  const choice=baseKey+':selected',positions=new Map();
  // Preserve the original key, including any unsent edits from older pages.
  const keyFor=name=>name===main?baseKey:baseKey+':note:'+name;
  let current=main,switching=false;
  try {
    // A new tab inherits the last choice, then keeps its own on reload.
    const saved=sessionStorage.getItem(choice)||localStorage.getItem(choice);
    if(saved?.startsWith('论文笔记-') && saved.endsWith('.md')) current=saved;
    sessionStorage.setItem(choice,current);
  } catch {}
  function listNotes(names=[]) {
    const options=[...new Set([main,...names,current])];
    select.replaceChildren(...options.map(name=>new Option(name.slice(0,-3),name)));
    select.value=select.title=current;
    select.disabled=options.length<2;
    add.disabled=false;
  }
  listNotes();
  let editor,view='live',loading,saving,timer,retryDelay=1500;
  let version='',filename='',dirty=false,sent=null,conflict=false,composing=false;
  const owner=crypto.randomUUID();
  const resource=job=>store.project.noteResource(job);
  noteRich.connect(resource,toast);
  const edit=source=>{
    if(!editor||conflict) return false;
    if(source && view!=='edit') mode('edit');
    else if(!source && view==='preview') mode('live');
    return true;
  };
  const search=noteTools.findBar(pane,()=>editor,edit);
  const shortcut=window.readerPaths?.shortcut || ((k,sp)=>'⌘'+(sp?' ':'')+k);
  const findButton=document.createElement('button');
  findButton.id='writing-find';
  findButton.title=findButton.ariaLabel='查找与替换　'+shortcut('F');
  findButton.innerHTML=icon('search');
  findButton.onclick=()=>search.bar.hidden?search.show():search.close();
  headings.before(findButton);
  const pdfButton=document.createElement('button');
  pdfButton.id='writing-pdf';
  pdfButton.title=pdfButton.ariaLabel='导出笔记 PDF';
  pdfButton.textContent='PDF';
  pdfButton.onclick=()=>noteTools.printNote(field.value,paper.topic,toast,current.slice(0,-3));
  saveCopy.before(pdfButton);
  pdfButton.disabled=findButton.disabled=true;
  async function external() {
    if(!await settleNote()) return;
    try {
      const result=await resource({open:conflict?basename(filename):current});
      if(result.status==='opened') return;
    } catch {}
    toast('无法打开笔记，请检查本机服务和文件');
  }
  async function showHistory() {
    if(!editor) {sidebar.show('writing');await load();}
    if(!editor||conflict) return toast('请先载入项目版笔记');
    const name=current;
    const revisions=job=>resource(name===main?job:{...job,name});
    return noteTools.history({resource:revisions,settle:settleNote,text:()=>field.value,toast,restore:async text=>{
      if(current!==name||conflict||!edit(false)) return false;
      const cm=editor.cm;
      cm.dispatch({changes:{from:0,to:cm.state.doc.length,insert:text},selection:{anchor:0},
        effects:noteCommands.fold.of([]),userEvent:'input.restore',scrollIntoView:true});
      await flush();
      return !dirty&&!conflict;
    }});
  }

  function cache(name=current) {
    try {
      const data=JSON.parse(localStorage.getItem(keyFor(name)));
      if(data && typeof data.text==='string' && /^[a-f0-9]{64}$/.test(data.version)) return data;
    } catch {}
  }
  function remember() {
    try {
      // Do not overwrite another window's pending changes with a clean copy.
      if(!dirty) {
        const old=cache();
        if(old?.dirty && old.owner!==owner && old.text!==field.value) return true;
      }
      localStorage.setItem(keyFor(current),JSON.stringify({text:field.value,version,dirty,sent,owner}));
      return true;
    } catch {return false;}
  }
  function indicate(label,warning=false) {
    status.textContent=label;
    status.classList.toggle('warning',warning);
    status.title=label+(filename?' · '+filename:'');
  }
  function notice(text='',action='重试') {
    message.hidden=!text;
    $('span',message).textContent=text;
    retry.textContent=action;
  }
  function setPath(file,isCopy=false) {
    filename=file;
    path.dataset.path=file||'';
    path.disabled=!file;
    path.title='单击复制路径，右键查看文件操作'+(file?' · '+file:'');
    path.innerHTML=icon('file')+'<span></span>';
    $('span',path).textContent=isCopy?'冲突副本':current;
  }
  setPath('');
  async function settleNote() {
    if(loading) await loading;
    if(!editor && cache()?.dirty) await load();
    if(editor?.cm.dom.closest('.note-surface').pending.size) {
      toast('图片尚未写入，请稍候');return false;
    }
    if(dirty || saving) await flush();
    if(dirty || composing || (!editor && cache()?.dirty)) {
      toast('笔记尚未保存到项目，请保存后再试');
      return false;
    }
    return true;
  }
  function copyPath() {
    return window.copyFilePath(async()=>{
      // Saving can change the visible document to a conflict copy.
      if(!await settleNote()) return;
      if(filename) return filename;
      if(current!==main) return (await store.project.paperNote(current)).path;
      return fileAction({kind:'note'},'copy');
    },toast,'笔记文件路径');
  }
  async function reveal() {
    if(!await settleNote()) return;
    try {
      const result=await store.project.revealNote(conflict?basename(filename):current===main?'main':current);
      if(result==='revealed') return;
      if(result==='missing') return toast('找不到这份笔记，请检查项目文件');
      toast('无法在'+manager+'中显示，请尝试复制文件路径');
    } catch {toast('无法连接本机保存服务，可先复制文件路径');}
  }
  path.onclick=copyPath;
  saveCopy.onclick=()=>download(paper.topic+'-'+current,field.value,'text/markdown;charset=utf-8');

  // Library rows may belong to a different paper or even a different HTTP port.
  // Only pass stable catalog keys. The local service resolves the actual files.
  async function fileAction(target,action) {
    let result;
    try {result=await store.project.fileAction({...target,action});}
    catch {return toast('无法定位文件，请检查本机保存服务');}
    if(result?.status==='revealed') return;
    if(result?.status==='missing') {
      if(target.kind==='print') return toast('本篇还没有生成默认打印版 PDF');
      if(target.kind==='note') return toast('这篇文献还没有论文笔记文件');
      return toast('找不到该文件或文件夹，请刷新后重试');
    }
    if(!result?.path) return toast('无法在'+manager+'中显示，请尝试复制路径');
    return result.path;
  }
  const currentKey='paper/'+paper.id+'/'+paper.version;
  function action(target,op,label,id) {
    const localNote=target.kind==='note' && (!target.key || target.key===currentKey);
    const run=localNote?(op==='copy'?copyPath:reveal):op==='copy'?
      ()=>window.copyFilePath(()=>fileAction(target,op),toast):()=>fileAction(target,op);
    return {label,run,id,symbol:op==='copy'?'copy':'folder'};
  }
  const files=[
    ['#writing-path,#tab-writing,[data-index="writing"],#writing-more','note','论文笔记'],
    ['#open-pdf','pdf','原文 PDF'],
    ['#export-pdf','print','默认打印版 PDF'],
    ['#topic,#side-paper,.front h1,.front .subtitle','directory','文献目录'],
    ['[data-index="figures"]','images','插图文件夹'],
    ['#tab-notes,#nb-file,[data-index="annotations"]','annotations','注释汇总'],
    ['#tab-guide,.quick [aria-controls="reader-guide"]','source','讲解源稿']
  ];
  function resolveFile(el) {
    const table=el.closest('.note-table');
    if(table) return table.tableMenu(el);
    const surface=el.closest('.note-surface');
    if(surface) return noteCommands.menu(surface,el);
    const row=el.closest('#paper-entries .library-row');
    if(row) {
      const key=row.dataset.key,anchor=row.querySelector('.folder-toggle,.paper-entry');
      const list=$('#paper-entries');
      const findAnchor=()=>$('.library-row[data-key="'+CSS.escape(key)+'"] :is(.folder-toggle,.paper-entry)',list);
      if(key.startsWith('folder/')) return {...fileItems(anchor,{kind:'folder',key},'文件夹'),list,findAnchor};
      const pdf={kind:'pdf',key},dir={kind:'directory',key},note={kind:'note',key};
      return {anchor,list,findAnchor,label:'文献文件操作',items:[
        action(pdf,'show','在'+manager+'中显示原文 PDF'),
        action(dir,'show','打开文献目录'),
        action(note,'show','在'+manager+'中显示论文笔记'),
        action(pdf,'copy','复制原文 PDF 路径'),
        action(dir,'copy','复制文献目录路径'),
        action(note,'copy','复制论文笔记路径')
      ]};
    }
    const figure=el.closest('#article [data-fig],#panel.lightbox .enlarge,#panel.figure-list .item');
    if(figure) {
      const image=$('img',figure)?.getAttribute('src')?.split('/').pop();
      if(image) return fileItems(figure,{kind:'image',image},'原图');
    }
    for(const [selector,kind,label] of files) {
      const anchor=el.closest(selector);
      if(anchor) return fileItems(anchor,{kind},label);
    }
  }
  function fileItems(anchor,target,label) {
    const directory=['folder','directory','images'].includes(target.kind);
    return {anchor,label:label+'操作',items:[
      action(target,'show',directory?'在'+manager+'中打开文件夹':'在'+manager+'中显示','writing-reveal'),
      action(target,'copy',directory?'复制文件夹路径':'复制文件路径','writing-copy'),
      ...target.kind==='note'?[
        {id:'writing-external',label:manager==='访达'?'打开笔记（优先 Obsidian）':'用默认应用打开',run:external,symbol:'file'},
        {id:'writing-versions',label:'历史版本',run:showHistory,symbol:'history',disabled:conflict},
        {label:'导出笔记 PDF',run:()=>pdfButton.click(),symbol:'download',disabled:!editor}
      ]:[]
    ]};
  }
  window.installFileMenu({menu:$('#writing-file-menu'),trigger:$('#writing-more'),icon,resolve:resolveFile});

  // All writes use the last acknowledged file revision. Only the latest
  // unacknowledged text needs retrying, even if the previous response was lost.
  function schedule(ms) {
    clearTimeout(timer);
    timer=setTimeout(()=>flush(),ms);
  }
  function changed() {
    if(!editor || field.readOnly) return;
    dirty=true;
    indicate(remember()?'待保存':'等待写入项目');
    if(!composing) schedule(320);
  }
  field.oninput=e=>{composing=e.isComposing;changed();};
  field.oncompositionend=()=>{composing=false;changed();};
  function flush(leaving=false) {
    clearTimeout(timer);
    if(saving) return saving;
    if(!editor || !dirty || composing || conflict) return;
    saving=(async()=>{
      while(dirty && !composing) {
        indicate('正在保存…');
        try {
          if(sent!==null) {
            // An earlier POST may have committed without sending its receipt.
            const disk=await store.project.paperNote(current);
            if(disk.text===sent) version=disk.version;
          }
          const text=sent=field.value;
          remember();
          const result=await store.project.paperNote(current,{text,base:version},leaving);
          sent=null;
          retryDelay=1500;
          if(!result.conflict) version=result.version;
          if(field.value!==text) continue;
          dirty=false;
          if(result.conflict) {
            conflict=field.readOnly=true;
            setPath(result.conflict,true);
            indicate('已另存副本',true);
            notice('项目文件已有新内容。此处显示你的副本，点下方文件名可复制路径。','载入项目版');
            mode('preview');
            toast('论文笔记有其他修改，当前内容已另存为 Markdown 副本');
            try {if(cache()?.owner===owner) localStorage.removeItem(keyFor(current));} catch {}
            break;
          }
          setPath(result.path);
          remember();
          notice();
          indicate('已保存到项目');
        } catch {
          const safe=remember();
          indicate(safe?'仅暂存于浏览器':'保存失败',true);
          notice(safe?'暂未写入项目，恢复连接后会自动补存。':'尚未保存，请先下载副本。');
          schedule(retryDelay);
          retryDelay=Math.min(30000,retryDelay*2);
          break;
        }
      }
    })().finally(()=>{saving=null;});
    return saving;
  }
  // Save only view metadata. load() still reads the project version and
  // performs its normal unsaved-draft recovery before we position the editor.
  function captureView() {
    const top=scrollBox().scrollTop;
    if(view==='preview') return {name:current,view,top};
    const cm=editor.cm;
    const y=cm.scrollDOM.getBoundingClientRect().top-cm.documentTop;
    const block=cm.lineBlockAtHeight(Math.max(0,y));
    return {name:current,view,top,line:cm.state.doc.lineAt(block.from).number,offset:y-block.top,
      version:dirty?null:version,caret:cm.state.selection.main.head,
      folded:cm.dom.closest('.note-surface').layout().folded};
  }
  let resume=sidebar.onReload('writing',()=>{
    if(sidebar.active==='writing') return editor?captureView():resume;
  });
  if((resume?.name||main)!==current) resume=null;
  if(['preview','edit'].includes(resume?.view)) view=resume.view;
  function restoreView(saved) {
    const cm=editor.cm,doc=cm.state.doc;
    if(saved.version && saved.version===version && saved.caret<=doc.length && Array.isArray(saved.folded)) {
      cm.dispatch({selection:{anchor:saved.caret},effects:noteCommands.fold.of(saved.folded)});
    }
    const box=scrollBox();
    if(view==='preview' || !saved.top || !saved.line || saved.line>doc.lines) {
      box.scrollTop=saved.top;
      return;
    }
    // Scroll to a source line first so the virtualized editor measures
    // that part of the document before we restore the intra-line offset.
    const pos=doc.line(saved.line).from;
    cm.dispatch({effects:ReaderCM.EditorView.scrollIntoView(pos,{y:'start',yMargin:0})});
    requestAnimationFrame(()=>{
      if(editor.cm!==cm || view!==saved.view || cm.state.doc!==doc || pane.hidden) return;
      box.scrollTop+=cm.documentTop+cm.lineBlockAt(pos).top+saved.offset-box.getBoundingClientRect().top;
    });
  }
  function mount(text) {
    const oldView=view;
    search.close(false);
    editor?.destroy();
    field.value=text;
    field.readOnly=false;
    area.hidden=tools.hidden=false;
    $('#writing-loading').hidden=true;
    pdfButton.disabled=findButton.disabled=saveCopy.disabled=headings.disabled=false;
    editor=window.createNoteEditor(field,done,()=>{});
    mode(oldView);
    if(resume && !pane.hidden) restoreView(resume);
    resume=null;
  }
  function displayNote(name,disk,local) {
    const changedFile=name!==current;
    const update=changedFile || !editor || version!==disk.version || conflict;
    if(changedFile) {
      if(editor && !conflict) positions.set(current,captureView());
      current=name;
      try {sessionStorage.setItem(choice,name);} catch {}
      try {localStorage.setItem(choice,name);} catch {}
      resume=positions.get(name);
      view=resume?.view||'live';
      sent=null;
      retryDelay=1500;
      closeOutline();
    } else if(conflict) view='live';
    conflict=false;
    listNotes(disk.names);
    setPath(disk.path);
    notice();
    if(local?.dirty && local.text!==disk.text) {
      version=local.sent===disk.text?disk.version:local.version;
      mount(local.text);
      changed();
      return flush();
    }
    version=disk.version;
    if(update) mount(disk.text);
    remember();
    indicate('已保存到项目');
  }
  function load(force=false) {
    if(store.project.staticPage) {
      $('#writing-loading').hidden=true;
      add.disabled=select.disabled=true;
      indicate('静态预览');
      notice('下载精读页后，在该目录运行 python reader_server.py --open 即可编辑并保存本篇笔记。');
      retry.hidden=true;
      return;
    }
    if(loading) return loading;
    if(switching || saving || dirty || (conflict&&!force)) return;
    const before=version,local=editor?null:cache();
    indicate(editor?'正在核对项目文件…':'正在读取笔记…');
    loading=(async()=>{
      try {
        const disk=await store.project.paperNote(current);
        if(dirty || saving || composing || version!==before) return;
        return displayNote(current,disk,local);
      } catch(error) {
        if(dirty || saving || conflict) return;
        if(error.status===404 && current!==main && !local?.dirty && !editor) {
          try {
            const disk=await store.project.paperNote(main);
            toast('上次打开的笔记已移走，已返回默认笔记');
            return displayNote(main,disk,cache(main));
          } catch {}
        }
        if(local) {
          version=local.version;
          mount(local.text);
          if(local.dirty) {sent=local.sent??null;changed();return;}
        }
        if(!editor) $('#writing-loading').hidden=true;
        indicate('未连接项目',true);
        notice(editor?'暂时无法核对项目文件，当前显示缓存。':'暂时无法读取论文笔记，请检查本篇的项目连接。');
      }
    })().finally(()=>{loading=null;});
    return loading;
  }

  // Keep the current editor and its cache key together until all writes have
  // settled AND the next file has actually been read. Failed switches are inert.
  async function switchNote(name,create=false) {
    if(switching) return '正在切换笔记，请稍候';
    const wasConflict=conflict;
    switching=pane.inert=true;
    try {
      if(!await settleNote()) return '当前笔记尚未保存，请稍后重试';
      if(!wasConflict && conflict) return '当前改动已另存为冲突副本，请先核对';
      const local=cache(name);
      if(create && local?.dirty) return '同名笔记还有未保存的内容，请换一个名称';
      const disk=await store.project.paperNote(name,create?{create:true}:undefined);
      if(dirty || saving || composing) return '当前笔记仍有改动，请保存后重试';
      await displayNote(name,disk,local);
      return '';
    } catch(error) {
      if(error.status===409) return '已有同名笔记，请换一个名称';
      if(error.status===404) return '找不到这份笔记，请检查文件是否已移走';
      return create?'无法新建笔记，请检查本机保存服务':'无法读取笔记，请检查本机保存服务';
    } finally {
      select.value=current;
      switching=pane.inert=false;
    }
  }
  select.onchange=async()=>{
    const name=select.value;
    select.value=current;
    if(name===current) return;
    const error=await switchNote(name);
    if(error) toast(error);
    select.focus({preventScroll:true});
  };
  add.onclick=()=>{
    const dialog=document.createElement('dialog');
    dialog.id='writing-create';
    dialog.setAttribute('aria-labelledby','writing-create-title');
    dialog.innerHTML='<form><h2 id="writing-create-title">新建论文笔记</h2>'+
      '<input id="writing-name" aria-label="笔记名称" placeholder="输入名称，例如「板书」" autocomplete="off" autofocus>'+
      '<div role="status"></div><div><button type="button">取消</button><button type="submit">创建</button></div></form>';
    document.body.append(dialog);
    const input=$('input',dialog),hint=$('[role=status]',dialog),submit=$('[type=submit]',dialog),cancel=$('[type=button]',dialog);
    const suffix=()=>input.value.trim().normalize().replace(/^论文笔记-/,'').replace(/\.md$/i,'').trim();
    const name=()=>'论文笔记-'+suffix()+'.md';
    function feedback(error='') {
      hint.classList.toggle('warning',!!error);
      hint.textContent=error||'文件名为 '+(suffix()?name():'论文笔记-名称.md');
    }
    input.oninput=()=>feedback();
    cancel.onclick=()=>dialog.close();
    dialog.onkeydown=e=>e.stopPropagation();
    dialog.oncancel=e=>{if(submit.disabled) e.preventDefault();};
    dialog.onclose=()=>dialog.remove();
    $('form',dialog).onsubmit=async e=>{
      e.preventDefault();
      if(submit.disabled) return;
      const label=suffix();
      if(!label || label==='.' || label==='..') return feedback('请输入笔记名称');
      if([...label].length>60) return feedback('名称最多可用 60 个字符');
      if(/[/\\:*?"<>|\x00-\x1f\x7f]/.test(label)) return feedback('名称中不能包含斜杠、冒号、引号等特殊字符');
      cancel.disabled=input.disabled=submit.disabled=true;
      hint.textContent='正在创建…';
      const error=await switchNote(name(),true);
      if(error) {
        cancel.disabled=input.disabled=submit.disabled=false;
        feedback(error);
        input.focus();
        return;
      }
      dialog.close();
      editor.focus();
    };
    feedback();
    dialog.showModal();
  };
  retry.onclick=()=>dirty?flush():load(true);
  addEventListener('pagehide',()=>flush(true));
  addEventListener('online',()=>{if(dirty) flush();else if(!pane.hidden) load();});
  addEventListener('focus',()=>{if(!pane.hidden && !dirty) load();});
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) flush(true);
    else if(!pane.hidden) dirty?flush():load();
  });

  function closeOutline() {
    outline.hidden=true;
    headings.setAttribute('aria-expanded','false');
  }
  headings.onclick=()=>{
    if(!outline.hidden) return closeOutline();
    const entries=editor.headings();
    outline.replaceChildren();
    if(!entries.length) outline.textContent='输入 # 加空格创建标题，使用 ## 或 ### 创建下级标题。';
    const base=Math.min(...entries.map(t=>t.level));
    entries.forEach(({level,label,line},i)=>{
      const button=document.createElement('button');
      button.textContent=label;
      button.style.paddingLeft=(10+(level-base)*13)+'px';
      button.onclick=()=>{
        closeOutline();
        if(view==='preview') {
          const h=preview.querySelectorAll('h1,h2,h3,h4,h5,h6')[i];
          if(h) preview.scrollTop+=h.getBoundingClientRect().top-preview.getBoundingClientRect().top-12;
        } else editor.jumpTo(line);
      };
      outline.append(button);
    });
    if(!conflict) noteTools.outline(entries,outline,editor,closeOutline,edit);
    outline.hidden=false;
    headings.setAttribute('aria-expanded','true');
  };
  document.addEventListener('pointerdown',e=>{
    if(!menu.hidden && !holder.contains(e.target)) showHeadings(false);
    if(!outline.hidden && !e.target.closest('#writing-headings,#writing-outline')) closeOutline();
  });
  function scrollBox() {return view==='preview'?preview:$('.cm-scroller',area);}
  function mode(next) {
    if(!editor) return;
    const box=scrollBox(),percent=box.scrollTop/Math.max(1,box.scrollHeight-box.clientHeight);
    const switching=(next==='preview')!==(view==='preview');
    view=next;
    const reading=view==='preview';
    showHeadings(false);
    for(const button of toolbar.querySelectorAll('[data-view]')) {
      button.setAttribute('aria-pressed',button.dataset.view===view);
      button.title=button.dataset.view===view?'返回实时编辑':button.dataset.view==='edit'?'Markdown 源码':'预览';
    }
    toolbar.hidden=conflict;
    findButton.disabled=conflict;
    if(reading&&!search.bar.hidden) search.close(false);
    for(const b of toolbar.querySelectorAll('[data-format]')) b.hidden=reading;
    done.hidden=conflict;
    done.textContent=reading?'编辑':'完成';
    done.title=reading?'返回实时编辑':'保存并预览  '+shortcut('Enter',true);
    preview.hidden=!reading;
    preview.innerHTML=reading?(field.value.trim()?fmt.html(field.value):'<p class="nb-placeholder">还没有内容</p>'):'';
    editor.display(view);
    if(switching) requestAnimationFrame(()=>{
      if(view!==next) return;
      const el=scrollBox();
      el.scrollTop=percent*(el.scrollHeight-el.clientHeight);
    });
  }
  toolbar.onmousedown=e=>e.preventDefault();
  toolbar.onclick=e=>{
    const b=e.target.closest('button');
    if(!b) return;
    if(b===heading) {showHeadings(menu.hidden);return;}
    showHeadings(false);
    if(b.dataset.level!=null) editor.setHeading(Number(b.dataset.level));
    else if(b.dataset.format) editor.format(b.dataset.format);
    else if(b.dataset.view) {
      mode(view===b.dataset.view?'live':b.dataset.view);
      if(view!=='preview') editor.focus();
    }
  };
  done.onclick=()=>{
    if(view==='preview') {mode('live');editor.focus();}
    else {flush();mode('preview');}
  };
  dock.addEventListener('keydown',e=>{
    if(pane.hidden || e.isComposing || e.keyCode===229) return;
    if(e.key==='Escape'&&!search.bar.hidden) {
      e.preventDefault();e.stopPropagation();search.close();return;
    }
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s') {e.preventDefault();flush();}
    if(e.key==='Escape' && !menu.hidden) {
      showHeadings(false);heading.focus();e.preventDefault();e.stopPropagation();return;
    }
    if(e.key==='Escape' && !e.target.matches('.note-cell-input') && (!outline.hidden || sidebar.full) && !$('.math-source',area)) {
      e.preventDefault();
      e.stopPropagation();
      if(!outline.hidden) closeOutline();else sidebar.expand(false);
    }
  },true);
  preview.onkeydown=e=>{
    if((e.key==='Enter'||e.key===' ') && e.target.matches('[data-math]')) {
      e.preventDefault();e.target.click();
    }
  };
  area.onclick=e=>{
    const a=e.target.closest('a[data-source]');
    if(a) {
      e.preventDefault();
      e.stopPropagation();
      if(matchMedia('(max-width:980px)').matches && !document.getElementById(a.dataset.source)?.closest('#reader-guide')) sidebar.hide();
      follow(a.dataset.source,a.dataset.anchor,null,field.value);
      return;
    }
    const math=e.target.closest('#writing-preview [data-math]');
    if(math && !conflict && getSelection().isCollapsed) {
      const y=math.getBoundingClientRect().top;
      mode('live');
      editor.reveal(Number(math.dataset.math),y);
    }
  };
  function onView(name) {
    closeOutline();
    showHeadings(false);
    if(name==='writing') {
      editor?.measure();
      load();
    } else {
      flush(true);
    }
  }
  sidebar.onChange(onView);
  if(sidebar.active==='writing' || cache()?.dirty) load();
  async function insert(text) {
    if(switching) {toast('正在切换笔记，请稍后再插入引文');return;}
    sidebar.show('writing');
    if(loading) await loading;
    if(!editor || conflict || switching) {toast('请先读取论文笔记，再插入引文');return;}
    if(view==='preview') mode('live');
    editor.insertQuote(text);
    flush();
    toast('引文已插入论文笔记');
  }
  return {insert};
};
