'use strict';
// reader.cjs passes a disposable copy and independent project services.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');

module.exports=async({browser,root,dirs,load,saved})=>{
  const context=await browser.newContext({viewport:{width:1360,height:820}});
  const p=await context.newPage();
  const errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
  p.setDefaultTimeout(9000);
  const click=sel=>p.locator(sel).click();
  const ready=()=>p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
  const painted=()=>p.evaluate(async()=>{
    await document.fonts.ready;
    for(let i=0;i<4;i++) await new Promise(requestAnimationFrame);
  });
  const state=()=>p.evaluate(()=>({
    pane:document.querySelector('#notebook').hidden?null:document.querySelector('.side-tabs [aria-selected=true]').id,
    full:document.body.classList.contains('pane-full'),
    left:document.querySelector('#menu').ariaExpanded==='true',
    library:document.querySelector('#switch-paper').ariaSelected==='true'
  }));
  const check=async(expected,description)=>{
    await load(p);
    if(expected.pane==='tab-writing') await ready();
    await painted();
    assert.deepEqual(await state(),expected,description);
    assert.equal(await p.getAttribute('#notebook-expand','aria-pressed'),String(expected.full));
  };
  const rootFile=pathToFileURL(path.join(root,'index.html')).href;
  const file=path.join(root,'data/论文笔记.md');
  const config=JSON.parse(fs.readFileSync(path.join(root,'data/connection.js'),'utf8').split('=')[1].split(';')[0]);
  const http='http://127.0.0.1:'+config.port+'/';
  const full={pane:'tab-writing',full:true,left:true,library:false};
  const closed={...full,pane:null,full:false};
  const editor=p.locator('#writing-body .note-surface').first();
  const readingLine=()=>editor.evaluate(el=>{
    const v=el.cm;
    const y=v.scrollDOM.getBoundingClientRect().top-v.documentTop;
    const b=v.lineBlockAtHeight(Math.max(0,y));
    return {line:v.state.doc.lineAt(b.from).number,offset:y-b.top,caret:v.state.selection.main.head,
      folded:el.layout().folded,source:el.classList.contains('note-source')};
  });
  const long=Array.from({length:100},(_,i)=>'## Section '+i+'\n\n第 '+i+' 段 $x_{'+i+'}$ 以及**推导**。\n\n').join('');
  fs.writeFileSync(file,long);
  await load(p,rootFile+'#part-jacobian');
  await saved(p);
  await painted();
  await p.evaluate(()=>scrollBy(0,440));
  await click('#open-notes');await ready();
  await click('#notebook-expand');
  await painted();
  const y=await p.evaluate(()=>scrollY);
  assert.ok(y>1000);
  assert.deepEqual(await state(),full);
  await editor.locator('.fold-control').first().click();
  await editor.evaluate(el=>{
    const v=el.cm,pos=v.state.doc.line(211).from;
    v.dispatch({selection:{anchor:pos},effects:ReaderCM.EditorView.scrollIntoView(pos,{y:'start',yMargin:8})});
  });
  await painted();
  for(const source of [false,true]) {
    if(source) await click('#writing-tools [data-view=edit]');
    await painted();
    const before=await readingLine();
    assert.ok(before.line>100 && before.folded.length>0);
    assert.equal(before.source,source);
    await check(full,'full writing view with section hash');
    const after=await readingLine();
    assert.deepEqual({...after,offset:0},{...before,offset:0},JSON.stringify({before,after}));
    assert.ok(Math.abs(after.offset-before.offset)<3,JSON.stringify({before,after}));
    assert.ok(Math.abs(await p.evaluate(()=>scrollY)-y)<4,'underlying article must not return to its old hash');
    assert.equal(await p.inputValue('#writing-text'),long);
  }
  await click('#writing-done');await painted();
  const preview=p.locator('#writing-preview');
  const top=await preview.evaluate(el=>{el.scrollTop=3300;return el.scrollTop;});
  await click('#switch-paper');
  await p.waitForFunction(()=>document.querySelectorAll('.folder-toggle').length>1);
  await p.locator('.folder-toggle[aria-expanded=false]').first().click();
  const opened=()=>p.locator('.folder-toggle[aria-expanded=true] span').allTextContents();
  const before=await opened();
  const text=long+'## 外部更新\n\n新增内容。\n';
  fs.writeFileSync(file,text);
  await check({...full,library:true},'preview after external change');
  assert.ok(await preview.isVisible());
  assert.equal(await p.inputValue('#writing-text'),text);
  assert.ok((await preview.textContent()).includes('外部更新'));
  assert.ok(top>1000 && Math.abs(await preview.evaluate(el=>el.scrollTop)-top)<3);
  assert.deepEqual((await opened()).sort(),before.sort());
  assert.equal(fs.readFileSync(file,'utf8'),text);
  const other=await context.newPage();
  await load(other,rootFile+'#part-jacobian');
  assert.ok(await other.locator('#notebook').isHidden());
  await other.close();
  await click('#menu');
  await click('#notebook-expand');
  await click('#tab-notes');
  await check({...closed,pane:'tab-notes',left:false,library:true},'collapsed rail and split annotations');
  await click('#notebook-close');
  await check({...closed,left:false,library:true},'closed right pane');
  await click('#open-notes');await ready();
  assert.ok(await p.locator('#writing-panel').isVisible());
  await click('#tab-guide');
  await click('#notebook-expand');
  await click('#guide-all');
  await painted();
  const guide=p.locator('#guide-list');
  const pos=await guide.evaluate(el=>{el.scrollTop=2200;return el.scrollTop;});
  const count=await guide.locator('details[open]').count();
  await check({...full,pane:'tab-guide',left:false,library:true},'full guide');
  assert.equal(await guide.locator('details[open]').count(),count);
  assert.ok(count>2 && pos>1000 && Math.abs(await guide.evaluate(el=>el.scrollTop)-pos)<3);
  await click('#menu');await click('#tab-contents');await p.locator('#contents a').nth(2).click();
  assert.ok(!(await state()).full);
  console.log('PASS file reload: full, split and closed panes, hash, article, folded Markdown, source, live, preview, fresh disk text, rail folders, annotations, guide and new tab');

  await p.setViewportSize({width:390,height:785});
  await load(p,http);await saved(p);
  assert.deepEqual(await state(),{...closed,left:false});
  await click('#open-notes');await ready();await click('#notebook-expand');
  fs.writeFileSync(file,'# 这次是短笔记\n');
  await check({...full,left:false},'narrow loopback writing');
  assert.equal(await p.inputValue('#writing-text'),'# 这次是短笔记\n');
  await click('#menu');
  await check(full,'narrow navigation drawer');
  await click('#rail-close');
  await click('#notebook-expand');
  await check({...full,left:false,full:false},'narrow bottom pane');
  console.log('PASS HTTP reload: updated and shortened note, narrow full and split layout, navigation drawer');
  await p.setViewportSize({width:1450,height:850});
  for(const dir of dirs.filter(d=>d!==root)) {
    await load(p,pathToFileURL(path.join(dir,'index.html')).href);
    assert.deepEqual(await state(),closed);
    await click('#open-notes');await ready();
    await click('#notebook-expand');
    await check(full,path.basename(dir));
  }
  await context.close();
  assert.deepEqual(errors,[]);
  console.log('PASS full note reload across',dirs.length,'readers');
};
