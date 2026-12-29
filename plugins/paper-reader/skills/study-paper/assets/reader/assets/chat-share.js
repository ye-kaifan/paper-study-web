'use strict';
// Share only the explicit selection and its source. Do not append neighboring notes.
window.createChatShare=function({$,icon,paper,store,resolve,toast,position,close,selection}) {
  const panel=$('#chat-share'), toggle=$('#add-chat'), source=$('.chat-source',panel);
  const pathLine=$('.chat-path',panel);
  const preview=$('.chat-quote',panel), status=$('small',panel), manual=$('textarea',panel);
  const current=$('#codex-current');
  const tray=$('#clip-list'), grip=$('.clip-bar strong',tray);
  const recovery=$('.chat-recovery',panel), confirm=$('#chat-empty'), enable=$('#chat-enable');
  const destinations=[
    {link:$('#codex-new'),name:'Codex',url:'codex://new?prompt='},
    {link:$('#gemini-task'),target:'gemini',name:'Gemini',start:'新建对话并选择「任务」',
      url:'googlegemini://agent?action=prefill&prompt='},
    {link:$('#antigravity-new'),target:'antigravity',name:'Antigravity',start:'打开新会话',
      url:'antigravity://open?prompt='},
  ];
  const mac=/Mac|iPad|iPhone/.test(navigator.platform), paste=mac?'⌘V':'Ctrl+V';
  const reference=paper.sourceUrl || (paper.arxiv?'arXiv:'+paper.arxiv:
    paper.doi?'DOI '+paper.doi:paper.id+' · '+paper.version);
  let excerpt=null, checking=null, fallback=null;

  function resetCheck() {
    checking?.abort();
    checking=fallback=null;
    recovery.hidden=true;
    status.classList.remove('chat-warning');
    for(const {link} of destinations) link.removeAttribute('aria-busy');
  }
  function notice(message,warning=true) {
    status.textContent=message;
    status.classList.toggle('chat-warning',warning);
    position();
    (recovery.hidden?status:recovery).scrollIntoView({block:'nearest'});
  }
  async function prefill(destination,permission=false) {
    if(!excerpt || checking) return;
    resetCheck();
    const {name,target,link,start}=destination, item=excerpt;
    const attempt=checking=new AbortController();
    link.setAttribute('aria-busy','true');
    manual.hidden=true;
    notice(permission?'正在请求辅助功能权限…':'正在检查 '+name+' 的输入框…',false);
    const timer=setTimeout(()=>attempt.abort(new DOMException('timeout','TimeoutError')),10000);
    let result;
    try {
      const job=permission?{permission:true}:{target,prompt:item.prompt.toWellFormed()};
      result=await store.project.prefill(job,attempt.signal);
    } catch {
      result='unverified';
    } finally {
      clearTimeout(timer);
      if(checking===attempt) {
        link.removeAttribute('aria-busy');
        checking=null;
      }
    }
    if(item!==excerpt || panel.hidden || attempt.signal.reason?.name==='AbortError') return;
    const again='回到这里再点「'+link.textContent.trim()+'」。';
    if(permission) {
      if(result==='ready') return notice('已启用自动检查。请再点一次应用按钮。',false);
      if(result==='permission') return notice('请在「系统设置 → 隐私与安全 → 设备控制和数据访问」中打开「精读预填」，'+again);
      return notice('未能打开授权提示，可直接打开「应用程序」中的「精读预填」。');
    }
    if(result==='filled') return notice('已填入 '+name+' 草稿，尚未发送。',false);
    if(result==='occupied') return notice(name+' 输入框已有内容，已保留。请清空后重试。');
    if(result==='prepare' || result==='closed' || result==='unknown')
      return notice('未找到可安全填写的输入框。请在 '+name+' '+start+'，确认输入框为空。'+again);
    if(result==='busy' || result==='expired') return notice('本次未填入。请稍候再点一次应用按钮。');
    if(result==='long') return notice('选文过长，请缩短选文或用上方的复制按钮。');
    if(result==='permission' || result==='unavailable') {
      fallback=destination;
      enable.hidden=result!=='permission';
      recovery.hidden=false;
      confirm.textContent='已确认空白，预填到 '+name;
      const why=result==='permission'?'未授权自动检查。':'当前无法自动检查。';
      return notice(why+'请先在 '+name+' '+start+'。如果有草稿，请先另存，确认输入框为空再继续。');
    }
    notice('未能确认 '+name+' 是否收到选文。请先检查草稿，仍为空时可重试或复制粘贴。');
  }
  enable.onclick=()=>{if(fallback) prefill(fallback,true);};
  confirm.onclick=()=>{
    if(!excerpt || !fallback || checking) return;
    // Manual fallback only. A primary click, middle click or drag can never
    // follow a cached, unguarded URL. Keep the user's prompt byte-for-byte.
    const {name,url}=fallback, link=document.createElement('a');
    link.rel='noreferrer';
    link.href=url+encodeURIComponent(excerpt.prompt.toWellFormed())+'&readerAttempt='+crypto.randomUUID();
    resetCheck();
    notice('已请求打开 '+name+'，无法自动核实。若输入框仍为空，可重试或用上方的复制按钮。',false);
    link.click();
  };

  function localPath(element) {
    // Resolve against this copy of the paper, including when served on loopback.
    const base=location.protocol==='file:' ? location.href :
      location.hostname==='127.0.0.1' && $('meta[name="project-reader"]')?.dataset.indexUri;
    const href=typeof element==='string'?element:element?.getAttribute('data-manuscript') || element?.getAttribute('src') || element?.getAttribute('href');
    if(!base || !href) return '';
    try {
      const url=new URL(href,base);
      return readerPaths.fromURL(url);
    } catch {}
    return '';
  }

  function sources(passages) {
    // A library selection can refer to another paper. Never attach the open
    // article's PDF to those entries.
    if(passages.every(p=>p.kind==='catalog')) {
      return passages.flatMap(p=>{
        const path=localPath(p.index);
        return path?[[p.where,path]]:[];
      });
    }
    const pdf=localPath($('#open-pdf'));
    const explanation=passages.some(p=>p.explanation);
    const translated=passages.some(p=>p.translated);
    const example=passages.some(p=>p.example);
    // Generated readers keep editable text in body.txt. Older papers use the
    // loaded manuscript itself. A mixed selection needs each file only once.
    const manuscript=(explanation || translated) && localPath($('script[data-manuscript]'));
    const demo=example && localPath($('script[data-examples]'));
    const files=[];
    if(passages.some(p=>p.kind==='writing')) {
      const path=$('#writing-path').dataset.path || localPath('data/'+encodeURIComponent($('#writing-select').value));
      if(path) files.push(['论文笔记',path]);
    }
    if(passages.some(p=>p.kind==='annotation')) {
      const path=localPath('data/读书笔记.md');
      if(path) files.push(['注释文件',path]);
    }
    if(demo) files.push(['交互算例',demo]);
    if(explanation && manuscript) files.push(['精读讲解稿',manuscript]);
    if(pdf) files.push(['本地原文 PDF',pdf]);
    if(!explanation && manuscript) files.push(['本地译稿',manuscript]);
    return files;
  }

  function showFiles(files) {
    pathLine.hidden=!files.length;
    pathLine.replaceChildren();
    // Clip the directory visually only. The native selection still needs the full paths.
    for(const [label,path] of files) {
      const row=document.createElement('div'), name=document.createElement('span');
      const full=document.createElement('bdi');
      full.dir='ltr';
      full.textContent=name.title=path;
      name.append(full);
      row.append(label+' · ',name);
      if(pathLine.childNodes.length) pathLine.append('\n');
      pathLine.append(row);
    }
  }

  function describe(places) {
    const unique=list=>[...new Set(list)];
    const pages=unique(places.flatMap(b=>String(b.place.page).split('–')));
    const page=pages.length?'第 '+unique([pages[0],pages.at(-1)]).join('–')+' 页':'';
    const sections=unique(places.map(b=>b.place.section));
    const section=unique([sections[0],sections.at(-1)]).join('至');
    const labels=unique(places.map(b=>b.language==='en'?'英文原文':b.language==='zh'?'中文译文':b.place.label));
    const explanation=places.some(b=>b.place.node.matches('.note'));
    const translated=places.some(b=>b.language==='zh');
    const example=places.some(b=>b.node.matches('.example'));
    let kind=labels.length===1?labels[0]:labels.every(s=>s==='英文原文'||s==='中文译文')?'中英对照':'跨段选文';
    if(explanation) {
      if(labels.length>1) kind='正文与讲解';
      else if(example) kind='讲解与算例';
      else kind='精读讲解';
    }
    const where=[section,page,kind,explanation && places[0] && '#'+places[0].id].filter(Boolean).join(' · ');
    return {where,explanation,translated,example};
  }

  function passage(parts) {
    const locations=parts.map(resolve);
    const paragraphs=locations.map((loc,i)=>{
      if(!loc) return parts[i].text;
      const display=loc.b.node.matches('.formula');
      return loc.runs.map(run=>{
        if(run instanceof Range) return run.toString();
        const tex=$('annotation',run).textContent;
        return display?'\\['+tex+'\\]':'\\('+tex+'\\)';
      }).join('');
    });
    const places=locations.filter(Boolean).map(({b})=>b);
    const run=parts.length===1 && locations[0]?.runs.length===1 && locations[0].runs[0];
    return {...describe(places),text:paragraphs.join('\n'),
      start:parts[0].key+':'+parts[0].from,range:run instanceof Range?run:null};
  }

  function prepare(passages,question) {
    const files=sources(passages);
    const location=p=>p.where+(p.noteId?' · note:'+p.noteId:'');
    const label=passages.length>1?passages.length+' 处摘录':location(passages[0]);
    const heading=passages.every(p=>p.kind==='catalog')?'文献库 · '+label:
      ['《'+(paper.topic||paper.translation||paper.title)+'》',files.length?'':reference,label].filter(Boolean).join(' · ');
    const path=files.map(pair=>pair.join(' · ')).join('\n');
    const citation=path?heading+'\n'+path:heading;
    const includePath=!!path && citation.length>240;
    const text=passages.map(p=>p.text).join('\n\n');
    const labels=passages.map((p,i)=>passages.length>1?'['+(i+1)+'] '+location(p)+'\n':'');
    const quotes=passages.map((p,i)=>labels[i]+'> '+p.text.replaceAll('\n','\n> '));
    const prompt=citation+'\n\n'+quotes.join('\n\n')+'\n\n'+question;
    const range=passages.length===1 && passages[0].range instanceof Range?passages[0].range:null;
    return {heading,files,includePath,citation,text,prompt,labels,range};
  }

  function hide() {
    if(panel.hidden) return;
    resetCheck();
    panel.hidden=true;
    grip.draggable=false;
    grip.title=source.title='';
    toggle.setAttribute('aria-expanded','false');
    for(const {link} of destinations) link.removeAttribute('href');
    source.textContent=pathLine.textContent=preview.textContent=manual.value='';
    excerpt=null;
  }
  const draft=window.createDraft({$,icon,store,toast,close,panel,show,hide});
  $('#clip-add').onclick=()=>{
    const parts=selection();
    if(parts?.length) draft.add(passage(parts));
  };
  function show(passages,question='') {
    resetCheck();
    excerpt=prepare(passages,question);
    source.title=excerpt.heading;
    const id=passages.length===1 && passages[0].noteId;
    source.textContent=id?excerpt.heading.replace('note:'+id,'注释编号 '+id.slice(0,8)+(id.length>8?'…':'')):excerpt.heading;
    showFiles(excerpt.files);
    const collecting=panel.parentNode===tray;
    grip.draggable=collecting;
    grip.title=collecting?'拖到聊天输入框，合并选文和出处':'';
    preview.draggable=!collecting;
    preview.title=collecting?'选中文字可单独添加到聊天，拖动应用按钮可合并提问':'拖到聊天输入框，同时复制选文和出处';
    if(collecting) draft.paint(excerpt.labels);
    else preview.textContent=passages.map((p,i)=>excerpt.labels[i]+p.text).join('\n\n');
    if(question) {
      const extra=document.createElement('div');
      extra.className='clip-question';
      extra.textContent='\n\n'+question;
      preview.append(extra);
    }
    $('#chat-copy span').textContent=question?'复制提问和出处':'复制选文和出处';
    const encoded=encodeURIComponent(excerpt.prompt.toWellFormed());
    for(const {link,url,target} of destinations) if(!target) link.href=url+encoded;
    manual.hidden=true;
    const extra=excerpt.includePath ? pathLine.textContent.length+1 : 0;
    current.hidden=typeof document.oai?.annotation?.request!=='function' || preview.textContent.length+extra>20000;
    status.textContent='点击应用预填草稿。拖动'+(collecting?'应用按钮':'引文或应用按钮')+'会同时复制，若输入框不接收，可按 '+paste+' 粘贴。';
    toggle.setAttribute('aria-expanded',panel.parentNode!==tray);
    panel.hidden=false;
    panel.scrollTop=preview.scrollTop=0;
    position();
  }
  function togglePassage() {
    if(!panel.hidden) {hide();position();return;}
    const parts=selection();
    if(parts?.length) show([passage(parts)]);
  }
  current.onclick=()=>{
    if(!excerpt) return;
    // Use the original range for plain text. The visible preview is a single clean
    // text range for formulas and noncontiguous passages (no duplicate KaTeX nodes).
    // Keep long paths intact when they don't fit in the native comment.
    const {includePath}=excerpt;
    const range=(!includePath && excerpt.range) || new Range();
    if(range!==excerpt.range) range.selectNodeContents(preview);
    if(includePath) range.setStartBefore(pathLine);
    let accepted=false;
    try {
      const initialComment=(includePath?excerpt.heading:excerpt.citation).slice(0,240).replace(/[\uD800-\uDBFF]$/,'');
      accepted=document.oai?.annotation?.request(range,{initialComment,omitScreenshot:true})?.accepted;
    } catch {}
    status.textContent=accepted?'请在批注中确认添加。未打开时可复制选文。':'当前无法打开批注，请复制选文或使用新聊天。';
    position();
  };
  for(const destination of destinations) {
    const {link,name,target}=destination;
    link.draggable=true;
    link.title+='。也可拖入聊天输入框，同时复制内容和出处';
    link.onclick=()=>{
      if(target) return prefill(destination);
      resetCheck();
      status.textContent='若 '+name+' 未打开或草稿为空，请用上方的复制按钮，再到输入框粘贴。';
      position();
    };
  }
  // A link drag otherwise hands macOS the app URL. Supply only text formats,
  // and copy while the source window still has focus for apps that refuse drops.
  function drag(e) {
    if(!excerpt || !e.dataTransfer || e.target!==grip && !e.target.closest('.chat-quote[draggable=true],.chat-actions [draggable=true]')) return;
    const data=e.dataTransfer;
    data.clearData();
    data.setData('text/plain',excerpt.prompt);
    const safe=document.createElement('div');
    safe.textContent=excerpt.prompt;
    data.setData('text/html','<div>'+safe.innerHTML.replaceAll('\n','<br>')+'</div>');
    data.effectAllowed='copyMove';
    copy(false,true);
  }
  panel.addEventListener('dragstart',drag);
  grip.addEventListener('dragstart',drag);
  async function copy(plain,drag=false) {
    const item=excerpt;
    if(!item) return;
    const value=plain?item.text:item.prompt;
    try {
      window.cancelPathCopy?.();
      await navigator.clipboard.writeText(value);
      if(excerpt!==item) return;
      status.textContent=drag?'已同步复制。若拖入后没有文字，请在聊天框按 '+paste+'。':
        (plain?'已复制纯选文，不含出处。':'已复制内容和出处。')+'在聊天输入框按 '+paste+' 粘贴。';
      manual.hidden=true;
    } catch {
      if(excerpt!==item) return;
      if(drag) {
        status.textContent='浏览器未允许自动复制。若拖入无效，请点击复制按钮。';
        return;
      }
      manual.hidden=false;
      manual.value=value;
      manual.focus({preventScroll:true});
      manual.select();
      status.textContent='请按 '+(mac?'⌘C':'Ctrl+C')+' 复制，再到聊天输入框粘贴。';
    }
    if(!drag) position();
  }
  $('#chat-copy').onclick=()=>copy(false);
  $('#chat-copy-text').onclick=()=>copy(true);
  return {hide,show,togglePassage,describe,draft,plainText:parts=>passage(parts).text,get open(){return !panel.hidden;}};
};
