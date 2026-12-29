// Run with Node, Playwright and Chrome. No project data or registered services are used.
'use strict';
const assert = require('node:assert/strict');
const {spawn} = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {pathToFileURL,fileURLToPath} = require('node:url');
const {chromium} = require('playwright');
const source = path.resolve(__dirname,'../examples/demo-paper');
const python = process.env.PYTHON || (process.platform==='win32'?'python':'python3');

// Manufacture seven distinct records from the public demo. Never read an
// existing library, connection token, note, or prefill application.
function fixtures(base) {
  const library=path.join(base,'Demo library 测试');
  fs.mkdirSync(library);
  fs.writeFileSync(path.join(library,'.paper-library'),'');
  const sets=[
    ['', 'softmax-temperature','温度缩放与注意力'],['','offset','Offset'],
    ['Sensors','sensor-a','First sensor'],['Sensors','sensor-b','Second sensor'],
    ['Filters','filter-a','Smoothing'],['Filters','filter-b','Averaging'],['Filters','filter-c','Median']
  ];
  return sets.map(([group,id,topic])=>{
    const dir=path.join(library,group,id+'v1');
    fs.mkdirSync(path.dirname(dir),{recursive:true});
    fs.cpSync(source,dir,{recursive:true,filter:f=>!['data','__pycache__'].includes(path.basename(f))});
    // Give the scroll and reload tests enough material below the target.
    const manuscript=path.join(dir,'body.txt');
    let body=fs.readFileSync(manuscript,'utf8').trim();
    if(id==='softmax-temperature') {
      const rows=Array.from({length:16},(_,i)=>[
        ':2 check-'+i, 'Evaluate the attention weight at temperature step '+i+'.','在温度步 '+i+' 下评估注意力权重。',
        '? 怎样核对第 '+i+' 步？','按式 (1) 归一化温度缩放后的指数得分，并核对灵敏度。'
      ].join('\n'));
      body=body.replace('# appendix',rows.join('\n\n')+'\n\n# appendix');
    }
    if(id==='filter-c') body=body.replace(/\n\? [^\n]+(?:\n[^\n]+)*/g,'');
    fs.writeFileSync(manuscript,body+'\n');
    for(const name of ['paper.json','content.js']) {
      const file=path.join(dir,name), prefix=name==='content.js'?'window.paper = ':'';
      const meta=JSON.parse(fs.readFileSync(file,'utf8').slice(prefix.length).trim().replace(/;$/,''));
      if(prefix) meta.body=body;
      fs.writeFileSync(file,prefix+JSON.stringify({...meta,id,topic,guide:id!=='filter-c'})+(prefix?';':''));
    }
    if(id!=='softmax-temperature') fs.renameSync(path.join(dir,'assets/print/温度缩放与注意力-中英对照.pdf'),
      path.join(dir,'assets/print',topic+'-中英对照.pdf'));
    return dir;
  });
}

const workers = [];
const errors = [];
const saved = p => status(p,'已保存到项目');
const status = (p,label) => p.waitForFunction(
  text => document.querySelector('#project-status')?.textContent===text,label);

async function launch(dir) {
  // Record the real handler's command without opening Finder during regression.
  const code = `
import json, sys, types
sys.path.insert(0,".")
import reader_server as reader
def record(command, **opts):
    (reader.ROOT / ".test-open").write_text(json.dumps(command))
reader.sys=types.SimpleNamespace(platform="darwin")
reader.Path.home = classmethod(lambda cls: reader.ROOT / ".no-helper")
reader.subprocess.run=record
reader.DEFAULT_PORT=0
reader.serve()
`;
  const worker = spawn(python,['-IB','-X','utf8','-c',code],{cwd:dir,stdio:['ignore','pipe','inherit']});
  workers.push(worker);
  await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Reader startup timeout')),15000);
    worker.once('error',reject);
    worker.once('exit',()=>{clearTimeout(timer);reject(Error('Reader exited during startup'));});
    worker.stdout.once('data',()=>{clearTimeout(timer);resolve();});
  });
}

async function load(p,url) {
  if(url) await p.goto(url);
  else await p.reload();
  await p.waitForFunction(()=>document.querySelector('#clip-open')?.disabled===false);
}
async function library(p,n,cached=false) {
  await p.locator('#switch-paper').click();
  await p.waitForFunction(()=>!document.querySelector('#paper-list [role=status]').textContent.startsWith('正在'));
  assert.equal(await p.locator('#paper-entries a[href]').count(),n-1);
  assert.equal(await p.locator('#paper-entries [aria-current=page]').count(),1);
  assert.equal((await p.locator('#paper-list [role=status]').textContent()).includes('上次'),cached);
  assert.ok(await p.locator('#rail #paper-entries [aria-current=page]').isVisible());
  assert.equal(await p.locator('.top #switch-paper').count(),0);
  await p.locator('#tab-contents').click();
}
async function drag(p,selector,dx) {
  const r=await p.locator(selector).boundingBox();
  const x=r.x+r.width/2,y=r.y+r.height/2;
  await p.mouse.move(x,y);
  await p.mouse.down();
  await p.mouse.move(x+dx,y,{steps:9});
  await p.mouse.up();
}
async function fullView(p) {
  const rail=await p.locator('#rail').boundingBox(),pane=await p.locator('#notebook').boundingBox();
  assert.ok(rail && rail.width>0);
  assert.equal(rail.x+rail.width,pane.x);
  assert.equal(pane.x+pane.width,p.viewportSize().width);
  assert.equal(await p.locator('#notebook-expand').getAttribute('aria-pressed'),'true');
  assert.ok(!await p.locator('main').isVisible());
  await p.locator('#menu').click({trial:true});
}
async function panes(p) {
  const rail=p.locator('#rail'),bar=p.locator('#notebook');
  const toggle=p.locator('#notebook-expand'),handle='#notebook .width-handle';
  const left='#rail .width-handle';
  const width=async el=>(await el.boundingBox()).width;
  await p.locator('#contents a').nth(2).click();
  await p.locator('#open-notes').click();
  await drag(p,left,46);
  const leftWidth=await width(rail);
  assert.ok(leftWidth>250);
  const before=await width(bar);
  await drag(p,handle,-45);
  const docked=await width(bar);
  assert.ok(docked>before+40);
  const section=await p.locator('#contents a[aria-current]').getAttribute('href');
  await drag(p,handle,-360);
  await fullView(p);
  assert.equal(await width(rail),leftWidth);
  assert.equal(await p.locator('#writing-panel').isVisible(),true);
  await p.locator('#tab-notes').click();
  await fullView(p);
  await p.locator('#tab-guide').click();
  await fullView(p);
  await p.locator('#switch-paper').click();
  const topic=p.locator('.paper-folder').filter({hasText:'Filters'});
  const current=p.locator('#paper-entries [aria-current]');
  await current.waitFor();
  assert.equal(await topic.count(),1);
  assert.equal(await topic.locator('.paper-entry:visible').count(),0);
  const input=p.locator('#paper-list input');
  await input.fill('filter-a');
  assert.equal(await p.locator('#paper-entries .paper-entry:visible').count(),1);
  assert.match(await topic.locator('.paper-entry:visible').innerText(),/Smoothing/);
  await p.keyboard.press('Escape');
  assert.equal(await topic.locator('.paper-entry:visible').count(),0);
  await topic.locator('button.folder-toggle').click();
  assert.ok(await topic.locator('.paper-entry:visible').count()>=3);
  await p.locator('#tab-contents').click();
  await p.keyboard.press('ArrowRight');
  assert.ok(await topic.locator('.paper-entry:visible').count()>=3);
  await p.keyboard.press('ArrowLeft');
  await drag(p,handle,120);
  assert.equal(await toggle.getAttribute('aria-pressed'),'false');
  assert.equal(await width(bar),docked);
  assert.equal(await p.locator('#contents a[aria-current]').getAttribute('href'),section);
  await p.locator(handle).press('End');
  await fullView(p);
  await p.locator('#menu').click();
  assert.ok(!await rail.isVisible());
  await p.locator('#menu').click();
  await fullView(p);
  await p.locator('#contents a').nth(4).click();
  assert.ok(await p.locator('main').isVisible());
  assert.equal(await p.locator('#contents a[aria-current]').getAttribute('href'),
    await p.locator('#contents a').nth(4).getAttribute('href'));
  await p.locator(handle).dblclick();
  assert.equal(await width(bar),before);
  await p.locator(left).dblclick();
  await p.locator('#notebook-close').click();
}
async function draft(p,text) {
  if(!await p.locator('#draft-text').isVisible()) await p.locator('#clip-open').click();
  await p.locator('#draft-text').fill(text);
}
async function note(p,text,id) {
  if(!await p.locator('#notebook').isVisible()) await p.locator('#open-notes').click();
  if(!await p.locator('#note-panel').isVisible()) await p.locator('#tab-notes').click();
  await p.locator(id?'[data-entry="'+id+'"] .edit':'#new-note').click();
  await p.keyboard.insertText(text);
  await p.locator('.ink-draft button[title^="完成"]').click();
  await p.locator('.ink-draft').waitFor({state:'hidden'});
}

