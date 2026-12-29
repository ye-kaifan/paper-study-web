'use strict';
// Serve a Pages-like URL entirely from the public demo. Never contact a host.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {chromium}=require('playwright');

async function preview(browser) {
  const root=path.resolve(__dirname,'../examples/demo-paper');
  const origin='https://example.invalid/paper-study-web/examples/demo-paper/';
  const page=await browser.newPage({viewport:{width:1440,height:940}});
  const errors=[];
  page.setDefaultTimeout(8000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    const url=route.request().url();
    const rel=decodeURIComponent(url.slice(origin.length).split('?')[0])||'index.html';
    const file=path.resolve(root,rel);
    if(!url.startsWith(origin)||!file.startsWith(root+path.sep)||rel.startsWith('data/')||
       !fs.existsSync(file)||route.request().method()!=='GET') {
      errors.push(url);
      return route.abort();
    }
    return route.fulfill({path:file});
  });
  await page.goto(origin);
  await page.waitForFunction(()=>document.documentElement.dataset.ready==='true' && !document.querySelector('#clip-open').disabled);
  assert.equal(await page.locator('#project-status').innerText(),'仅暂存于浏览器');
  assert.equal(await page.locator('#article section').count(),6);
  assert.equal(await page.locator('#article .display').count(),4);
  assert.equal(await page.locator('#article figure img').count(),2);
  assert.equal(await page.locator('#article figure img').first().evaluate(el=>el.naturalWidth>1200),true);
  assert.equal(await page.locator('.katex-error').count(),0);
  const result=await page.evaluate(()=>{
    const {fromURL,basename,matchesRoot,shortcut}=readerPaths;
    const paper=new URL('file:///C:/Reading%20room/%E7%AC%94%E8%AE%B0/index.html?test#page');
    const root='C:\\Reading room\\笔记';
    return [fromURL(new URL('source.pdf',paper)),matchesRoot(paper,root),matchesRoot(paper,root+'2'),
      basename(root+'\\data\\论文笔记-推导.md'),fromURL(new URL('file:///tmp/a%20b/index.html')),
      fromURL(new URL('file:///C:/outside%5Cindex.html')),fromURL(new URL('file://server/share/index.html')),
      /^(⌘ K|Ctrl\+K)$/.test(shortcut('K',true))];
  });
  assert.deepEqual(result,['C:\\Reading room\\笔记\\source.pdf',true,false,'论文笔记-推导.md',
    '/tmp/a b/index.html','','\\\\server\\share\\index.html',true]);
  await page.locator('.guide-marker[aria-controls="note-plot"]').click();
  const slider=page.locator('#note-plot input[type=range]');
  await slider.waitFor();
  assert.match(await page.locator('#note-plot output').innerText(),/τ = 0\.65/);
  await slider.press('ArrowRight');
  assert.match(await page.locator('#note-plot output').innerText(),/τ = 0\.70/);
  await slider.press('ArrowLeft');
  await page.evaluate(async()=>{await document.fonts.ready;window.scrollTo(0,document.getElementById('sec-regimes').getBoundingClientRect().top+scrollY-72);});
  await page.mouse.move(0,0);
  if(process.env.READER_PREVIEW) {
    await page.evaluate(()=>{document.activeElement.blur();});
    await page.screenshot({path:process.env.READER_PREVIEW,animations:'disabled'});
  }
  await page.locator('#tab-writing').click();
  await page.getByText('静态预览',{exact:true}).first().waitFor();
  assert.equal(await page.locator('#writing-new').isDisabled(),true);
  await page.setViewportSize({width:390,height:760});
  await page.locator('#notebook-close').click();
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS static preview, offline resources, slider, narrow screen and Windows paths');
}
module.exports=preview;
if(require.main===module) (async()=>{
  const executablePath=process.env.READER_CHROME;
  const channel=executablePath||fs.existsSync(chromium.executablePath()) ? undefined : 'chrome';
  const browser=await chromium.launch({channel,executablePath,headless:true});
  try {await preview(browser);} finally {await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
