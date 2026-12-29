'use strict';
// Only invoked on reader.cjs's temporary copy, after all original fixtures.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
module.exports=async({browser,root,load,saved})=>{
  const p=await browser.newPage({viewport:{width:1500,height:920}});
  p.setDefaultTimeout(7000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  const url=pathToFileURL(path.join(root,'index.html')).href;
  const file=path.join(root,'data/论文笔记.md');
  const cfg=path.join(root,'data/connection.js');
  const menu=p.locator('#writing-file-menu');
  const button=s=>p.locator(s).first();
  const right=async s=>{await button(s).click({button:'right'});await menu.waitFor();};
  const copy=async s=>{await right(s);await p.click('#writing-copy');};
  const surface=button('#writing-body .cm-content');
  const written=()=>p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
  const edit=async s=>{await surface.focus();await p.keyboard.press('ControlOrMeta+a');await p.keyboard.insertText(s);};
  const writes=()=>p.evaluate(()=>window.copies);
  await p.addInitScript(()=>{
    window.copies=[];
    navigator.clipboard.writeText=async text=>window.copies.push(text);
  });
  await load(p,url);await saved(p);
  await p.evaluate(()=>{
    const orig=window.fetch;
    window.fetch=async(...args)=>{
      const reply=await orig(...args);
      if(JSON.parse(args[1]?.body||'{}').fileAction?.kind==='pdf'){
        await new Promise(resolve=>{window.unblock=resolve;});
        window.returned=true;
      }
      return reply;
    };
    window.restoreFetch=()=>{window.fetch=orig;};
  });
  await copy('#open-pdf');await p.waitForFunction(()=>window.unblock);
  await copy('#export-pdf');await p.waitForFunction(()=>copies.length===1);
  await p.evaluate(()=>window.unblock());
  await p.waitForFunction(()=>window.returned);
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.deepEqual(await writes(),[path.join(root,'assets/print/温度缩放与注意力-中英对照.pdf')]);
  await p.evaluate(()=>{window.returned=false;window.unblock=null;copies.length=0;});
  await copy('#open-pdf');await p.waitForFunction(()=>window.unblock);
  await p.click('#clip-open');await p.fill('#draft-text','复制刚输入的提问');
  await p.click('#draft-copy');
  await p.evaluate(()=>{window.unblock();window.restoreFetch();});
  await p.waitForFunction(()=>window.returned);
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert.deepEqual(await writes(),['复制刚输入的提问']);
  await p.keyboard.press('Escape');
  await p.click('#switch-paper');
  await p.locator('#paper-entries .paper-entry[aria-current]').waitFor();
  await p.setViewportSize({width:890,height:195});
  // The first sorted folder may be collapsed. Exercise the current paper's menu.
  const current='.paper-entry[aria-current=page]';
  if(!await button(current).isVisible()) await p.click('#menu');
  await right(current);
  for(const key of ['End','ArrowDown','ArrowUp','Home','ArrowDown','End']){
    await p.keyboard.press(key);
    assert.ok(await menu.evaluate(el=>{
      const box=el.getBoundingClientRect(),item=document.activeElement.getBoundingClientRect();
      return el.contains(document.activeElement)&&item.top>=box.top&&item.bottom<=box.bottom&&box.bottom<=innerHeight;
    }),key);
  }
  await p.keyboard.press('Escape');
  await p.setViewportSize({width:1500,height:920});
  await p.click('#tab-contents');
  await p.click('#open-notes');await surface.waitFor();await written();
  await edit('第一稿');await written();
  fs.writeFileSync(file,'另一窗口的内容');
  await edit('本窗口的末稿');
  await copy('#tab-writing');
  await p.waitForFunction(()=>copies.length===2);
  const conflict=(await writes())[1];
  assert.match(path.basename(conflict),/^conflict-paper-note-.*\.md$/);
  assert.equal(fs.readFileSync(conflict,'utf8'),'本窗口的末稿');
  assert.equal(fs.readFileSync(file,'utf8'),'另一窗口的内容');
  await p.click('#writing-message button');await written();
  assert.equal(await p.inputValue('#writing-text'),'另一窗口的内容');
  console.log('PASS newest path wins, keyboard in short windows, copy during a note conflict');

  const cdp=await p.context().newCDPSession(p);
  await surface.focus();await p.keyboard.press('ControlOrMeta+a');
  await cdp.send('Input.imeSetComposition',{text:'w',selectionStart:1,selectionEnd:1});
  await cdp.send('Input.insertText',{text:'我的长笔记'});
  const lines=Array.from({length:60},(_,i)=>'\n第 '+i+' 行 $x_{'+i+'}$');
  for(const line of lines)await p.keyboard.insertText(line);
  await p.keyboard.press('ControlOrMeta+s');await written();
  const expected='我的长笔记'+lines.join('');
  assert.equal(await p.inputValue('#writing-text'),expected);
  assert.equal(fs.readFileSync(file,'utf8'),expected);
  await p.click('#notebook-close');
  await p.click('#clip-open');
  for(let i=0;i<35;i++)await p.fill('#draft-text','提问草稿 '+i);
  await saved(p);await load(p);await saved(p);
  await p.click('#clip-open');
  assert.equal(await p.inputValue('#draft-text'),'提问草稿 34');
  await load(p);await saved(p);
  await p.click('#open-notes');await surface.waitFor();await written();
  assert.equal(await p.inputValue('#writing-text'),expected);
  console.log('PASS IME commit, 60 formula edits and 35 draft edits persisted after reload');

  // The app started with a stale connection. Restore the original link after
  // the failed requests and try a file command without reloading the page.
  const original=fs.readFileSync(cfg,'utf8');
  try {
    fs.writeFileSync(cfg,original.replace(/"port":\s*\d+/,'"port":1'));
    await load(p);
  } finally {fs.writeFileSync(cfg,original);}
  await copy('#open-pdf');await p.waitForFunction(()=>copies.length===1);
  assert.match((await writes())[0],/source\.pdf$/);
  await p.close();
  assert.deepEqual(errors,[]);
  console.log('PASS file lookup after local service reconnection without page reload');
};