async function revealNote(p,dir,trigger,name='论文笔记.md') {
  const cmd=path.join(dir,'.test-open');
  fs.rmSync(cmd,{force:true});
  await p.locator(trigger).click({button:'right'});
  const menu=p.locator('#writing-file-menu');
  const box=await menu.boundingBox();
  const {width,height}=p.viewportSize();
  assert.ok(box && box.x>=0 && box.y>=0 && box.x+box.width<=width && box.y+box.height<=height);
  const response=p.waitForResponse(r=>r.url().endsWith('/reading') &&
    r.request().method()==='POST' && !!r.request().postDataJSON()?.revealNote);
  await p.locator('#writing-reveal').click();
  const reply=await response;
  assert.equal((await reply.json()).revealNote,'revealed');
  assert.deepEqual(JSON.parse(fs.readFileSync(cmd,'utf8')),['/usr/bin/open','-R',path.join(dir,'data',name)]);
  assert.ok(!await menu.isVisible());
}

// All three views share a single pane. No editor content belongs to a passage.
async function sidebar(p,dir) {
  const top=p.locator('#open-notes'),bar=p.locator('#notebook');
  const current=()=>p.locator('#notebook [role=tabpanel]:visible').getAttribute('id');
  const openWriting=async()=>{
    await top.click();
    assert.equal(await current(),'writing-panel');
    assert.ok(await p.locator('#tab-writing[aria-selected="true"]:focus').isVisible());
    assert.ok(await p.locator('#writing-actions').isVisible());
    assert.ok(!await p.locator('#note-actions').isVisible());
  };
  assert.equal(await top.innerText(),'');
  await revealNote(p,dir,'[data-index="writing"]');
  assert.ok(!await bar.isVisible());
  await openWriting();
  const bounds=await bar.boundingBox();
  await p.keyboard.press('ArrowLeft');
  assert.equal(await current(),'note-panel');
  assert.match(await p.locator('#tab-notes').innerText(),/注释/);
  await p.locator('#notebook-close').click();
  assert.ok(!await bar.isVisible());
  await openWriting();
  await p.keyboard.press('ArrowLeft');
  assert.equal(await current(),'note-panel');
  await p.keyboard.press('ArrowRight');
  assert.equal(await current(),'writing-panel');
  await p.locator('#writing-body .cm-content').waitFor({state:'visible'});
  assert.equal(await p.locator('#writing-text').inputValue(),'');
  await p.locator('#tab-writing').click({button:'right'});
  await p.keyboard.press('ArrowDown');
  assert.ok(await p.locator('#writing-copy:focus').isVisible());
  await p.keyboard.press('Escape');
  assert.ok(!await p.locator('#writing-file-menu').isVisible());
  assert.equal(await current(),'writing-panel');
  await p.locator('#writing-more').click();
  assert.ok(await p.locator('#writing-reveal').isVisible());
  await p.locator('#writing-more').click();
  assert.ok(!await p.locator('#writing-file-menu').isVisible());
  await p.locator('#tab-writing').focus();
  assert.deepEqual(await bar.boundingBox(),bounds);
  assert.equal(bounds.x+bounds.width,p.viewportSize().width);
  if(!await p.locator('.guide-marker').count()) {
    assert.ok(!await p.locator('#tab-guide').isVisible());
    return p.locator('#notebook-close').click();
  }
  await p.keyboard.press('ArrowRight');
  assert.equal(await current(),'reader-guide');
  assert.deepEqual(await bar.boundingBox(),bounds);
  assert.ok(await p.locator('#rail').isVisible());
  assert.ok(!await p.locator('#new-note').isVisible());
  await p.locator('#menu').click();
  assert.ok(!await p.locator('#rail').isVisible());
  assert.equal(await current(),'reader-guide');
  await p.locator('#menu').click();
  await p.locator('#notebook-close').click();
  const bulb=p.locator('.guide-marker').first();
  await bulb.click();
  assert.equal(await p.locator('#guide-list details.current[open]').getAttribute('id'),
    await bulb.getAttribute('aria-controls'));
  const scroll=()=>p.locator('#guide-list').evaluate(el=>el.scrollTop);
  const y=await p.locator('#guide-list').evaluate(el=>{el.scrollTop=130;return el.scrollTop;});
  await p.locator('#tab-notes').click();
  assert.equal(await bulb.getAttribute('aria-expanded'),'false');
  await p.locator('#tab-guide').click();
  assert.equal(await scroll(),y);
  await p.keyboard.press('Escape');
  assert.ok(!await bar.isVisible());
  await openWriting();
  await p.locator('#tab-notes').click();
  await p.locator('#notebook-close').click();
}

// Exercise a citation while the CodeMirror caret is in the middle of a note.
async function guideCitation(p) {
  await p.locator('#open-notes').click();
  await p.locator('#tab-notes').click();
  await p.locator('#new-note').click();
  await p.keyboard.insertText('left $x^2$ right');
  for(let i=0;i<5;i++) await p.keyboard.press('ArrowLeft');
  await p.locator('.guide-marker').first().click();
  const passage=p.locator('#guide-list .current .explanation p').first();
  const id=await passage.evaluate(line=>{
    getSelection().selectAllChildren(line);
    return line.id;
  });
  await p.locator('#cite-note').click();
  const text=await p.locator('#nb-list textarea').inputValue();
  assert.ok(text.startsWith('left $x^2$') && text.includes('#'+id+' ') && text.endsWith('right'));
  await p.locator('.ink-draft button[title^="完成"]').click();
  await p.locator('.ink-draft').waitFor({state:'hidden'});
  await saved(p);
  await load(p);
  await p.locator('.note-marker').first().click();
  const link=p.locator('.nb-match [data-source]');
  assert.equal(await link.getAttribute('data-source'),id);
  await link.click();
  assert.ok(await p.locator('#reader-guide #'+id).isVisible());
  await p.locator('#return').click();
  assert.ok(await link.isVisible());
  await p.setViewportSize({width:390,height:780});
  await link.click();
  assert.ok(await p.locator('#reader-guide #'+id).isVisible());
  assert.equal(await p.locator('#notebook [role=tabpanel]:visible').count(),1);
  await p.locator('#tab-notes').click();
  assert.ok(await link.isVisible());
}

