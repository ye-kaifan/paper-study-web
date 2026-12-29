'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
module.exports=async({browser,dirs,load,saved})=>{
  const p=await browser.newPage({viewport:{width:1360,height:875}});
  p.setDefaultTimeout(10000);
  const errors=[];
  p.on('pageerror',e=>{errors.push(e.message);console.error(e.stack);});
  const written=()=>p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
  const open=async url=>{await load(p,url);await saved(p);await p.click('#open-notes');await written();};
  let total=0;
  for(const dir of dirs){
    const link=fs.readFileSync(path.join(dir,'data','connection.js'),'utf8');
    const {port}=JSON.parse(link.split('=')[1].split(';')[0]);
    const file=path.join(dir,'data','论文笔记.md');
    for(const url of [pathToFileURL(path.join(dir,'index.html')).href,'http://127.0.0.1:'+port+'/']) {
      await open(url);
      const marker='回读 '+path.basename(dir)+' '+total;
      const text='## '+marker+'\n\n正文 $x^2$ 与 **说明**、==结果==。[^1]\n\n[^1]: 提示。\n\n'+
        '> | 标记 | 读数 |\n> | --- | ---: |\n> | A | 2 |\n> | B | 10 |\n\n~~~python\nx = 1\n~~~\n\n'+
        '$$x=2\\label{a}$$\n\n$\\eqref{a}$ 和 $\\dv{x}{t}$\n\n结尾';
      const cm=p.locator('#writing-body .cm-content').first();
      await cm.focus();
      await p.keyboard.press('ControlOrMeta+a');
      await p.keyboard.insertText(text);
      // Different document changes must be independently observable on disk.
      await written();assert.equal(fs.readFileSync(file,'utf8'),text);
      const iterations=await cm.evaluate(el=>{
        const v=ReaderCM.EditorView.findFromDOM(el),surface=v.dom.closest('.note-surface');
        const source=v.state.doc.toString(),at=source.indexOf('正文');
        let n=0;
        for(let k=0;k<5;k++) for(const type of ['bold','italic','code','strike','yellow','green','inline']) {
          v.dispatch({selection:{anchor:at,head:at+2}});
          surface.format(type);surface.format(type);
          if(v.state.doc.toString()!==source) throw Error('format roundtrip '+type);
          n+=2;
        }
        for(let k=0;k<8;k++) {
          noteCommands.foldAll(v,true);noteCommands.foldAll(v,false);
          if(v.state.doc.toString()!==source) throw Error('fold changed text');
          n+=2;
        }
        return n;
      });
      total+=iterations;
      for(const type of ['edit','preview','preview']) await p.click('#writing-tools [data-view='+type+']');
      assert.equal(await p.inputValue('#writing-text'),text);
      await p.locator('#writing-body .note-table td').first().click();
      await p.keyboard.press('ControlOrMeta+a');
      await p.keyboard.insertText('甲\t-5\n乙\t23');
      const expected=text.replace('A | 2','甲 | -5').replace('B | 10','乙 | 23');
      assert.equal(await p.inputValue('#writing-text'),expected);
      await written();assert.equal(fs.readFileSync(file,'utf8'),expected);
      await p.setViewportSize({width:355,height:750});
      await p.click('#writing-find');
      for(const id of ['#writing-find','#writing-headings','#writing-done','#writing-pdf','#writing-download','#writing-tools [data-format=image]','#note-find [data-find=replace]']) {
        const rect=await p.locator(id).boundingBox();
        assert.ok(rect&&rect.x>=-1&&rect.x+rect.width<=356,id+' off screen: '+JSON.stringify(rect));
      }
      await p.click('#note-find [data-find=close]');
      await p.setViewportSize({width:1380,height:875});
      await open(url);
      assert.equal(await p.inputValue('#writing-text'),expected);
      assert.equal(await cm.locator('.note-jax svg').count(),1);
      assert.equal(await cm.locator('.math-warning').count(),0);
      assert.equal(await cm.locator('.note-table tr').count(),3);
      assert.deepEqual(errors,[]);
    }
    console.log('PASS paired formatting, fold cycles, narrow controls, quoted TSV and disk across both origins:',path.basename(dir));
  }
  console.log('PASS',total,'editor actions on',dirs.length,'readers');
  await p.close();
};
