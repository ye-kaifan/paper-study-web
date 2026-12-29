(() => {
'use strict';
const $ = (selector, root = document) => root.querySelector(selector);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const {paper,katex,examples={}}=window;
const {references=[],extras={}}=paper;
const bilingual=paper.bilingual!==false;
const pdf='source.pdf';
const doi=paper.doi?'https://doi.org/'+paper.doi:'';
const source=paper.sourceUrl || (paper.arxiv?'https://arxiv.org/abs/'+paper.arxiv:'');
const sourceName=paper.sourceLabel || (paper.arxiv?'arXiv:'+paper.arxiv:'PDF · '+paper.version);
const xrefs=new Set([...paper.body.matchAll(/^(=|\*|~)([\w.-]+) /gm)].map(([,k,n])=>({'=':'eq-','*':'fig-','~':'table-'})[k]+n));
function crossLink(text,kind,n) {
  const id=kind+'-'+n;
  return n!=='0' && xrefs.has(id)?'<a class="xref" href="#'+id+'">'+text+'</a>':text;
}

const paths = {
  folder:'M3 6a2 2 0 0 1 2-2h5l2.5 3H19a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z',
  books:'M3 4h4v16H3zM7 4h4v16H7zM3 8h8m-8 8h8m2-11 4-1 4 15-4 1z',
  moon:'M20.8 13.3A9 9 0 1 1 10.7 3.2a7.3 7.3 0 0 0 10.1 10.1Z',
  sun:'M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 1 1 9 0ZM12 2v2m0 16v2M2 12h2m16 0h2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42m0-14.14-1.42 1.42m-11.3 11.3-1.42 1.42',
  sidebar:'M4 3.75h16a1 1 0 0 1 1 1v14.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V4.75a1 1 0 0 1 1-1ZM9 4v16',
  right:'m9.5 6 6 6-6 6', up:'m5 12 7-7 7 7m-7-7v15', down:'m6 9 6 6 6-6',
  columns:'M3 4h18v16H3zM12 4v16M6 9h3m-3 4h3m6-4h3m-3 4h3',
  search:'M18 10.5A7.5 7.5 0 1 1 3 10.5a7.5 7.5 0 0 1 15 0Zm-2 5.5 5 5',
  file:'M14 2.5H6A1.5 1.5 0 0 0 4.5 4v16A1.5 1.5 0 0 0 6 21.5h12a1.5 1.5 0 0 0 1.5-1.5V8L14 2.5ZM13.5 3v5.5H19M8.5 13h7m-7 4h5',
  link:'M6 18 18 6M7 6h11v11', list:'M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11',
  math:'M18 7V4H5l7.5 8L5 20h13v-3',
  image:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM3 17l5-5 4 4 4-5 5 5M10 8.5A1.5 1.5 0 1 1 7 8.5a1.5 1.5 0 1 1 3 0Z',
  bookmark:'M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17l-6-4-6 4Z',
  notebook:'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7M7 8h2m-2 4h1m2.5 4 1-4.5 8-8a1.8 1.8 0 0 1 2.5 2.6l-8 8zM17.5 5.5l2.5 2.6',
  check:'m4 12 5 5L20 6',
  plus:'M12 5v14M5 12h14',
  back:'m9 5-6 6 6 6M3 11h12a6 6 0 0 1 6 6v2',
  edit:'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1zM14 6l4 4',
  chat:'M6 18H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-7l-6 4zM9 10.5h6M12 7.5v6',
  copy:'M8 10a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2zM4 16a2 2 0 0 1-1-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2',
  trash:'M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7',
  download:'M4 15v5h16v-5M12 3v12m-5-5 5 5 5-5',
  upload:'M4 15v5h16v-5M12 15V3m-5 5 5-5 5 5',
  history:'M3 5v5h5M3 10a9 9 0 1 1 1 7m8-10v5l3 2',
  close:'M5 5l14 14M19 5 5 19', bulb:'M9.5 17.5c0-4-4-4.5-4-9a6.5 6.5 0 1 1 13 0c0 4.5-4 5-4 9Zm0 3.5h5M12 17v-6m-2-1.5 2 2 2-2',
  zoom:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 11v5m0-9v.5',
};
function icon(id) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75"><path d="'+paths[id]+'"/></svg>';
}
all('[data-ico]').forEach(el => el.innerHTML = icon(el.dataset.ico));
if (window.readerPaths?.shortcut) {
  const s = window.readerPaths.shortcut;
  $('#search').title = '搜索全文  ' + s('K', true);
  $('#writing-done').title = '保存并预览  ' + s('Enter', true);
}
function esc(s) {
  return String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
}
const ext = (url,label) => '<a target="_blank" rel="noopener" href="'+esc(url)+'">'+esc(label)+icon('link')+'</a>';
const mathCache = new Map();
function math(tex, displayMode = false) {
  const key = Number(displayMode) + ':' + tex;
  if (!mathCache.has(key)) {
    try {
      const result = katex.renderToString(tex,{displayMode, throwOnError:true, strict:'error', trust:false});
      mathCache.set(key, displayMode ? '<div class="formula">'+result+'</div>' : result);
    } catch (error) {
      document.documentElement.dataset.renderError = tex + '\n' + error.message;
      throw error;
    }
  }
  return mathCache.get(key);
}
function inline(s, links=true) {
  return s.split('$').map((part,idx) => {
    if (idx%2) return math(part);
    if (!links) return esc(part);
    return esc(part)
      .replace(/\[(\d+(?:\s*[,–-]\s*\d+)*)\]/g,(text,ids)=>
        ids.match(/\d+/g).every(n=>+n>0 && +n<=references.length)?'<button class="citation" data-cite="'+ids+'">'+text+'</button>':text)
      .replace(/(Eq\.|式|FIG\.|Fig\.|图|Table|TABLE|表)\s*[(（]?([A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)[)）]?/g,
        (text,k,n)=>crossLink(text,/^(式|Eq)/.test(k)?'eq':/^(表|T)/.test(k)?'table':'fig',n))
      .replace(/@([a-z]+)/g,(s,key)=>Object.hasOwn(extras,key)?ext(...extras[key]):s);
  }).join('');
}
const num = n => String(n).padStart(2, '0');
const pdfLink = p => '<a class="page" aria-label="打开原文第 '+p+' 页" target="_blank" rel="noopener" href="'+pdf+'#page='+parseInt(p,10)+'">P. '+p+icon('link')+'</a>';
function pair(en,zh,tag='p') {
  const translation=bilingual?'<'+tag+' class="zh">'+inline(zh)+'</'+tag+'>':'';
  return '<div class="pair"><'+tag+' class="en" lang="en">'+inline(en)+'</'+tag+'>'+translation+'</div>';
}
function paragraph(unit,en,lines) {
  const zh=bilingual?lines.shift():null;
  if(bilingual && !zh) throw Error('Missing translation ' + en);
  unit.text.push({en,zh});
  return pair(en,zh);
}
function citation(n) {
  const ref=references[n-1];
  const text=esc(ref.text).replace(/arXiv:\s*((?:[a-z-]+\/\d+|\d{4}\.\d+)(?:v\d+)?)/gi,
    '<a target="_blank" rel="noopener" href="https://arxiv.org/abs/$1">arXiv:$1</a>');
  return '<div class="ref" lang="en"><b>['+n+']</b><div>'+text+
    (ref.zh ? '<p lang="zh-CN">'+inline(ref.zh,false)+'</p>' : '')+'</div></div>';
}
const sections=[], units=[], equations=[], figures=[];
let section, unit;
for (const block of paper.body.trim().split(/\n\s*\n/)) {
  if (block.startsWith('# ')) {
    const [id,short,en=short,zh=short] = block.slice(2).split(' | ');
    section = {id:'sec-'+id,short,en,zh,number:num(sections.length+1),units:[]};
    sections.push(section);
    continue;
  }
  const [marker,...lines] = block.split('\n');
  if (!/^:\d/.test(marker)) throw Error('Missing page: ' + marker);
  const [pages,key]=marker.slice(1).split(' ');
  unit = {id:'part-'+key,page:pages,html:'',section,text:[],note:[]};
  units.push(unit);
  section.units.push(unit);
  while (lines.length) {
    const line=lines.shift();
    if (line.startsWith('? ')) {
      unit.question=line.slice(2);
      unit.note=lines.splice(0);
    } else if (line[0]==='=') {
      const [,n,tex]=line.match(/^=([\w.-]+) (.+)$/);
      const page=unit.page.split('–').at(-1);
      if (n!=='0') equations.push({n,tex,unit,page,label:paper.equationNames?.[n]||'式 '+n});
      unit.html+='<div class="display"'+(n!=='0' ? ' id="eq-'+n+'"' : '')+'>'+math(tex,true)+
        (n!=='0' ? '<a class="tag" href="'+pdf+'#page='+page+'" target="_blank" rel="noopener" title="对照 PDF 第 '+page+' 页">('+n+')</a>' : '')+'</div>';
    } else if (line[0]==='*' || line[0]==='~') {
      const [,kind,n,alt]=line.match(/^([*~])([\w.-]+) (.+)$/);
      const id=(kind==='*'?'fig-':'table-')+n, label=(kind==='*'?'图 ':'表 ')+n;
      const src='images/'+id+'.png';
      const caption=paragraph(unit,lines.shift(),lines);
      figures.push({id,label,src,alt,unit});
      unit.html+='<figure id="'+id+'"><button data-fig="'+id+'" title="查看大图" aria-label="放大'+label+'"><img src="'+src+'" alt="'+esc(alt)+'"><span>'+icon('zoom')+'</span></button><figcaption>'+caption+'</figcaption></figure>';
    } else if (line==='@references') {
      unit.html='<details class="bibliography"><summary>查看全部 '+references.length+' 条文献与注释'+icon('down')+'</summary>'+references.map((_,i)=>'<div id="ref-'+(i+1)+'">'+citation(i+1)+'</div>').join('')+'</details>';
    } else {
      unit.html+=paragraph(unit,line,lines);
    }
  }
}
function unitMarkup(u) {
  const note = u.question ? '<details class="note"><summary>'+icon('bulb')+'<strong>讲解</strong><span>'+inline(u.question,false)+'</span>'+icon('down')+'</summary><div class="explanation">'+u.note.map(s=>
    s.startsWith('$$ ') ? math(s.slice(3),true) : s[0]==='@' ? '<div class="example" data-demo="'+s.slice(1)+'"></div>' : s.startsWith('> ') ? '<h4 class="qa-q">'+inline(s.slice(2))+'</h4>' : s.startsWith('! ') ? '<h4 class="deriv-h">'+inline(s.slice(2))+'</h4>' : '<p>'+inline(s)+'</p>'
  ).join('')+'</div></details>' : '';
  return '<div class="unit" id="'+u.id+'">'+u.html+note+'</div>';
}
$('#topic').textContent=paper.topic;
document.title=paper.topic+' · 文献精读';
$('#field').textContent=paper.field||'论文';
if(paper.scope) {$('#scope').textContent=paper.scope;$('#scope').hidden=false;}
$('#open-pdf').href=pdf;
$('#journal').href=doi||pdf;
$('#journal').innerHTML=esc(paper.journal||'原文 PDF')+icon('link');
$('#arxiv').href=source||pdf;
$('#arxiv').innerHTML=esc(sourceName)+icon('link');
if(!paper.journal && !doi) $('#journal').hidden=$('.publication span').hidden=true;
$('h1').textContent=paper.title;
if(bilingual) $('.subtitle').textContent=paper.translation;
else {
  document.body.dataset.mode='en';
  $('.modes').hidden=true;
  $('.subtitle').remove();
  $('#article').setAttribute('aria-label','论文原文');
}
$('#authors').innerHTML=paper.authors.map(esc).join('<i>·</i>')+icon('info');
$('#contents').innerHTML=sections.map(s=>'<a href="#'+s.id+'"><span>'+s.number+'</span>'+esc(s.short)+'</a>').join('');
$('#article').innerHTML=sections.map(s=>'<section id="'+s.id+'"><div class="section-title">'+pair(s.en,s.zh,'h2')+pdfLink(s.units[0].page)+'</div>'+s.units.map(unitMarkup).join('')+'</section>').join('');
if(window.installPaperPrint(paper)) return;
for (const demo of all('[data-demo]')) examples[demo.dataset.demo](demo,math);
const links=[ext(source||pdf,sourceName),doi&&ext(doi,'DOI '+paper.doi)].filter(Boolean).join(' · ');
const notes=all('#article .note');
const additions=[bilingual && '译文',notes.length && '讲解'].filter(Boolean).join('和');
$('footer').innerHTML='<p>底本为 '+links+'。页码对应本地 PDF。'+(additions?additions+'由本页补充。':'')+esc(paper.license||'')+'</p><p lang="en">'+
  [paper.authors.map(esc).join(', '),esc(paper.journalTitle||paper.title),esc(paper.journal||'')].filter(Boolean).join(' · ')+'</p>';
$('[data-index="equations"] span').textContent=equations.length;
$('[data-index="figures"] span').textContent=figures.length;
$('[data-index="equations"]').hidden=!equations.length;
$('[data-index="figures"]').hidden=!figures.length;


// Reading position and preferences stay in this browser only. All features work without storage.
const media=window.matchMedia('(max-width: 980px)');
const root=document.documentElement;
const body=document.body;
const panel=$('#panel');
const drawer=$('#rail');
const topbar=$('.top');
const themeButton=$('#theme');
function updateThemeButton() {
  const dark=root.dataset.theme==='dark';
  themeButton.innerHTML=icon(dark?'sun':'moon');
  themeButton.title=dark?'切换到浅色模式':'切换到深色模式';
  themeButton.setAttribute('aria-label',themeButton.title);
}
themeButton.onclick=()=>{
  root.dataset.theme=root.dataset.theme==='dark'?'light':'dark';
  updateThemeButton();
  try { localStorage.setItem('paper-reader.theme',root.dataset.theme); } catch {}
};
updateThemeButton();
const storageKey='paper-reader.'+paper.id+':'+paper.version+'.';
function read(k, fallback) {
  try {return JSON.parse(localStorage.getItem(storageKey+k)) ?? fallback;} catch {return fallback;}
}
function write(k,v) {
  try {localStorage.setItem(storageKey+k,JSON.stringify(v)); return true;} catch {return false;}
}
const unitNodes=all('.unit');
const sectionNodes=all('section');
const navLinks=all('#contents a');
const bibliography=$('.bibliography');
// A single ordered index drives bookmarks, direct links, search and reading position.
// Keep the original part-N key for the first paragraph in either edition.
const places=new Map(), aliases=new Map();
for (const [i,container] of unitNodes.entries()) {
  const u=units[i], number=container.id.slice(5);
  let pairIndex=0,untagged=0;
  function add(node,id,label,title,fields=[],page=u.page) {
    node.classList.add('place');
    if (id!==u.id) node.id=id;
    const place={id,node,label,title,fields,page,section:u.section.short,unit:u};
    places.set(id,place);
    if (!aliases.has(u.id)) aliases.set(u.id,id);
    return place;
  }
  for (const node of container.children) {
    if (node.matches('.pair,figure')) {
      const {en,zh}=u.text[pairIndex++];
      const fields=[{text:en,language:'en'}];
      if(bilingual) fields.push({text:zh,language:'zh'});
      if(node.matches('figure')) {
        const fig=figures.find(f=>f.id===node.id);
        add(node,node.id,fig.label,fig.alt,fields);
      } else {
        add(node,pairIndex===1?u.id:u.id+'-p'+pairIndex,'正文',zh||en,fields);
      }
    } else if (node.matches('.display')) {
      const eq=equations.find(e=>'eq-'+e.n===node.id);
      if (eq) add(node,node.id,'式 '+eq.n,eq.label,[{text:'$$ '+eq.tex}],eq.page);
      else add(node,u.id+'-eq'+(++untagged),'公式','未编号的公式',[{text:'$$ '+$('annotation',node).textContent}]);
    } else if (node.matches('.note')) {
      const fields=u.note.map((text,j)=>{
        const line=$('.explanation',node).children[j];
        line.id='note-'+number+'-line-'+(j+1);
        return {text:text.replace(/@([a-z]+)/g,(_,k)=>extras[k]?.[1]||''),line};
      });
      add(node,'note-'+number,'讲解',u.question,fields);
    } else if (node.matches('.bibliography')) {
      add(node,u.id,'文献表','参考文献与注释');
      references.forEach((t,j)=>{
        const id='ref-'+(j+1);
        add(document.getElementById(id),id,'文献 ['+(j+1)+']',t.text,t.zh?[{text:t.zh}]:[],t.page||u.page);
      });
    }
  }
}
const resolvePlace=id=>places.get(aliases.get(id)||id);
const ordered=[...places.values()];
const onReload=window.createReaderReload(storageKey);
const sidebar=window.createReaderSidebar({$,preserve,dismissMenu,hasGuide:notes.length>0,onReload});
const guide=window.createReadingGuide({$,icon,notes,resolvePlace,sidebar,fitDisplays,savePosition});
const mainPlaces=ordered.filter(p=>!p.node.matches('.note'));
for(const a of all('#article p a,#guide-list p a')) a.draggable=false;
function visiblePlace(y) {
  // Chromium can report nonzero rectangles for rows in closed details.
  // At a section heading, use the upcoming paragraph instead of the one above the toolbar.
  const top=topbar.offsetHeight;
  let previous;
  for(const p of mainPlaces) {
    if(p.node.parentElement===bibliography && !bibliography.open) continue;
    const box=p.node.getBoundingClientRect();
    if(box.top>y) {
      if(!previous) return box.top<y+160?p:null;
      return previous.node.getBoundingClientRect().bottom>top+12?previous:p;
    }
    previous=p;
  }
  return previous;
}
function readingPosition() {
  const line=topbar.offsetHeight+70;
  const p=visiblePlace(line);
  if(!p) return {y:scrollY};
  const box=p.node.getBoundingClientRect();
  return {id:p.id,fraction:Math.max(0,Math.min(1,(line-box.top)/box.height)),
    gap:Math.min(0,line-box.top)+Math.max(0,line-box.bottom),open:p.node.open===true};
}
function restorePosition(pos) {
  const p=resolvePlace(pos.id);
  if(!p) return scrollTo(0,pos.y||0);
  if(p.node.matches('.note')) return guide.reveal(p.node,true);
  const fold=p.node.closest('details');
  if(fold && (fold!==p.node || pos.open)) fold.open=true;
  fitDisplays();
  const box=p.node.getBoundingClientRect();
  scrollBy(0,box.top+box.height*(pos.fraction||0)+(pos.gap||0)-topbar.offsetHeight-70);
}
let index=-1, pendingFrame=false, messageTimer, scrollTimer;
function toast(msg,action,fn) {
  const el=$('#toast');
  (panel.open?panel:body).append(el);
  el.textContent=msg;
  if (action) {
    const button=document.createElement('button');
    button.textContent=action;
    button.onclick=()=>{el.classList.remove('show');fn();};
    el.append(button);
  }
  el.classList.add('show');
  clearTimeout(messageTimer);
  messageTimer=setTimeout(()=>el.classList.remove('show'),action?7000:2600);
}
function setMenu(show) {
  body.classList.toggle('drawer',media.matches && show);
  body.classList.toggle('compact',!media.matches && !show);
  $('#menu').setAttribute('aria-expanded',show);
  $('#shade').hidden=!show || !media.matches;
  drawer.inert=!show;
  $('main').inert=media.matches && show;
}
function dismissMenu() {
  if (media.matches) setMenu(false);
}
function current(els,offset) {
  return els.findLastIndex(el=>el.getBoundingClientRect().top<=offset);
}
function preserve(fn) {
  const pos=readingPosition();
  fn();
  if (pos.id) restorePosition({...pos,open:false});
  updateProgress();
}
function updateProgress() {
  const total=Math.max(1,root.scrollHeight-innerHeight);
  const progress=Math.max(0,Math.min(100,Math.round(100*scrollY/total)));
  $('.progress output').value=progress+'%';
  $('progress').value=progress;
  $('.to-top').hidden=scrollY<550;
  const active=scrollY>=total-2 ? sections.length-1 : Math.max(0,current(sectionNodes,topbar.offsetHeight+132));
  if (index!==active) {
    if (index>=0) navLinks[index].removeAttribute('aria-current');
    navLinks[active].setAttribute('aria-current','location');
    index=active;
  }
}
let origin=null, activeSearch=null;
function endTrail() {
  origin=activeSearch=null;
  $('#trail').hidden=true;
  $('#hits').hidden=true;
  clearHighlight();
}
function jump(id,{record=true,hit=null,position=null,replace=false,language=hit?.language}={}) {
  const target=resolvePlace(id)?.node||document.getElementById(id);
  if (!target) return;
  if (panel.open) panel.close();
  sidebar.expand(false);
  settings(false);
  if(record) {
    if (!replace || !origin) origin={position:readingPosition(),guide:guide.snapshot(),url:location.href,mode:body.dataset.mode,opened:new Set()};
    $('#trail').hidden=false;
    $('#hits').hidden=!hit;
    if (!hit) activeSearch=null;
    if (location.hash!=='#'+id) history[replace?'replaceState':'pushState'](null,'','#'+id);
  } else endTrail();
  clearHighlight();
  if (language && !['parallel',language].includes(body.dataset.mode)) changeMode('parallel');
  const fold=target.closest('details');
  if (fold && !fold.open && (!position || position.open || fold!==target)) {
    origin?.opened.add(fold);
    fold.open=true;
  }
  if(fold?.matches('.note')) guide.reveal(target,true);
  else if(position) restorePosition(position);
  else {
    if(fold) fitDisplays();
    target.scrollIntoView({block:'start'});
  }
  if (!['top','article'].includes(id)) {
    target.classList.remove('located');
    void target.offsetWidth;
    target.classList.add('located');
  }
  if (hit) highlight(target,hit);
  updateProgress();
}
$('#return').onclick=()=>{
  if(!origin) return;
  if(body.dataset.mode!==origin.mode) changeMode(origin.mode);
  for(const fold of origin.opened) fold.open=false;
  guide.restore(origin.guide);
  history.replaceState(null,'',origin.url);
  restorePosition(origin.position);
  endTrail();
  updateProgress();
};
$('#end-trail').onclick=endTrail;
const last=read('position',null);
const resume=resolvePlace(last?.id)||resolvePlace(read('last',''));
if (resume && (resume!==ordered[0] || last?.fraction>.2)) {
  $('#resume').hidden=false;
  $('#resume').href='#'+resume.id;
  $('#resume span').textContent='继续阅读 · '+resume.section;
  $('#resume').title=resume.section+' · '+resume.label+' · P. '+resume.page;
}
document.addEventListener('click',e=>{
  const a=e.target.closest('a[href^="#"]');
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.defaultPrevented) return;
  e.preventDefault();
  if(a.dataset.hit!==undefined) visitHit(+a.dataset.hit);
  else jump(a.hash.slice(1),{position:a.id==='resume' && last?.id===resume.id ? last : null});
});
function savePosition(event) {
  const pos=readingPosition();
  pos.visibleNotes=guide.visible();
  // Switching back should also restore the title area. Keep the last
  // actual paragraph separately for the explicit Continue Reading link.
  if(event?.type==='pagehide') write('switchPosition',pos);
  if (pos.id) {
    write('position',pos);
    write('last',places.get(pos.id).unit.id);
  }
}
addEventListener('pagehide',savePosition);
addEventListener('scroll',()=>{
  if (!pendingFrame) {
    pendingFrame=true;
    requestAnimationFrame(()=>{updateProgress();pendingFrame=false;});
  }
  clearTimeout(scrollTimer);
  scrollTimer=setTimeout(savePosition,180);
},{passive:true});
$('#rail-close').onclick=()=>preserve(()=>setMenu(false));
$('#menu').onclick=()=>preserve(()=>setMenu($('#menu').getAttribute('aria-expanded')!=='true'));
$('#shade').onclick=dismissMenu;
$('.to-top').onclick=()=>jump('top');
media.addEventListener('change',()=>setMenu(!media.matches));
setMenu(!media.matches);
window.installReaderLayout({read,write,preserve,media,sidebar});
addEventListener('resize',updateProgress);

// Let short displays shrink slightly on narrow screens. Keep long derivations legible and scrollable.
function fitDisplays() {
  const boxes=all('.formula').filter(el=>el.clientWidth>0);
  const sizes=boxes.map(el=>{
    const display=el.firstElementChild;
    const natural=display.getBoundingClientRect().width / Number(display.dataset.ratio||1);
    const ratio=el.clientWidth/natural;
    return ratio<1 && ratio>=.84 ? ratio-.004 : 1;
  });
  boxes.forEach((el,i)=>{
    const display=el.firstElementChild;
    display.dataset.ratio=sizes[i];
    display.style.fontSize=(100*sizes[i])+'%';
  });
  for(const el of boxes) {
    const wide=el.scrollWidth>el.clientWidth+2;
    el.classList.toggle('wide',wide);
    if(wide) {
      el.tabIndex=0;
      el.setAttribute('aria-label','公式可左右滑动');
    } else {
      el.removeAttribute('tabindex');
      el.removeAttribute('aria-label');
    }
  }
}
let fitPending=false;
function scheduleFit(){
  if(fitPending) return;
  fitPending=true;
  requestAnimationFrame(()=>{fitPending=false;fitDisplays();updateProgress();});
}
new ResizeObserver(scheduleFit).observe($('#article'));
function changeMode(mode) {
  if(!bilingual) return;
  body.dataset.mode=mode;
  for (const b of all('.modes button')) b.setAttribute('aria-pressed',b.dataset.mode===mode);
  dismissMenu();
}
const language=read('mode','parallel');
if(['en','zh'].includes(language)) changeMode(language);
all('.modes button').forEach(b=>b.onclick=()=>preserve(()=>{
  changeMode(b.dataset.mode);
  write('mode',b.dataset.mode);
  if(origin) origin.mode=b.dataset.mode;
}));
function setSize(n) {
  const size=Math.min(23,Math.max(15,n));
  root.style.setProperty('--reading',size+'px');
  $('#size').value=size+' px';
  $('#smaller').disabled=size<=15;
  $('#larger').disabled=size>=23;
  write('size',size);
}
setSize(read('size',18));
$('#reset-size').onclick=()=>preserve(()=>setSize(18));
$('#smaller').onclick=()=>preserve(()=>setSize(parseInt($('#size').value)-1));
$('#larger').onclick=()=>preserve(()=>setSize(parseInt($('#size').value)+1));
function settings(show) {
  dismissMenu();
  $('#settings').hidden=!show;
  $('#typeset').setAttribute('aria-expanded',show);
}
$('#typeset').onclick=()=>settings($('#settings').hidden);
document.addEventListener('click',e=>{
  if (!$('#settings').hidden && !e.target.closest('#settings,#typeset')) settings(false);
});
if(bibliography) bibliography.ontoggle=updateProgress;

const panelBody=$('.panel-body');
function showPanel(title, content, kind='') {
  dismissMenu();
  settings(false);
  $('#toast').classList.remove('show');
  $('#panel-title').textContent=title;
  panel.className=kind;
  $('#query').hidden=kind!=='search';
  $('#book-tools').hidden=$('#save-here').hidden=kind!=='bookmarks';
  $('#book-footer').hidden=!['bookmarks','annotations'].includes(kind);
  $('#export-md').hidden=true;
  panelBody.innerHTML=content;
  panel.showModal();
  panelBody.scrollTop=0;
}
$('.close').onclick=()=>panel.close();
panel.addEventListener('close',()=>{
  if (panel.contains($('#toast'))) {
    $('#toast').classList.remove('show');
    body.append($('#toast'));
  }
});
panel.addEventListener('click',e=>{
  const b=panel.getBoundingClientRect();
  if (e.target===panel && (e.clientX<b.left || e.clientX>b.right || e.clientY<b.top || e.clientY>b.bottom)) panel.close();
});
$('#authors').onclick=()=>showPanel('作者与单位',
  '<p lang="en">'+paper.authors.map((a,i)=>esc(a)+'<sup>'+esc(paper.affiliations?.[i]??'')+'</sup>').join(' · ')+'</p>'+
  (paper.institutions||[]).map((a,i)=>'<p lang="en"><sup>'+(i+1)+'</sup> '+esc(a)+'</p>').join('')+
  (paper.authorNote?'<p>'+esc(paper.authorNote)+'</p>':'')+
  (paper.contact?'<p>通讯作者　'+esc(paper.contact)+'</p>':'')+'<p>'+links+'</p>');
for (const a of all('[data-cite]')) a.onclick=()=>{
  const numbers=a.dataset.cite.split(',').flatMap(k=>{
    const [x,y=x]=k.split(/[–-]/).map(Number);
    return Array.from({length:y-x+1},(_,i)=>x+i);
  });
  showPanel('参考文献 '+a.textContent,numbers.map(citation).join(''));
};
for (const btn of all('[data-fig]')) btn.onclick=()=>{
  const fig=figures.find(f=>f.id===btn.dataset.fig);
  showPanel(fig.label+'　'+fig.alt,'<button class="enlarge" title="切换原始大小"><img alt="'+esc(fig.alt)+'" src="'+fig.src+'"></button>','lightbox');
  $('.enlarge').onclick=e=>e.currentTarget.classList.toggle('actual');
};
const row = (u,title,bodyText,hit)=>'<a class="item" href="#'+u.id+'"'+(hit==null?'':' data-hit="'+hit+'" data-language="'+(u.language||'')+'"')+'><small>'+esc(title)+'　·　P. '+u.page+'</small><div>'+bodyText+'</div></a>';
$('[data-index="equations"]').onclick=()=>showPanel('公式索引',equations.map(({n,unit:u,page,label})=>row({id:'eq-'+n,page},u.section.short,'<b>('+n+')</b> '+esc(label))).join(''));
$('[data-index="figures"]').onclick=()=>showPanel('原文图表',figures.map(({id,label,alt,src,unit:u})=>row({id,page:u.page},u.section.short,'<img src="'+src+'" alt=""><b>'+esc(label)+'</b> '+esc(alt))).join(''),'figure-list');
function download(name,contents,type) {
  const link=document.createElement('a');
  link.href=URL.createObjectURL(new Blob([contents],{type}));
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),30000);
}
const libraryButtons=all('[data-index="bookmarks"],[data-index="annotations"]');
for(const button of libraryButtons) button.disabled=true;
// Restore the panes before the asynchronous project load creates the editor.
// A chapter hash may predate both the current paragraph and the full view.
const previousView=onReload('reader',()=>({
  tab:sidebar.active,full:sidebar.full,left:$('#menu').getAttribute('aria-expanded')==='true',
  position:readingPosition(),references:bibliography?.open,
  expanded:notes.filter(note=>note.open).map(note=>note.id),
  guide:guide.snapshot().note?.id,
  scroll:sidebar.active==='guide'?$('#guide-list').scrollTop:sidebar.active==='notes'?$('#nb-list').scrollTop:0
}));
if(previousView) {
  const {tab,full,left,references,expanded,guide:current,scroll}=previousView;
  if(bibliography) bibliography.open=!!references;
  const opened=new Set(expanded);
  for(const note of notes) note.open=opened.has(note.id);
  if(tab==='guide' && notes.length) guide.restore({view:tab,note:notes.find(n=>n.id===current),scroll});
  else if(tab==='writing' || tab==='notes') sidebar.show(tab);
  if(full) sidebar.expand(true);
  setMenu(left);
}
const readingStore=window.openReadingStore({storageKey,read,write,paper,toast});
window.createPaperSwitcher({$,icon,paper,dismissMenu,onReload,list:async change=>(await readingStore).project.listPapers(change)});
readingStore.then(store=>{
  const library={$,all,icon,esc,inline,paper,read,write,ordered,resolvePlace,preserve,dismissMenu,showPanel,panel,panelBody,toast,download,store};
  const annotations=window.createAnnotations({...library,jump,sidebar});
  if(previousView?.tab==='notes' && sidebar.active==='notes') $('#nb-list').scrollTop=previousView.scroll;
  window.createBookmarks({...library,annotations,
    here:()=>visiblePlace(topbar.offsetHeight+38)||ordered[0]});
  for(const button of libraryButtons) button.disabled=false;
});
function search(query='') {
  const input=$('#query input');
  showPanel('搜索全文','','search');
  input.value=query;
  input.focus();
  showResults();
}
// Keep complete TeX expressions when taking a short excerpt around the search term.
function excerpt(text,q) {
  if(text.startsWith('$$ ')) return math(text.slice(3),true);
  if(text.startsWith('> ') || text.startsWith('! ')) text=text.slice(2);
  const i=text.toLowerCase().indexOf(q);
  let a=Math.max(0,i-42), b=Math.min(text.length,i+q.length+68);
  const insideMath=pos=>text.slice(0,pos).split('$').length%2===0;
  if (insideMath(a)) a=text.lastIndexOf('$',a-1);
  if (insideMath(b)) b=text.indexOf('$',b)+1;
  const content=text.slice(a,b).split('$').map((part,n)=>{
    const j=part.toLowerCase().indexOf(q);
    if(n%2) return j<0 ? math(part) : '<mark>'+math(part)+'</mark>';
    if(j<0) return esc(part);
    return esc(part.slice(0,j))+'<mark>'+esc(part.slice(j,j+q.length))+'</mark>'+esc(part.slice(j+q.length));
  }).join('');
  return (a>0?'…':'')+content+(b<text.length?'…':'');
}
let results=[], selected=0;
function findMatches(q) {
  const lookup=q.match(/^(公式|式|equation|eq\.?|图|figure|fig\.?|表|table|参考文献|文献|ref\.?|\[)\s*[(（\[]?\s*([\w.-]+)\s*[)）\]]?$/);
  if(lookup) {
    const kind=/^(式|公式|eq)/.test(q)?'eq':/^(图|fig)/.test(q)?'fig':/^(表|table)/.test(q)?'table':'ref';
    const p=ordered.find(x=>x.id.toLowerCase()===kind+'-'+lookup[2]);
    if(p) return [{p,id:p.id,html:inline(p.title,false)}];
  }
  const matches=[];
  for(const p of ordered) {
    // One result per aligned paragraph, distinct results for lines in a long derivation.
    const fields=[...p.fields];
    if(p.label!=='正文') fields.unshift({text:p.title});
    if(body.dataset.mode==='zh' && p.label==='正文') fields.reverse();
    for(const {text,line,language} of fields) {
      if(!text.toLowerCase().includes(q)) continue;
      matches.push({p,id:line?.id||p.id,html:excerpt(text,q),language});
      if(p.label!=='讲解') break;
    }
  }
  return matches;
}
function selectResult(n) {
  if(!results.length) return;
  selected=(n+results.length)%results.length;
  $('[aria-current]',panelBody)?.removeAttribute('aria-current');
  const link=$('[data-hit="'+selected+'"]',panelBody);
  link.setAttribute('aria-current','true');
  link.scrollIntoView({block:'nearest'});
}
function showResults() {
  const q=$('#query input').value.trim().toLowerCase();
  results=q?findMatches(q):[];
  $('#query output').textContent=q?results.length+' 处':'';
  panelBody.scrollTop=0;
  panelBody.innerHTML=q?(results.map(({p,id,html,language},i)=>
    row({id,page:p.page,language},p.section+' · '+p.label,html,i)).join('')||'<p>没有找到匹配内容。</p>'):
    '<p>输入关键词搜索，或输入「式 4」「图 3」「[12]」直接定位。</p>';
  selectResult(0);
}
function clearHighlight() {
  CSS.highlights?.delete('found');
  $('.at-hit')?.classList.remove('at-hit');
}
function highlight(target,hit) {
  // Use ranges instead of rewriting the text or replacing any KaTeX DOM.
  const el=hit.language?$('.'+hit.language,target):target;
  const q=activeSearch.query.toLowerCase();
  const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
  const ranges=[];
  for(let node; (node=walker.nextNode());) {
    if(node.parentElement.closest('.katex,.save')) continue;
    const text=node.data.toLowerCase();
    let i=-1;
    while((i=text.indexOf(q,i<0?0:i+q.length))>=0) {
      const r=new Range();
      r.setStart(node,i);
      r.setEnd(node,Math.min(node.length,i+q.length));
      ranges.push(r);
    }
  }
  if(window.Highlight && CSS.highlights && ranges.length) CSS.highlights.set('found',new Highlight(...ranges));
  else el.classList.add('at-hit');
  const rect=(ranges[0]||el).getBoundingClientRect();
  if(!el.closest('#reader-guide') && rect.top>innerHeight-120) scrollBy(0,rect.top-innerHeight*.35);
}
function stepHit(n,replace=true) {
  const s=activeSearch;
  s.index=(n+s.list.length)%s.list.length;
  const hit=s.list[s.index];
  jump(hit.id,{hit,replace});
  $('#search-list span').textContent=s.query;
  $('#search-list output').textContent=(s.index+1)+' / '+s.list.length;
  $('#prev').disabled=$('#next').disabled=s.list.length<2;
}
function visitHit(i) {
  const query=$('#query input').value.trim();
  const continuing=activeSearch?.query===query;
  activeSearch={list:results,query};
  stepHit(i,continuing);
}
$('#prev').onclick=()=>stepHit(activeSearch.index-1);
$('#next').onclick=()=>stepHit(activeSearch.index+1);
$('#search-list').onclick=()=>{
  search(activeSearch.query);
  selectResult(activeSearch.index);
};
$('#search').onclick=()=>search();
$('#query input').oninput=showResults;
$('#query input').onkeydown=e=>{
  if(e.isComposing || !results.length) return;
  if(e.key==='Enter') { e.preventDefault();visitHit(selected); }
  if(e.key==='ArrowUp'||e.key==='ArrowDown') {
    e.preventDefault();
    selectResult(selected+(e.key==='ArrowUp'?-1:1));
  }
};
document.addEventListener('keydown',e=>{
  if (e.isComposing || e.defaultPrevented || e.target.closest('#note-panel,#writing-panel') || e.target.matches('textarea,#paper-list input') || document.querySelector(':popover-open') || !$('#ink-tool').hidden) return;
  if (panel.open) {
    if(e.key==='Escape' && e.target.type==='search') {e.preventDefault();panel.close();}
    return;
  }
  if (e.key==='Escape') {
    if(!$('#settings').hidden || body.classList.contains('drawer')) settings(false);
    else if(sidebar.full) sidebar.expand(false);
    else if(sidebar.active) sidebar.hide();
    else endTrail();
  }
  if (((e.metaKey||e.ctrlKey) && e.key.toLowerCase()==='k') || e.key==='/') {e.preventDefault();search();}
});
function initialAnchor() {
  const id=location.hash.slice(1);
  if(/^@resume-(dark|light)$/.test(id)) {
    history.replaceState(null,'',location.href.split('#')[0]);
    const position=read('switchPosition',last);
    const visible=notes.filter(note=>position?.visibleNotes?.includes(note.id));
    for(const note of visible) note.open=true;
    if(visible.length) guide.reveal(visible[0]);
    if(position) restorePosition(position);
    updateProgress();
    return;
  }
  if (id) jump(id,{record:false});
  else {endTrail();updateProgress();}
}
addEventListener('load',async()=>{
  await document.fonts.ready;
  fitDisplays();
  if(!previousView) return initialAnchor();
  restorePosition(previousView.position);
  if(previousView.tab==='guide' && sidebar.active==='guide') $('#guide-list').scrollTop=previousView.scroll;
  updateProgress();
});
addEventListener('hashchange',initialAnchor);
updateProgress();
root.dataset.ready='true';
})();