async function chat(p,dir,full) {
  const connection=JSON.parse(fs.readFileSync(path.join(dir,'data/connection.js'),'utf8')
    .split('=',2)[1].trim().replace(/;$/,''));
  const choose=async()=>{
    await p.locator('p.en[data-passage]').first().evaluate(line=>{
      line.scrollIntoView({block:'center'});
      getSelection().selectAllChildren(line);
    });
    await p.locator('#add-chat').click();
    await p.locator('#chat-share').waitFor({state:'visible'});
  };
  const message=part=>p.waitForFunction(text=>document.querySelector('#chat-share small')
    .textContent.includes(text),part);
  const links=()=>p.evaluate(()=>window.testLinks);
  await p.evaluate(()=>{
    // Intercept manual handoffs. No system clipboard or installed apps in tests.
    window.testLinks=[];
    const click=HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click=function(){
      if(/^(googlegemini|antigravity):/.test(this.href)) window.testLinks.push(this.href);
      else click.call(this);
    };
  });
  await choose();
  assert.equal(await p.locator('#gemini-task[href],#antigravity-new[href]').count(),0);
  const prompt=new URL(await p.locator('#codex-new').getAttribute('href')).searchParams.get('prompt');
  const gemini=p.locator('#gemini-task'), anti=p.locator('#antigravity-new');
  await gemini.click(); // actual scratch server, no native helper
  await message('无法自动检查');
  assert.equal(await p.locator('#chat-enable').isVisible(),false);
  assert.deepEqual(await links(),[]);
  const requests=[];
  let outcome='occupied', release, held;
  const handle=async route=>{
    const job=route.request().postDataJSON()?.prefill;
    if(!job) return route.continue();
    requests.push(job);
    const result=outcome;
    if(result==='hold') await new Promise(resolve=>{release=resolve;held();});
    if(result==='timeout') await new Promise(resolve=>{release=resolve;});
    if(result==='lost') return route.abort('connectionfailed');
    await route.fulfill({json:{instance:connection.instance,prefill:result==='hold'?'occupied':result},
      headers:{'Access-Control-Allow-Origin':'null'}});
  };
  await p.route('**/reading',handle);
  for(const [target,button,name] of [['gemini',gemini,'Gemini'],['antigravity',anti,'Antigravity']]) {
    outcome='occupied';
    await button.click();
    await message(name+' 输入框已有内容');
    assert.equal(await p.locator('#chat-share small').textContent(),
      name+' 输入框已有内容，已保留。请清空后重试。');
    assert.equal(await p.locator('#chat-empty').isVisible(),false);
    assert.deepEqual(requests.at(-1),{target,prompt});
    outcome='filled';
    await button.click();
    await message('已填入 '+name);
    assert.deepEqual(requests.at(-1),requests.at(-2));
  }
  assert.deepEqual(await links(),[]);
  if(full) {
    for(const [state,hint] of [['prepare','新建对话'],['busy','稍候'],['lost','未能确认'],
        ['unverified','未能确认'],['filled','已填入']]) {
      outcome=state;
      await gemini.click();
      await message(hint);
    }
    await p.setViewportSize({width:390,height:660});
    outcome='permission';
    for(const button of [gemini,gemini,anti]) {
      await button.click();
      await p.locator('#chat-enable').waitFor({state:'visible'});
      await p.locator('#chat-empty').click();
      await message('无法自动核实');
    }
    const urls=(await links()).map(href=>new URL(href));
    assert.equal(urls.length,3);
    assert.deepEqual(urls.map(u=>u.protocol),['googlegemini:','googlegemini:','antigravity:']);
    assert.notEqual(urls[0].href,urls[1].href);
    for(const u of urls) assert.equal(u.searchParams.get('prompt'),prompt);
    assert.equal(urls[0].searchParams.get('action'),'prefill');
    await gemini.click();
    await message('未授权');
    outcome='ready';
    await p.locator('#chat-enable').click();
    await message('已启用');
    assert.deepEqual(requests.at(-1),{permission:true});
    await p.setViewportSize({width:1300,height:850});
    const n=requests.length;
    outcome='hold';
    const pending=new Promise(resolve=>{held=resolve;});
    await gemini.evaluate(button=>{button.click();button.click();});
    await pending;
    assert.equal(requests.length,n+1);
    await p.keyboard.press('Escape');
    await p.locator('#chat-share').waitFor({state:'hidden'});
    release();
    await p.locator('#add-chat').click();
    outcome='filled';
    await anti.click();
    await message('已填入 Antigravity');
    assert.deepEqual(requests.at(-1),{target:'antigravity',prompt});
    // The first app never replies. A new click must work in the same panel.
    outcome='timeout';
    await gemini.click();
    await message('未能确认');
    assert.equal(await gemini.getAttribute('aria-busy'),null);
    release();
    outcome='filled';
    await gemini.click();
    await message('已填入 Gemini');
    assert.deepEqual(requests.at(-1),{target:'gemini',prompt});
    await p.keyboard.press('Escape');
    await p.locator('#clip-add').click();
    await draft(p,'本次提问 + & # = 100%');
    await p.locator('#draft-include').check();
    outcome='occupied';
    await gemini.click();
    await message('已有内容');
    assert.ok(requests.at(-1).prompt.endsWith('本次提问 + & # = 100%'));
    await p.locator('#draft-include').uncheck();
    outcome='filled';
    await gemini.click();
    await message('已填入');
    assert.equal(requests.at(-1).prompt,prompt);
    await saved(p);
    await p.locator('#clip-clear').click();
    await p.locator('#draft-text').fill('');
    await saved(p);
  }
  await p.unroute('**/reading',handle);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
}

