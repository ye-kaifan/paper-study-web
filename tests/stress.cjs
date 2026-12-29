'use strict';
// Use reader.cjs's isolated services. Replay the same sequence on both origins.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
module.exports=async({browser,root,dirs,load,saved})=>{
  const p=await browser.newPage({viewport:{width:1350,height:850}});
  p.setDefaultTimeout(7000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
    window.copies=[];
    navigator.clipboard.writeText=async s=>copies.push(s);
  });
  let seed=13763;
  const rand=n=>(seed=seed*16807%2147483647)%n;
  const click=(selector,options)=>p.locator(selector).first().click(options);
  const copy=async(item,target)=>{
    await item.click({button:'right'});
    await click('#writing-copy');
    await p.waitForFunction(()=>copies.length>0);
    assert.equal(await p.evaluate(()=>copies.shift()),target,item.toString());
  };
  const openNote=async()=>{
    await click('#open-notes');
    await p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
  };
  for(const dir of dirs) {
    const config=JSON.parse(fs.readFileSync(path.join(dir,'data/connection.js'),'utf8').split('=')[1].split(';')[0]);
    const images=path.join(dir,'images');
    const pdf=fs.realpathSync(path.join(dir,'source.pdf'));
    const printDir=path.join(dir,'assets/print');
    const print=path.join(printDir,fs.readdirSync(printDir).find(s=>s.endsWith('.pdf')));
    const note=path.join(dir,'data/论文笔记.md'),annotations=path.join(dir,'data/读书笔记.md');
    for(const url of [pathToFileURL(path.join(dir,'index.html')).href,'http://127.0.0.1:'+config.port+'/']){
      await load(p,url);
      await saved(p);
      assert.ok(await p.evaluate(()=>Array.isArray(window.copies)));
      await openNote();
      const text='笔记 '+path.basename(dir)+' 版本 '+rand(9000)+' $P(T)$，检验。';
      await p.locator('#writing-body .cm-content').focus();
      await p.keyboard.press('ControlOrMeta+a');
      await p.keyboard.insertText(text);
      await copy(p.locator('#tab-writing'),note);
      assert.equal(fs.readFileSync(note,'utf8'),text);
      await click('#tab-notes');
      await click('#new-note');
      const marker='注释'+rand(100000);
      await p.keyboard.insertText(marker+'\n\n公式 $Z$');
      await click('.ink-draft button[title^="完成"]');
      await p.locator('.ink-draft').waitFor({state:'hidden'});
      await saved(p);
      await copy(p.locator('#nb-file'),annotations);
      assert.ok(fs.readFileSync(annotations,'utf8').includes(marker));
      await click('#notebook-close');
      for(const mode of ['en','zh','parallel']){
        const button=p.locator('.modes [data-mode="'+mode+'"]');
        if(!await button.isVisible() && mode!=='en')continue;
        if(await button.isVisible())await button.click();
        await click('#theme');
        const figures=p.locator('#article [data-fig] img:visible');
        const count=await figures.count();
        if(count){
          const img=figures.nth(rand(count));
          const expected=path.join(images,decodeURIComponent(path.basename(await img.getAttribute('src'))));
          assert.ok(fs.existsSync(expected));
          assert.doesNotMatch(await img.evaluate(el=>getComputedStyle(el).filter),/invert/);
          await copy(img,expected);
          await img.click();
          await copy(p.locator('#panel .enlarge'),expected);
          await p.keyboard.press('Escape');
        }
        if(rand(2))await copy(p.locator('#open-pdf'),pdf);
        else await copy(p.locator('#export-pdf'),print);
      }
      await click('#switch-paper');
      const selected=p.locator('#paper-entries .paper-entry[aria-current]');
      await selected.waitFor();
      for(let k=0;k<3;k++){
        await selected.click({button:'right'});
        await p.keyboard.press('Escape');
        const pin='.library-row:has(.paper-entry[aria-current]) .library-pin';
        await click(pin);
        await click(pin);
      }
      await click('#tab-contents');
      await p.setViewportSize({width:375,height:620});
      const overflow=await p.evaluate(()=>[...document.querySelectorAll('.bar .actions button,.bar .actions a')]
        .filter(n=>n.offsetWidth&&(n.getBoundingClientRect().left<0||n.getBoundingClientRect().right>innerWidth+1))
        .map(n=>n.id));
      assert.deepEqual(overflow,[]);
      await openNote();
      assert.equal(await p.inputValue('#writing-text'),text);
      await copy(p.locator('#tab-notes'),annotations);
      await click('#notebook-close');
      await p.setViewportSize({width:1360+rand(240),height:805+rand(160)});
    }
    console.log('PASS file and HTTP, editing, images, pin toggles and compact menus:',path.basename(dir));
  }
  // Compare with the input stream, not merely the saved editor value. Lines
  // outside the viewport must survive further input and decoration changes.
  await load(p,pathToFileURL(path.join(root,'index.html')).href);
  await saved(p);
  await openNote();
  await p.locator('#writing-body .cm-content').focus();
  await p.keyboard.press('ControlOrMeta+a');
  let expected='开头。';
  await p.keyboard.insertText(expected);
  for(let k=0;k<180;k++){
    const line='\n\n第'+k+'段 **公式** 和 $x_{'+k+'}$ [链接](https://example.org/a#'+k+')';
    await p.keyboard.insertText(line);
    expected+=line;
    if(k%4===0)await click('#writing-tools [data-view=edit]');
    if(k%7===0)await p.keyboard.press('ControlOrMeta+s');
  }
  await p.keyboard.press('ControlOrMeta+s');
  await p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
  assert.equal(await p.inputValue('#writing-text'),expected);
  assert.equal(fs.readFileSync(path.join(root,'data/论文笔记.md'),'utf8'),expected);
  await load(p);
  await saved(p);
  await p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
  assert.ok(await p.locator('#writing-panel').isVisible());
  assert.equal(await p.inputValue('#writing-text'),expected);
  console.log('PASS 180 Markdown paragraphs with mode toggles, disk save and reload');
  await p.close();
  assert.deepEqual(errors,[]);
};
