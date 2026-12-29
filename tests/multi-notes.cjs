'use strict';
// reader.cjs supplies isolated folders, a fresh profile, and stubbed app launches.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');

module.exports=async({browser,root,dirs,load,saved,revealNote})=>{
  const ctx=await browser.newContext({viewport:{width:1360,height:830}});
  const p=await ctx.newPage(),errors=[];
  p.setDefaultTimeout(10000);
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
  p.on('dialog',d=>d.accept());
  await p.addInitScript(()=>{navigator.clipboard.writeText=async s=>window.copied=s;});
  const main='论文笔记.md',board='论文笔记-板书.md',file=dir=>pathToFileURL(path.join(dir,'index.html')).href;
  const http=dir=>'http://127.0.0.1:'+JSON.parse(fs.readFileSync(path.join(dir,'data/connection.js'),'utf8').split('=')[1].split(';')[0]).port+'/';
  const read=(dir,name)=>fs.readFileSync(path.join(dir,'data',name),'utf8');
  const text=()=>p.inputValue('#writing-text');
  const ready=name=>p.waitForFunction(name=>!document.querySelector('#writing-panel').inert &&
    document.querySelector('#writing-select').value===name &&
    document.querySelector('#writing-status').textContent==='已保存到项目',name);
  const go=async(url,name=main)=>{
    await load(p,url);await saved(p);
    if(await p.isHidden('#writing-panel')) await p.click('#open-notes');
    await ready(name);
  };
  const select=async name=>{await p.selectOption('#writing-select',name);await ready(name);};
  const write=async value=>{
    await p.locator('#writing-body .cm-content').first().focus();
    await p.keyboard.press('ControlOrMeta+a');
    await p.keyboard.insertText(value);
    assert.equal(await text(),value);
  };
  const create=async label=>{
    await p.click('#writing-new');
    await p.fill('#writing-name',label);
    await p.press('#writing-name','Enter');
    await ready('论文笔记-'+label+'.md');
    assert.equal(await text(),'');
  };
  const options=()=>p.locator('#writing-select option').evaluateAll(elements=>elements.map(el=>el.value));
  let rootLinked;
  for(const dir of [root,...dirs.filter(d=>d!==root)]) {
    const data=path.join(dir,'data'),orig='原笔记 '+path.basename(dir);
    fs.writeFileSync(path.join(data,main),orig);
    fs.writeFileSync(path.join(data,board),'');
    fs.writeFileSync(path.join(data,'其他.md'),'outside');
    const linked=require('./symlink.cjs')('其他.md',path.join(data,'论文笔记-链接.md'));
    if(dir===root) rootLinked=linked;
    await go(file(dir));
    assert.deepEqual(await options(),[main,board]);
    const annotations=read(dir,'读书笔记.md');
    await select(board);
    assert.equal(await text(),'');
    await write('板书 '+orig);
    await select(main); // Flush before the automatic save timer fires.
    assert.equal(read(dir,board),'板书 '+orig);
    assert.equal(await text(),orig);
    await create('推导');
    const named='论文笔记-推导.md';
    assert.equal(read(dir,named),'');
    await write('推导 '+orig);await ready(named);
    assert.equal(read(dir,named),'推导 '+orig);
    await load(p);await ready(named);
    assert.equal(await text(),'推导 '+orig);
    if(dir===root && process.env.READER_ARTIFACTS)
      await p.locator('#notebook').screenshot({path:path.join(process.env.READER_ARTIFACTS,'multiple.png')});
    await go(http(dir));
    assert.deepEqual((await options()).sort(),[main,board,named].sort());
    await select(named);
    assert.equal(await text(),'推导 '+orig);
    await create('演算');
    await write('另一份 '+orig);
    await select(board);
    assert.equal(await text(),'板书 '+orig);
    assert.equal(read(dir,'论文笔记-演算.md'),'另一份 '+orig);
    assert.equal(read(dir,main),orig);
    assert.equal(read(dir,'读书笔记.md'),annotations);
    assert.deepEqual(errors,[]);
    console.log('PASS separate files, immediate switch, reload and both origins:',path.basename(dir));
  }
  await go(http(root),board);
  const data=path.join(root,'data'),boardText=read(root,board),original=read(root,main);
  const other=await ctx.newPage();
  other.setDefaultTimeout(10000);
  await load(other,http(root));await saved(other);
  await other.click('#open-notes');
  const otherReady=()=>other.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
  await otherReady();
  assert.equal(await other.inputValue('#writing-select'),board);
  await select(main);
  await load(other);await otherReady();
  assert.equal(await other.inputValue('#writing-select'),board);
  assert.equal(await other.inputValue('#writing-text'),boardText);
  await other.close();
  await select(board);
  console.log('PASS two tabs retain independent selections across reload');
  await p.click('#writing-new');
  await p.fill('#writing-name','../越界');
  await p.press('#writing-name','Enter');
  await p.locator('#writing-create .warning').waitFor();
  await p.fill('#writing-name','板书');
  await p.press('#writing-name','Enter');
  await p.locator('#writing-create .warning').filter({hasText:'同名'}).waitFor();
  await p.press('#writing-name','Escape');
  assert.equal(read(root,board),boardText);
  await write('新板书');await ready(board);
  await p.click('#writing-more');await p.click('#writing-versions');
  const history=p.locator('#note-history');
  await history.locator('ins').first().waitFor();
  await history.locator('[data-version]').click();
  assert.equal(await history.locator('pre').innerText(),boardText);
  await history.locator('[data-restore]').click();await history.waitFor({state:'hidden'});await ready(board);
  assert.equal(read(root,board),boardText);
  await select(main);await p.click('#writing-more');await p.click('#writing-versions');
  await history.getByText('暂无历史版本').waitFor();
  await history.locator('[data-close]').click();
  await select(board);
  await revealNote(p,root,'#writing-path',board);
  await p.click('#writing-path');
  await p.waitForFunction(name=>window.copied===name,path.join(data,board));
  const download=p.waitForEvent('download');await p.click('#writing-download');
  assert.ok((await download).suggestedFilename().endsWith(board));
  await p.locator('p.en[data-passage]').first().evaluate(el=>getSelection().selectAllChildren(el));
  await p.click('#cite-note');await ready(board);
  assert.match(read(root,board),/\]\(\.\.\/index\.html#/);
  assert.equal(read(root,main),original);
  console.log('PASS duplicate rejection, history isolation, restore, Finder, clipboard, Markdown and citation');

  let offline=true;
  await p.route('**/reading',route=>offline&&route.request().postDataJSON()?.document?
    route.abort('connectionfailed'):route.continue());
  await write('板书离线修改');
  await p.selectOption('#writing-select',main);
  await p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='仅暂存于浏览器');
  assert.equal(await p.inputValue('#writing-select'),board);
  assert.equal(await text(),'板书离线修改');
  assert.equal(read(root,main),original);
  offline=false;
  await load(p);await ready(board);
  assert.equal(read(root,board),'板书离线修改');
  fs.writeFileSync(path.join(data,board),'外部保存的板书');
  await write('网页保存的板书');
  await p.selectOption('#writing-select',main);
  await p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已另存副本');
  assert.equal(read(root,board),'外部保存的板书');
  assert.equal(fs.readFileSync(await p.getAttribute('#writing-path','data-path'),'utf8'),'网页保存的板书');
  await select(main);await select(board);
  assert.equal(await text(),'外部保存的板书');
  assert.equal(read(root,main),original);
  const invalid=['读书笔记.md','../论文笔记.md','其他.md','论文笔记-x/y.md'];
  if(rootLinked) invalid.push('论文笔记-链接.md');
  const denied=await p.evaluate(async names=>{
    const result=[];
    for(const name of names) {
      const response=await fetch('/reading',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({paper:paper.id,version:paper.version,document:{name,create:true}})});
      result.push(response.status);
    }
    return result;
  },invalid);
  assert.deepEqual(denied,invalid.map(()=>400));
  await p.setViewportSize({width:355,height:740});
  const long='超长标题'.repeat(14);
  await create(long);
  for(const selector of ['#writing-select','#writing-new','#writing-path','#writing-download','#writing-more','#writing-status']) {
    const rect=await p.locator(selector).boundingBox();
    assert.ok(rect&&rect.x>=0&&rect.width>0&&rect.x+rect.width<=356,selector+' '+JSON.stringify(rect));
  }
  if(process.env.READER_ARTIFACTS) {
    await p.screenshot({path:path.join(process.env.READER_ARTIFACTS,'narrow.png')});
    await p.click('#writing-new');await p.fill('#writing-name','课堂练习');
    await p.screenshot({path:path.join(process.env.READER_ARTIFACTS,'new.png')});
  }
  assert.deepEqual(errors,[]);
  await ctx.close();
  console.log('PASS offline switch guard, recovery, external conflict, filename restrictions and narrow layout');
};