async function writing(p,dir) {
  const file=path.join(dir,'data','论文笔记.md');
  const annotations=path.join(dir,'data','读书笔记.md');
  const previous=fs.readFileSync(annotations,'utf8');
  const input=p.locator('#writing-text'),surface=p.locator('#writing-body .cm-content');
  const state=label=>p.waitForFunction(value=>document.querySelector('#writing-status')?.textContent===value,label);
  const written=()=>state('已保存到项目');
  const markdown=()=>fs.readFileSync(file,'utf8');
  const choose=async locator=>locator.evaluate(el=>{
    el.scrollIntoView({block:'center'});getSelection().selectAllChildren(el);
  });
  const open=async()=>{
    await p.locator('#open-notes').click();
    await written();
  };
  assert.equal(markdown(),'');
  await open();
  await surface.click();
  await p.keyboard.insertText('# Notebook\n\n## Method\n\nleft $x^2$ and $x^2$ right');
  await revealNote(p,dir,'#writing-path');
  await written();
  assert.equal(markdown(),await input.inputValue());
  const live=p.locator('#writing-body .note-surface');
  await live.locator('.note-math').nth(1).click();
  assert.equal(await live.locator('.math-source').count(),1);
  await p.keyboard.insertText('+1');
  await p.keyboard.press('Enter');
  assert.equal(await live.locator('.note-math').count(),2);
  assert.equal(await input.inputValue(),'# Notebook\n\n## Method\n\nleft $x^2$ and $x^2+1$ right');
  await choose(p.locator('p.en[data-passage]').first());
  const cite=p.locator('#cite-note');
  assert.equal(await cite.getAttribute('aria-label'),'引用到笔记');
  await cite.click();
  await written();
  assert(markdown().includes('](../index.html#part-') && markdown().endsWith(' right'));
  await p.locator('.guide-marker').first().click();
  await choose(p.locator('#guide-list .current .explanation p').first());
  // A slow disk check when returning from the guide must not advertise the
  // previous receipt as proof that the new quotation has been saved.
  await p.evaluate(()=>{
    const original=window.fetch;
    window.fetch=async(...args)=>{
      if(JSON.parse(args[1]?.body||'{}').document){
        window.fetch=original;
        await new Promise(resolve=>{window.resumeNoteRead=resolve;});
      }
      return original(...args);
    };
  });
  await cite.click();
  await p.waitForFunction(()=>!!window.resumeNoteRead);
  try { assert.notEqual(await p.locator('#writing-status').innerText(),'已保存到项目'); }
  finally {await p.evaluate(()=>window.resumeNoteRead());}
  await written();
  assert(markdown().includes('](../index.html#note-'));
  const cited=markdown();
  await live.locator('.md-link').last().click();
  assert.ok((await live.textContent()).includes('](../index.html#note-'));
  await surface.evaluate(el=>{
    const view=ReaderCM.EditorView.findFromDOM(el);
    view.dispatch({selection:{anchor:view.state.doc.length}});
  });
  await p.locator('#notebook-expand').click();
  await fullView(p);
  await live.locator('.md-open[data-source^="note-"]').last().click();
  assert.ok(await p.locator('main').isVisible());
  assert(await p.locator('#reader-guide').isVisible());
  await p.locator('#return').click();
  assert.equal(await input.inputValue(),cited);
  await p.locator('#writing-done').click();
  await p.locator('#writing-preview [data-source]').last().click();
  assert(await p.locator('#reader-guide').isVisible());
  await p.locator('#return').click();
  assert(await p.locator('#writing-preview').isVisible());
  await p.locator('#writing-preview [data-math]').first().click();
  assert.equal(await live.locator('.math-source').count(),1);
  await p.keyboard.press('Enter');
  await drag(p,'#notebook .width-handle',-350);
  await fullView(p);
  assert.equal(await input.inputValue(),cited);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#notebook-expand').getAttribute('aria-pressed'),'false');
  await p.locator('#writing-headings').click();
  assert.deepEqual(await p.locator('#writing-outline button').allTextContents(),['Notebook','Method']);
  await p.locator('#writing-outline button').nth(1).click();
  await p.locator('#writing-tools [data-view=edit]').click();
  assert.equal(await live.locator('.note-math').count(),0);
  await p.locator('#writing-tools [data-view=edit]').click();
  await p.keyboard.press('ControlOrMeta+a');
  const long=Array.from({length:90},(_,n)=>'## Step '+n+'\n\n'+
    '原文与 Markdown 独立保存。'.repeat(10)+'\n\n$$\na_{'+n+'}=x^2\n$$\n\n').join('');
  await p.keyboard.insertText(long);
  await p.locator('#writing-done').click();
  await written();
  assert.equal(markdown(),long);
  assert.equal(await p.locator('#writing-preview .katex').count(),90);
  await p.locator('#writing-headings').click();
  await p.locator('#writing-outline button').nth(70).click();
  assert(await p.locator('#writing-preview').evaluate(el=>el.scrollTop>500));
  await p.locator('#tab-notes').click();
  await p.locator('#tab-writing').click();
  assert(await p.locator('#writing-preview').evaluate(el=>el.scrollTop>500));
  assert.equal(fs.readFileSync(annotations,'utf8'),previous);
  assert(!await p.locator('#writing-panel [data-passage]').count());
  assert(!await p.evaluate(()=>{dispatchEvent(new Event('beforeprint'));const text=document.querySelector('#print-copy').textContent;dispatchEvent(new Event('afterprint'));return text.includes('Step 70');}));

  // Edits outside the browser take precedence over stale drafts. Both survive.
  fs.writeFileSync(file,'# External\n');
  await load(p);
  await written();
  assert.equal(await input.inputValue(),'# External\n');
  assert.equal(await p.locator('#writing-preview').textContent().then(t=>t.trim()),'External');
  await p.locator('#writing-done').click();
  fs.writeFileSync(file,'# External edit\n');
  await surface.click();
  await p.keyboard.insertText('局部修改');
  await state('已另存副本');
  assert.equal(markdown(),'# External edit\n');
  const copy=fs.readdirSync(path.dirname(file)).find(name=>name.startsWith('conflict-paper-note-'));
  assert.equal(fs.readFileSync(path.join(path.dirname(file),copy),'utf8'),await input.inputValue());
  await revealNote(p,dir,'#writing-path',copy);
  await p.locator('#writing-message button').click();
  await written();
  assert.equal(await input.inputValue(),markdown());

  // Reload an externally edited document without leaving a stale editor behind.
  fs.writeFileSync(file,'# Back in browser\n');
  await p.locator('#tab-notes').click();
  await p.locator('#tab-writing').click();
  await p.waitForFunction(()=>document.querySelector('#writing-text').value.includes('Back in browser'));
  assert.equal(await live.count(),1);
  assert(await surface.isVisible());

  // Recover an interrupted project save without putting text in annotation JSON.
  let offline=true;
  await p.route('**/reading',route=>offline && route.request().postDataJSON()?.document?
    route.abort('connectionfailed'):route.continue());
  await surface.click();
  await p.keyboard.insertText('离线写入');
  const pending=await input.inputValue();
  await state('仅暂存于浏览器');
  assert.notEqual(markdown(),pending);
  offline=false;
  await load(p);
  await written();
  assert.ok(await surface.isVisible());
  assert.equal(await input.inputValue(),pending);
  assert.equal(markdown(),pending);
  // A list continues until Enter on an empty item. Headings work without
  // selecting the paragraph. The Markdown remains ordinary editable text.
  await surface.click();
  await p.keyboard.press('ControlOrMeta+a');
  await p.keyboard.insertText('推导');
  await p.locator('#writing-tools [data-format=heading]').click();
  await p.locator('#writing-head-options [data-level="2"]').click();
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('1. 取对数');
  await p.keyboard.press('Enter');
  await p.keyboard.insertText('求导');
  await p.keyboard.press('Enter');
  await p.keyboard.press('Enter');
  await p.keyboard.press('ControlOrMeta+s');
  await written();
  assert.equal(markdown(),'## 推导\n1. 取对数\n2. 求导\n');
  const json=fs.readdirSync(path.dirname(file)).filter(f=>f.endsWith('.json'));
  for(const name of json) assert(!fs.readFileSync(path.join(path.dirname(file),name),'utf8').includes('离线写入'));
  await p.setViewportSize({width:355,height:820});
  await p.locator('#notebook-expand').click();
  assert.equal((await p.locator('#notebook').boundingBox()).width,355);
  await p.locator('#menu').click();
  await p.locator('#switch-paper').click();
  await p.locator('#paper-entries [aria-current]').waitFor();
  await p.locator('#rail-close').click();
  assert.equal(await input.inputValue(),markdown());
  await p.locator('#notebook-close').click();
  assert.equal(await p.locator('#notebook').isVisible(),false);
  await p.setViewportSize({width:1300,height:850});
}


