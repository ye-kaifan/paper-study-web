'use strict';
// Uses reader.cjs's disposable library. Do not depend on OS scrollbar visibility:
// a hidden vertical scrollbar can still trap the wheel or clip a subscript.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {pathToFileURL}=require('node:url');

module.exports=async({browser,root,dirs,load,saved})=>{
  const page=await browser.newPage({viewport:{width:1480,height:960},deviceScaleFactor:2});
  const errors=[];
  page.setDefaultTimeout(9500);
  page.on('pageerror',error=>errors.push(error.message));
  const latex=[
    '\\frac{d^n}{dJ^n}e^{JX}=X^n e^{JX}.',
    '\\begin{aligned} F(0)&=1,\\\\ \\left.\\frac{dF}{dJ}\\right|_0&=2,\\\\ \\left.\\frac{d^2F}{dJ^2}\\right|_0&=5.\\end{aligned}',
    's='+Array(48).fill('x_i^2').join('+')
  ];
  const sample=latex.map(x=>'$$\n'+x+'\n$$').join('\n\n')+'\n\n尾段';
  async function measure(selector,expected) {
    const dimensions=await page.locator(selector).evaluateAll(async list=>{
      await document.fonts.ready;
      return list.filter(el=>el.clientHeight>0).map(el=>{
        const {overflowX,overflowY}=getComputedStyle(el);
        const wide=el.scrollWidth>el.clientWidth+1;
        const hiddenHeight=el.scrollHeight-el.clientHeight;
        el.scrollTop=100;el.scrollLeft=100;
        const result={wide,hiddenHeight,overflowX,overflowY,x:el.scrollLeft,y:el.scrollTop};
        el.scrollLeft=el.scrollTop=0;
        return result;
      });
    });
    if(expected) assert.deepEqual(dimensions.map(v=>v.wide),expected,selector);
    for(const item of dimensions) {
      assert.equal(item.hiddenHeight,0,selector+' '+JSON.stringify(item));
      assert.equal(item.y,0);
      assert.equal(item.overflowY,'hidden');
      assert.equal(item.overflowX,'auto');
      if(item.wide) assert.ok(item.x>0);
    }
  }
  for(const dir of dirs) {
    const url=pathToFileURL(path.join(dir,'index.html')).href;
    await load(page,url);await saved(page);
    await measure('#article .formula');
    await page.click('#open-notes');
    const cm=page.locator('#writing-body .cm-content');
    await cm.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText(sample);
    const rendered='#writing-body .cm-line>.math-block';
    await page.locator(rendered).first().waitFor();
    await measure(rendered,[false,false,true]);
    if(dir===root) {
      await page.click('#theme');
      await page.click('#notebook-expand');
      await measure(rendered,[false,false,true]);
      await page.locator(rendered).nth(1).click();
      await measure('#writing-body .math-preview',[false]);
      await page.keyboard.press('Escape');
      await page.locator(rendered).last().click();
      await measure('#writing-body .math-preview',[true]);
      await page.keyboard.press('Escape');
      await page.click('#writing-done');
      await measure('#writing-preview .math-block',[false,false,true]);
      await page.click('#writing-done');
      assert.equal(await page.inputValue('#writing-text'),sample);
      await page.click('#notebook-expand');
      await page.setViewportSize({width:375,height:760});
      await measure(rendered,[false,false,true]);
      await page.setViewportSize({width:1480,height:960});
      await page.click('#tab-notes');
      await page.click('#new-note');
      await page.locator('.ink-draft .cm-content').focus();
      await page.keyboard.insertText(sample);
      await measure('.ink-draft .cm-line>.math-block',[false,false,true]);
      assert.ok(await page.locator('.ink-draft .cm-scroller').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.locator('.ink-draft [data-view="preview"]').click();
      await measure('.ink-draft .nb-preview .math-block',[false,false,true]);
      await page.locator('.ink-draft button[title^="完成"]').click();
      await page.locator('.ink-draft').waitFor({state:'hidden'});
      await saved(page);
    }
    await page.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
    assert.equal(fs.readFileSync(path.join(dir,'data','论文笔记.md'),'utf8'),sample);
  }
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('PASS formula heights and horizontal scrolling in '+dirs.length+' readers, full, narrow, preview, live math, annotations and disk');
};