// Exercise the live CodeMirror surface, including direction changes and exact
// Markdown offsets that the separate, read-only HTML preview does not expose.
async function livePreview(p,dir) {
  const mod=process.platform==='darwin'?'Meta':'Control';
  const field=p.locator('#writing-text'),cm=p.locator('#writing-body .cm-content');
  const saved=()=>p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
  const file=path.join(dir,'data','论文笔记.md');
  const md=()=>fs.readFileSync(file,'utf8');
  const move=(anchor,head=anchor)=>cm.evaluate((el,[anchor,head])=>{
    const v=ReaderCM.EditorView.findFromDOM(el);
    v.focus();
    v.dispatch({selection:{anchor,head},scrollIntoView:true});
  },[anchor,head]);
  const visible=()=>cm.textContent();
  for(const tex of ['$$x^2\n+ y^2$$','\\[\nf(x)\n\n- 1\n\\]','$$a+b$$']){
    const counts=await p.evaluate(src=>{
      const preview=document.createElement('div');
      preview.innerHTML=window.noteFormat.html(src);
      return [window.noteFormat.scan(src).math.length,preview.querySelectorAll('.katex').length];
    },tex);
    assert.deepEqual(counts,[1,1],tex);
  }
  const first='[同名](https://example.org/a(b) "链接")', second='[同名](https://example.org/other)';
  const nested='[**推导** $z$](https://example.org/derivation)';
  const code='`$raw$ **literal**`',math='$$\nf(x) = x^2\n- 1\n$$';
  const text=['## 概念 ##',first+' 和 '+second,'**粗体** *斜体* ~~删除~~ '+code,
    '$x$ 与 $x$。'+nested,math,'```tex\n$a$ [ignore](url)\n```','末尾'].join('\n\n');
  await p.locator('#tab-contents').click();
  await p.locator('[data-index=writing]').click();
  await saved();
  await cm.click();
  await p.keyboard.press(mod+'+a');
  await p.keyboard.insertText(text);
  await saved();
  assert.equal(md(),text);
  assert.deepEqual((await cm.locator('.md-link').allTextContents()).map(s=>s.trim()),['同名','同名','推导']);
  assert.equal(await cm.locator('.md-strong').count(),2);
  assert.equal(await cm.locator('.md-em').innerText(),'斜体');
  assert.equal(await cm.locator('.md-s').innerText(),'删除');
  assert.equal(await cm.locator('.md-code').innerText(),code.slice(1,-1));
  assert.equal(await cm.locator('.note-math').count(),4);
  assert.ok(!(await visible()).includes('##'));
  await cm.locator('.md-link').nth(1).click();
  assert.ok((await visible()).includes(second) && !(await visible()).includes(first));
  const left=text.indexOf(first),right=left+first.length;
  for(const [pos,key] of [[left,'ArrowRight'],[right,'ArrowLeft']]) {
    await move(pos);
    await p.keyboard.press(key);
    assert.ok((await visible()).includes(first) && !(await visible()).includes(second));
  }
  await move(text.indexOf('other'),text.indexOf('other')+5);
  await p.keyboard.insertText('edited');
  await saved();
  assert.equal(md(),text.replace('other','edited'));
  await p.keyboard.press(mod+'+z');
  await saved();
  assert.equal(md(),text);
  // A fresh focus followed by two immediate cursor updates must not lose
  // CodeMirror's asynchronous focus notification.
  await cm.evaluate(el=>el.blur());
  await p.waitForFunction(()=>document.querySelectorAll('#writing-body .md-open').length===3);
  await cm.evaluate((el,pos)=>{
    const view=ReaderCM.EditorView.findFromDOM(el);
    view.focus();
    for(const anchor of [pos,pos+1]) view.dispatch({selection:{anchor}});
  },left);
  assert.ok((await visible()).includes(first));
  await move(text.indexOf('derivation'));
  assert.ok((await visible()).includes(nested));
  await move(text.indexOf('概念'));
  assert.ok((await visible()).includes('## 概念 ##'));
  await move(text.indexOf('$$')+4);
  assert.equal(await cm.locator('.math-block').count(),0);
  assert.ok((await visible()).includes('f(x) = x^2'));
  assert.equal(await cm.locator('.math-preview .katex').count(),1);
  assert.equal(await cm.locator('.note-math[title]').count(),0);
  await move(text.indexOf('- 1')+3);
  for(const key of ['Enter','Shift+Enter']){
    await p.keyboard.press(key);
    assert.equal(await field.inputValue(),text.replace('- 1','- 1\n'));
    assert.equal(await cm.locator('.math-preview .katex').count(),1);
    await p.keyboard.press(mod+'+z');
    assert.equal(await field.inputValue(),text);
  }
  await p.keyboard.insertText('+ 3');
  assert.match(await cm.locator('.math-preview annotation').textContent(),/- 1\+ 3/);
  await saved();
  assert.equal(md(),text.replace('- 1','- 1+ 3'));
  await p.keyboard.press(mod+'+z');
  await saved();
  assert.equal(md(),text);
  await move(text.indexOf('ignore'));
  assert.equal(await cm.locator('.math-preview').count(),0);
  assert.equal(await cm.locator('.math-block').count(),1);
  assert.ok((await visible()).includes('```tex'));
  const start=right-2,end=text.indexOf('$x$')+1;
  for(const [a,b] of [[start,end],[end,start]]) {
    await move(a,b);
    const shown=await visible();
    for(const part of [first,second,'**粗体**','*斜体*','~~删除~~',code,'$x$']) assert.ok(shown.includes(part),part);
    assert.equal(await cm.locator('.note-math').count(),3);
    assert.equal(await cm.locator('.md-link').count(),1);
  }
  await move(0,text.length);
  assert.equal(await cm.locator('.md-link,.note-math,.md-code,.md-strong').count(),0);
  assert.equal(await cm.evaluate(el=>[...el.querySelectorAll('.cm-line')].map(n=>n.textContent).join('\n')),text);
  await move(text.length);
  assert.equal(await cm.locator('.md-link').count(),3);
  await p.locator('#writing-tools [data-view=edit]').click();
  assert.equal(await cm.locator('.md-link,.note-math,.md-code,.md-strong').count(),0);
  await p.locator('#writing-tools [data-view=edit]').click();
  assert.equal(await field.inputValue(),text);
  assert.equal(await cm.locator('.md-link').count(),3);
  assert.equal(md(),text);

  // Ordinary annotations and quick annotations use the same editing surface.
  await p.locator('#tab-notes').click();
  await p.locator('#new-note').click();
  for(const host of ['.ink-draft','#ink-tool']) {
    if(host==='#ink-tool') {
      await p.locator('#notebook-close').click();
      await p.locator('p.en[data-passage]').last().evaluate(el=>{
        el.scrollIntoView({block:'center'});getSelection().selectAllChildren(el);
      });
      await p.locator('#annotate').click();
    }
    const editor=p.locator(host+' .cm-content');
    await editor.click();
    await p.keyboard.insertText('批注 '+second+' 和 **推理** $x$。\n\n$$x^2$$');
    await editor.locator('.math-block').click();
    await editor.locator('.math-preview .katex').waitFor();
    await p.keyboard.press('Enter');
    await p.keyboard.insertText('+ y^2');
    assert.equal(await editor.locator('.math-preview annotation').textContent(),'x^2\n+ y^2');
    await editor.locator('.md-link').click();
    assert.equal(await editor.locator('.math-preview').count(),0);
    assert.ok((await editor.textContent()).includes(second));
    await editor.locator('.md-strong').click();
    assert.ok((await editor.textContent()).includes('**推理**') && !(await editor.textContent()).includes(second));
    await p.locator(host+' button[title^="完成"]').click();
    await editor.waitFor({state:'hidden'});
  }
  assert.equal(md(),text);
}


// The same single chat menu serves editors, static selections and top-layer
// dialogs. Stub the client and clipboard: nothing leaves this isolated page.
async function selectionChat(p,dir) {
  const $=s=>p.locator(s).first();
  const key=k=>p.keyboard.press(k);
  const cm=(selector,start,end)=>$(selector+' .cm-content').evaluate((el,[anchor,head])=>{
    const view=ReaderCM.EditorView.findFromDOM(el);
    view.focus();
    view.dispatch({selection:{anchor,head},scrollIntoView:true});
  },[start,end]);
  const select=selector=>$(selector).evaluate(el=>{
    el.scrollIntoView({block:'center'});
    getSelection().selectAllChildren(el);
  });
  const dragText=async selector=>{
    const el=$(selector);
    await el.scrollIntoViewIfNeeded();
    const {left,top}=await el.evaluate(node=>{
      const range=document.createRange();range.selectNodeContents(node);
      const r=[...range.getClientRects()].find(r=>r.width>16);
      return {left:r.left+1,top:r.top+r.height/2};
    });
    await p.mouse.move(left,top);
    await p.mouse.down();
    await p.mouse.move(left+55,top,{steps:8});
    await p.mouse.up();
    const text=await p.evaluate(()=>getSelection().toString());
    assert.ok(text.trim(),selector);
    return text;
  };
  const preview=async(label,expected,personal=true)=>{
    const box=personal?'#selection-chat':'#ink-tool';
    await $(box+' #add-chat').click();
    await $(box+' #chat-share').waitFor({state:'visible'});
    const quote=await $('.chat-quote').textContent();
    if(expected!==undefined) assert.equal(quote,expected);
    const prompt=new URL(await $('#codex-new').getAttribute('href')).searchParams.get('prompt');
    assert.match(prompt,label);
    assert.ok(prompt.includes(dir+path.sep) && prompt.includes('.pdf'));
    assert.doesNotMatch(prompt,/NEVER_SHARE/);
    assert.equal(await p.locator('#add-chat').count(),1);
    const r=await $(box).boundingBox();
    if(personal) assert.ok(r.x>=7 && r.x+r.width<=p.viewportSize().width-7,JSON.stringify(r));
    assert.ok(r.x>=0 && r.y>=0 && r.x+r.width<=p.viewportSize().width+1 && r.y+r.height<=p.viewportSize().height+1,JSON.stringify(r));
    return prompt;
  };
  await p.evaluate(()=>{
    Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>window.copied=s}});
    document.oai={annotation:{request(range,options) {
      window.received={text:range.toString(),...options};
      return {accepted:true};
    }}};
  });
  await $('#switch-paper').click();
  const other=$('#paper-entries a.paper-entry:visible');
  await other.waitFor();
  const target=await other.getAttribute('href');
  await select('#paper-entries a.paper-entry:visible');
  await $('#selection-chat #add-chat').click();
  const library=new URL(await $('#codex-new').getAttribute('href')).searchParams.get('prompt');
  assert.ok(library.includes('文献库') && library.includes(fileURLToPath(target)));
  assert.doesNotMatch(library,/\.pdf/);
  await key('Escape');
  await $('#tab-contents').click();
  await $('#open-notes').click();
  await $('#tab-writing').click();
  await $('#notebook-expand').click();
  const writing='#writing-body',field=$(writing+' .cm-content');
  await field.click();
  const selected='**推导** $x^2$\n[链接](https://example.org)';
  const prefix='# NEVER_SHARE\n\n',text=prefix+selected+'\n\nNEVER_SHARE';
  await p.keyboard.insertText(text);
  await cm(writing,prefix.length+selected.length,prefix.length);
  const prompt=await preview(/论文笔记 · 第 3–4 行/,selected);
  assert.ok(prompt.includes(path.join(dir,'data','论文笔记.md')));
  const dragged=await $('#gemini-task').evaluate(button=>{
    const dataTransfer=new DataTransfer();
    button.dispatchEvent(new DragEvent('dragstart',{dataTransfer,bubbles:true}));
    return dataTransfer.getData('text/plain');
  });
  assert.equal(dragged,prompt);
  await $('#chat-copy-text').click();
  assert.equal(await p.evaluate(()=>window.copied),selected);
  await $('#chat-copy').click();
  assert.equal(await p.evaluate(()=>window.copied),prompt);
  await $('#codex-current').click();
  const native=await p.evaluate(()=>window.received);
  assert.equal(native.omitScreenshot,true);
  assert.ok(native.text.endsWith(selected));
  assert.ok((native.initialComment+native.text).includes('论文笔记.md'));
  assert.ok(!native.text.includes('NEVER_SHARE'));
  await key('Escape');
  assert.ok(await p.locator('body.pane-full').count());
  assert.equal(await $('#writing-text').inputValue(),text);
  await cm(writing,prefix.length,prefix.length+2);
  await $('#selection-chat').waitFor();
  await key('ArrowRight');
  await $('#selection-chat').waitFor({state:'hidden'});
  await $('#writing-done').click();
  await select('#writing-preview p');
  const rendered=await preview(/论文笔记/);
  assert.equal((rendered.match(/x\^2/g)||[]).length,1);
  assert.ok(rendered.includes('\\(x^2\\)'));
  await key('Escape');
  await $('#tab-notes').click();
  await $('#new-note').click();
  await p.keyboard.insertText('NEVER_SHARE\n独立想法');
  await cm('.ink-draft',12,16);
  assert.match(await preview(/独立注释/,'独立想法'),/读书笔记.md/);
  await key('Escape');
  await $('.ink-draft button[title^="完成"]').click();
  await $('#notebook-close').click();
  await select('p.zh[data-passage]');
  await $('#annotate').click();
  const quick=$('#ink-tool .cm-content');
  await quick.click();
  await p.keyboard.insertText('注释 $f$。');
  await cm('#ink-tool',0,6);
  const remark=await preview(/段落注释/,'注释 $f$');
  assert.match(remark,/中文译文 · #part-/);
  assert.ok(remark.includes('读书笔记.md') && remark.includes('note:'));
  await key('Escape');
  assert.ok(await quick.isVisible());
  await $('#ink-tool button[title^="完成"]').click();
  await saved(p);
  await $('#open-notes').click();
  await $('#tab-notes').click();
  await select('.ink-row .ink-text');
  await preview(/段落注释/,'注释 \\(f\\)。');
  await key('Escape');
  const quote=await dragText('.ink-row .ink-excerpt');
  assert.doesNotMatch(await preview(/注释引文/,quote),/读书笔记.md/);
  await key('Escape');
  await $('.ink-row:has(.ink-excerpt)').evaluate(row=>{
    const range=document.createRange();
    range.setStart(row.querySelector('.ink-excerpt'),0);
    range.setEndAfter(row.querySelector('.ink-text'));
    const sel=getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  });
  const mixed=await preview(/2 处摘录/);
  assert.match(mixed,/\[1\] 注释引文[\s\S]+\[2\] 段落注释/);
  assert.doesNotMatch(mixed,/删除|编辑注释/);
  await $('#codex-current').click();
  assert.match(await p.evaluate(()=>window.received.text),/\[2\] 段落注释/);
  await key('Escape');
  await $('#notebook-close').click();
  await select('p.en[data-passage]');
  await $('#bookmark-selection').click();
  await $('#open-books').click();
  await $('.book-row .edit').click();
  const memo=$('.book-row textarea');
  await memo.fill('书签想法测试');
  await memo.evaluate(el=>el.setSelectionRange(2,4));
  await preview(/书签备注/,'想法');
  await key('Escape');
  await $('.book-row .memo-box button').click();
  const memoPart=await dragText('.book-row .memo');
  await preview(/书签备注/,memoPart);
  await key('Escape');
  assert.ok(await $('#panel').isVisible());
  await $('#panel .close').click();
  await select('p.en[data-passage]');
  await $('#clip-add').click();
  await $('#clip-open').click();
  const draft=$('#draft-text');
  await draft.fill('NEVER_SHARE\n草稿片段');
  await $('#draft-include').check();
  const merged=await $('.clip-bar strong').evaluate(grip=>{
    const dataTransfer=new DataTransfer();
    grip.dispatchEvent(new DragEvent('dragstart',{dataTransfer,bubbles:true}));
    return dataTransfer.getData('text/plain');
  });
  assert.ok(merged.endsWith('NEVER_SHARE\n草稿片段'));
  await draft.evaluate(el=>{el.focus();el.setSelectionRange(12,16);});
  await preview(/草稿本 · 手写文字/,'草稿片段');
  await key('Escape');
  assert.ok(await $('#draft-include').isChecked());
  assert.ok((await $('.chat-quote').textContent()).includes('NEVER_SHARE'));
  const expand=$('.clip-row [aria-expanded]');
  const expandable=await expand.isVisible();
  if(expandable) await expand.click();
  const clip=await dragText('.clip-body');
  await preview(/草稿本选文/,clip);
  await key('Escape');
  if(expandable) {
    assert.equal(await expand.getAttribute('aria-expanded'),'true');
    await expand.click();
  }
  await $('#clip-list .clip-heading button').click();
  await select('.front h1');
  await preview(/论文题录/);
  await key('Escape');
  await $('[data-index="equations"]').click();
  await select('.panel-body .item div');
  await preview(/公式索引/);
  await key('Escape');
  await $('#panel .close').click();
  if(await $('.guide-marker').count()) {
    await $('.guide-marker').click();
    await $('#notebook-expand').click();
    await select('#guide-list .current .explanation p');
    assert.match(await preview(/精读讲解 · #note-/,undefined,false),/精读讲解稿/);
    await key('Escape');await key('Escape');
  } else await $('#open-notes').click();
  await $('#tab-writing').click();
  await p.setViewportSize({width:390,height:760});
  await select('#writing-preview p');
  await preview(/论文笔记/);
  await key('Escape');
  await saved(p);
  assert.equal(fs.readFileSync(path.join(dir,'data','论文笔记.md'),'utf8'),text);
}

// Exercise a shared local collection, not a browser profile. No fixture
// touches the user's files: root and every member are disposable copies.
async function libraryOrder(browser,root,dirs) {
  const pick=id=>dirs.find(d=>path.basename(d).endsWith(id));
  const first=pick('sensor-av1'), second=pick('sensor-bv1');
  const topic=pick('filter-av1'), offsetDir=pick('offsetv1');
  const url=d=>pathToFileURL(path.join(d,'index.html')).href;
  const prefs=()=>JSON.parse(fs.readFileSync(path.join(path.dirname(root),'data/library.json'),'utf8'));
  const time=Math.floor(Date.now()/1000);
  function stamp(dir,name,delta) {
    fs.utimesSync(path.join(dir,name),time+delta,time+delta);
  }
  // Force ties with very recent UI and connection files. These aren't edits.
  stamp(offsetDir,'body.txt',25);
  stamp(first,'body.txt',50);
  stamp(second,'body.txt',100);
  stamp(topic,'body.txt',200);
  stamp(root,'assets/reader.js',1000);
  stamp(root,'data/connection.js',1000);
  stamp(root,'index.html',1000);
  const page=await browser.newPage({viewport:{width:1220,height:830}});
  page.setDefaultTimeout(7000);
  page.on('pageerror',e=>errors.push(e.message));
  const item=key=>page.locator('.library-row[data-key="'+key+'"]');
  const folder=key=>item('folder/'+key);
  const project='Filters', sensors='Sensors';
  const home='paper/softmax-temperature/v1',sensorA='paper/sensor-a/v1',sensorB='paper/sensor-b/v1',offset='paper/offset/v1';
  const sort=page.locator('#library-sort'), menu=page.locator('#library-order');
  const choose=async order=>{
    await sort.click();
    await menu.locator('[data-order="'+order+'"]').click();
    await menu.waitFor({state:'hidden'});
  };
  const order=async()=>page.locator('#paper-entries>.paper-folder>.library-row').evaluateAll(rows=>rows.map(r=>r.dataset.key));
  const rows=async(name='')=>folder(name).locator('..').locator('.folder-items .library-row').evaluateAll(list=>list.map(r=>r.dataset.key));
  const ready=async()=>{
    await page.waitForFunction(()=>document.querySelectorAll('.paper-folder').length>1 &&
      !document.querySelector('#paper-list [role=status]').textContent.includes('正在') &&
      !localStorage.getItem('paper-reader.library.'+location.href.split(/[?#]/)[0]+'.pending'));
  };
  const open=async()=>{
    await page.locator('#switch-paper').click();
    await ready();
  };
  const pin=async key=>{
    await item(key).locator('.library-pin').click();
    await ready();
  };
  // Give the other two papers a known order independent of earlier tests.
  fs.writeFileSync(path.join(path.dirname(root),'data/library.json'),JSON.stringify({...prefs(),recent:{[sensorA]:2,[offset]:1}}));
  await load(page,url(root));
  await open();
  assert.deepEqual(await order(),['folder/'+project,'folder/'+sensors,'folder/']);
  assert.equal(await folder('').locator('.folder-toggle').getAttribute('title'),'根目录');
  assert.deepEqual(await rows(),[offset,home]);
  assert.deepEqual(await rows(sensors),[sensorB,sensorA]);
  assert.equal(prefs().sort,'modified');
  assert.equal(await menu.locator('[role=menuitemradio]').count(),2);
  await sort.press('ArrowDown');
  assert.equal(await menu.locator(':focus').getAttribute('data-order'),'modified');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await ready();
  assert.equal(prefs().sort,'recent');
  assert.equal((await rows())[0],home);
  assert.equal((await order())[0],'folder/');
  await sort.click();
  await page.keyboard.press('Escape');
  assert.ok(await menu.isHidden() && await page.locator('#paper-list').isVisible());
  await sort.click();
  await page.locator('#paper-list input').click();
  assert.ok(await menu.isHidden());

  // Pin a folded folder and a different folder's paper, then switch the
  // shared sort. Pinning itself must never mark that article as read/edited.
  const visited=prefs().recent;
  await pin('folder/'+project);
  await folder(sensors).locator('.folder-toggle').click();
  await pin(sensorA);
  assert.deepEqual(prefs().recent,visited);
  assert.equal((await order())[0],'folder/'+project);
  assert.equal((await rows(sensors))[0],sensorA);
  assert.equal(await folder(project).locator('button.folder-toggle').getAttribute('aria-expanded'),'false');
  await choose('modified');await ready();
  assert.deepEqual(await rows(sensors),[sensorA,sensorB]);
  assert.deepEqual(await rows(),[offset,home]);
  await choose('recent');await ready();
  await item(sensorB).locator('a').click();
  await page.waitForURL(u=>u.href.split('#')[0]===url(second));
  await ready();
  assert.deepEqual(await rows(sensors),[sensorA,sensorB]);
  assert.deepEqual(await rows(),[home,offset]);
  assert.equal((await order())[0],'folder/'+project);
  assert.equal(await menu.locator('[aria-checked=true]').getAttribute('data-order'),'recent');
  await pin('folder/'+project);
  await pin(sensorA);
  assert.deepEqual(await rows(sensors),[sensorB,sensorA]);
  assert.equal((await order())[0],'folder/'+sensors);
  await page.locator('#paper-list input').fill('sensor-a');
  assert.equal(await page.locator('#paper-entries .paper-entry:visible').count(),1);
  await page.locator('#paper-list input').press('Escape');
  await folder('').locator('.folder-toggle').click();
  await pin(home);
  await page.close();

  // A fresh profile on the other paper's HTTP port sees the same preferences.
  const config=JSON.parse(fs.readFileSync(path.join(first,'data/connection.js'),'utf8').split('=',2)[1].trim().replace(/;$/,''));
  const other=await browser.newPage({viewport:{width:390,height:790},hasTouch:true});
  other.setDefaultTimeout(7000);
  other.on('pageerror',e=>errors.push(e.message));
  await load(other,'http://127.0.0.1:'+config.port+'/');
  await other.locator('#theme').click();
  await other.locator('#menu').click();
  await other.locator('#switch-paper').click();
  await other.waitForFunction(()=>document.querySelectorAll('.paper-folder').length>1);
  await other.locator('.library-row[data-key="folder/"] .folder-toggle').click();
  const pinned=other.locator('.library-row[data-key="'+home+'"] .library-pin');
  assert.equal(await pinned.getAttribute('aria-pressed'),'true');
  assert.ok(await pinned.isVisible());
  await other.locator('#library-sort').click();
  const popup=other.locator('#library-order');
  assert.equal(await popup.locator('[aria-checked=true]').getAttribute('data-order'),'recent');
  const bounds=await popup.boundingBox(), edge=await other.locator('#rail').boundingBox();
  assert.ok(bounds.x>=0 && bounds.x+bounds.width<=edge.x+edge.width);
  await popup.locator('[data-order=modified]').click();
  await other.waitForFunction(()=>!localStorage.getItem('paper-reader.library.'+location.href+'.pending'));
  assert.equal(prefs().sort,'modified');
  await other.close();

  // Explicit content edits can move a whole directory. Pending changes are
  // retained offline and merged when the same page reconnects.
  const last=await browser.newPage({viewport:{width:1300,height:820}});
  last.setDefaultTimeout(7000);
  last.on('pageerror',e=>errors.push(e.message));
  await load(last,url(root));
  await last.locator('#switch-paper').click();
  await last.waitForFunction(()=>document.querySelectorAll('.paper-folder').length>1);
  assert.equal(await last.locator('.folder-toggle').first().getAttribute('title'),project);
  await last.locator('#tab-contents').click();
  fs.writeFileSync(path.join(first,'data/论文笔记.md'),'测试笔记');
  stamp(first,'data/论文笔记.md',300);
  await last.locator('#switch-paper').click();
  await last.waitForFunction(name=>document.querySelector('.folder-toggle').title===name,sensors);
  await last.locator('.folder-toggle').first().click();
  assert.equal(await last.locator('.paper-entry:visible').first().getAttribute('data-reference'),'sensor-av1');
  await last.route('**/reading',route=>route.request().postDataJSON()?.library?route.abort():route.continue());
  await last.locator('.library-row[data-key="'+home+'"] .library-pin').click();
  await last.waitForFunction(()=>document.querySelector('#paper-list [role=status]').textContent.includes('待同步'));
  assert.ok(prefs().pinned.includes(home));
  await last.unroute('**/reading');
  await last.locator('#tab-contents').click();
  await last.locator('#switch-paper').click();
  await last.waitForFunction(()=>!localStorage.getItem('paper-reader.library.'+location.href.split('#')[0]+'.pending'));
  assert.deepEqual(prefs().pinned,[]);
  await last.close();
}

async function run(browser,root,dirs) {
  const data=path.join(root,'data');
  const read=name=>JSON.parse(fs.readFileSync(path.join(data,name),'utf8'));
  const record=fs.readdirSync(data).find(name=>name.endsWith('.json'));
  const doc=()=>read(record);
  const url=dir=>pathToFileURL(path.join(dir,'index.html')).href;
  const ctx=await browser.newContext({viewport:{width:1300,height:850}});
  ctx.setDefaultTimeout(15000);
  ctx.on('page',page=>page.on('pageerror',e=>errors.push(e.message)));
  const p=await ctx.newPage();
  for(const dir of dirs) {
    await load(p,url(dir));
    await saved(p);
    await library(p,dirs.length);
    await sidebar(p,dir);
    await chat(p,dir,dir===root);
  }
  await load(p,url(root));
  await saved(p);
  await panes(p);
  await load(p,url(root));
  // Return to the title and switch across folders from the rail.
  await p.locator('#contents a').nth(4).click();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('paper-reader.'+paper.id+':'+paper.version+'.position'))?.id);
  await p.locator('.to-top').click();
  await p.locator('#switch-paper').click();
  for(const target of [dirs.find(dir=>path.basename(path.dirname(dir))==='Filters'),root]) {
    const selector='a[href^="'+url(target)+'"]';
    const link=p.locator('#paper-entries '+selector);
    await link.waitFor({state:'attached'});
    if(!await link.isVisible()) await p.locator('.paper-folder:has('+selector+') .folder-toggle').click();
    await link.click();
    await p.waitForURL(u=>u.href.split('#')[0]===url(target));
    await saved(p);
  }
  await p.waitForFunction(()=>!location.hash);
  assert.equal(await p.evaluate(()=>scrollY),0);
  await p.locator('#paper-entries [aria-current]').waitFor();
  await p.locator('#tab-contents').click();
  await p.locator('#open-notes').click();
  await p.locator('#search').click();
  await p.locator('#query input').fill('temperature');
  await p.keyboard.press('Enter');
  for(const width of [981,390]) {
    await p.setViewportSize({width,height:800});
    for(const selector of ['#clip-open','#next','#end-trail']) {
      await p.locator(selector).click({trial:true});
    }
  }
  await p.locator('#end-trail').click();
  await p.locator('#notebook-close').click();
  await p.setViewportSize({width:1300,height:850});
  const copied=await p.evaluate(()=>{
    const line=document.querySelector('p.en[data-passage] .katex').closest('p');
    getSelection().selectAllChildren(line);
    const data=new DataTransfer();
    line.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData:data}));
    getSelection().removeAllRanges();
    return data.getData('text/plain');
  });
  assert.equal(copied.match(/\\\(\\tau\\\)/g)?.length,3,copied);
  assert.ok(!copied.includes('τ'),copied);

  let offline=false,drop=false;
  await p.route('**/reading',async route=>{
    if(offline) return route.abort('connectionfailed');
    if(drop && route.request().postDataJSON()?.field==='drafts') {
      drop=false;
      await route.fetch(); // the server commits, but the response never arrives
      return route.abort('connectionfailed');
    }
    await route.continue();
  });
  offline=true;
  await library(p,dirs.length,true);
  await draft(p,'offline');
  await status(p,'仅暂存于浏览器');
  await load(p);
  await status(p,'仅暂存于浏览器');
  assert.equal(await p.locator('#draft-text').inputValue(),'offline');
  offline=false;
  await saved(p);
  assert.equal(doc().drafts[0].note,'offline');
  drop=true;
  await draft(p,'sent');
  await status(p,'仅暂存于浏览器');
  await draft(p,'revised');
  await saved(p);
  assert.equal(doc().drafts[0].note,'revised');
  assert(!fs.readdirSync(data).some(name=>name.startsWith('conflict-')));
  await p.keyboard.press('Escape');

  await note(p,'original');
  const id=doc().annotations[0].id;
  const second=await ctx.newPage();
  await load(second,url(root));
  await saved(second);
  await note(p,' A',id);
  await note(second,' B',id);
  await status(second,'已另存冲突副本');
  const backup=fs.readdirSync(data).find(name=>name.startsWith('conflict-annotations-'));
  assert.equal(read(backup).annotations[0].note,'original B');
  await note(second,'independent');
  await note(second,' updated',doc().annotations[1].id);
  assert.deepEqual(doc().annotations.map(n=>n.note),['original A','independent updated']);
  await ctx.close();

  // A browser with a full cache must not roll back a successful project save.
  const limited=await browser.newPage();
  limited.on('pageerror',e=>errors.push(e.message));
  await limited.addInitScript(()=>{
    Object.defineProperty(window,'indexedDB',{get(){throw new DOMException('Unavailable');}});
    const set=Storage.prototype.setItem;
    Storage.prototype.setItem=function(k,v) {
      if(window.full && k.includes('.drafts.') && !k.includes('.project.')) throw new DOMException('Quota exceeded');
      return set.call(this,k,v);
    };
  });
  await load(limited,url(root));
  await saved(limited);
  await limited.evaluate(()=>window.full=true);
  await draft(limited,'after quota');
  await saved(limited);
  await load(limited);
  await saved(limited);
  assert.equal(doc().drafts[0].note,'after quota');
  assert.equal(await limited.locator('#draft-text').inputValue(),'after quota');
  await limited.close();
  const citing=await browser.newPage({viewport:{width:1420,height:880}});
  citing.on('pageerror',e=>errors.push(e.message));
  await load(citing,url(root));
  await guideCitation(citing);
  await citing.close();
  const writer=await browser.newPage({viewport:{width:1300,height:850}});
  writer.on('pageerror',e=>errors.push(e.message));
  await load(writer,url(root));
  await writing(writer,root);
  await livePreview(writer,root);
  await writer.close();
  const shareDir=dirs.find(d=>d!==root && path.basename(d).startsWith('sensor-b'))||dirs.find(d=>d!==root);
  const sharePage=await browser.newPage({viewport:{width:1380,height:900}});
  sharePage.on('pageerror',e=>errors.push(e.message));
  await load(sharePage,url(shareDir));
  await saved(sharePage);
  await selectionChat(sharePage,shareDir);
  await sharePage.close();
  await libraryOrder(browser,root,dirs);
  assert.deepEqual(errors,[]);
}

(async()=>{
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'reader-regression-'));
  let browser;
  try {
    const dirs=fixtures(fs.realpathSync(temp)), root=dirs[0];
    for(const dir of dirs) await launch(dir);
    const executablePath=process.env.READER_CHROME;
    const channel=executablePath||fs.existsSync(chromium.executablePath()) ? undefined : 'chrome';
    browser=await chromium.launch({channel,executablePath,headless:true});
    if(process.argv.includes('--multi-notes')) return await require('./multi-notes.cjs')({browser,root,dirs,load,saved,revealNote});
    if(process.argv.includes('--reload')) return await require('./reload.cjs')({browser,root,dirs,load,saved});
    if(process.argv.includes('--writing-stress')) return await require('./writing-stress.cjs')({browser,root,dirs,load,saved});
    if(process.argv.includes('--writing')) return await require('./writing.cjs')({browser,root,dirs,load,saved});
    if(process.argv.includes('--tables')) return await require('./tables.cjs')({browser,root,dirs,load,saved});
    if(process.argv.includes('--formula-scroll')) return await require('./formula-scroll.cjs')({browser,root,dirs,load,saved});
    if(process.argv.includes('--stress')) return await require('./stress.cjs')({browser,root,dirs,load,saved});
    if(process.argv.includes('--daily')) return await require('./daily.cjs')({browser,root,load,saved});
    await require('./preview.cjs')(browser);
    await require('./finder.cjs')({browser,root,dirs,load,saved});
    if(process.argv.includes('--finder')) return;
    await run(browser,root,dirs);
    await require('./daily.cjs')({browser,root,load,saved});
    await require('./tables.cjs')({browser,root,dirs,load,saved});
    await require('./formula-scroll.cjs')({browser,root,dirs,load,saved});
    await require('./writing.cjs')({browser,root,dirs,load,saved});
    await require('./reload.cjs')({browser,root,dirs,load,saved});
    console.log('PASS:',dirs.length,'readers, shared sort and pins, library folders, full pane drag and navigation, cursor-aware Markdown, citations, recovery and file conflicts, sidebar tabs and guide citations, selections in editors, previews and dialogs, chat draft protection and retry, clipboard, offline recovery, lost reply, concurrent edits, quota');
  } finally {
    try {await browser?.close();}
    finally {
      await Promise.all(workers.map(w=>new Promise(resolve=>{
        if(!w.pid||w.exitCode!==null||w.signalCode!==null) return resolve();
        w.once('exit',resolve);
        w.kill();
      })));
      fs.rmSync(temp,{recursive:true,force:true,maxRetries:5});
    }
  }
})().catch(e=>{console.error(e);process.exitCode=1;});
