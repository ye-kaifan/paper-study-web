'use strict';
// Called by reader.cjs with disposable readers and a recorded /usr/bin/open.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL,fileURLToPath}=require('node:url');
module.exports=async function({browser,root,dirs,load,saved}) {
  const p=await browser.newPage({viewport:{width:1510,height:910}});
  p.setDefaultTimeout(6000);
  const errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{
    navigator.clipboard.writeText=async s=>{window.copied=s;};
  });
  const menu=p.locator('#writing-file-menu');
  let dir;
  const visit=async(folder,http=false)=>{
    dir=folder;
    const config=JSON.parse(fs.readFileSync(path.join(dir,'data/connection.js'),'utf8').split('=')[1].split(';')[0]);
    await load(p,http?'http://127.0.0.1:'+config.port+'/':pathToFileURL(path.join(dir,'index.html')).href);
    await saved(p);
  };
  const native=async(selector,shiftKey=true)=>{
    const untouched=await p.locator(selector).first().evaluate((el,shiftKey)=>
      el.dispatchEvent(new MouseEvent('contextmenu',{button:2,bubbles:true,cancelable:true,shiftKey})),shiftKey);
    assert.ok(untouched,selector);
    assert.ok(!await menu.isVisible(),selector);
  };
  const check=async(selector,target,label='在访达中显示')=>{
    label=label.replace('访达',await p.evaluate(()=>readerPaths.manager));
    const url=p.url(),cmd=path.join(dir,'.test-open');
    fs.rmSync(cmd,{force:true});
    await p.evaluate(()=>{window.copied='';});
    await p.locator(selector).first().click({button:'right'});
    const box=await menu.boundingBox(),size=p.viewportSize();
    assert.ok(box && box.x>=0 && box.y>=0 && box.x+box.width<=size.width && box.y+box.height<=size.height,selector);
    const response=p.waitForResponse(r=>r.url().endsWith('/reading') && r.request().method()==='POST' &&
      !!r.request().postDataJSON()?.fileAction);
    await menu.getByRole('menuitem',{name:label,exact:true}).click();
    const r=await response;
    const result=(await r.json()).fileAction;
    assert.ok(r.ok(),selector+' '+JSON.stringify(result));
    if(label.startsWith('复制')) {
      assert.equal(result.path,target);
      await p.waitForFunction(()=>!!window.copied);
      assert.equal(await p.evaluate(()=>window.copied),target);
      assert.ok(!fs.existsSync(cmd));
    } else {
      assert.equal(result.status,'revealed',selector+' '+target);
      const args=fs.statSync(target).isDirectory()?[]:['-R'];
      assert.deepEqual(JSON.parse(fs.readFileSync(cmd,'utf8')),['/usr/bin/open',...args,target]);
    }
    assert.equal(p.url(),url);
    assert.ok(!await menu.isVisible());
    await native(selector);
  };
  const image=async selector=>fileURLToPath(await p.locator(selector).first().evaluate(el=>el.src));
  const namedPdf=folder=>fs.realpathSync(path.join(folder,'source.pdf'));
  const annotations=folder=>path.join(folder,'data/读书笔记.md');
  const entry=folder=>'[data-reference="'+((m)=>m.id+m.version)(JSON.parse(fs.readFileSync(path.join(folder,'paper.json'),'utf8')))+'"]';
  for(const folder of dirs) {
    await visit(folder);
    const material=path.dirname(namedPdf(folder));
    await check('#open-pdf',namedPdf(folder));
    await check('#export-pdf',path.join(folder,'assets/print',await p.locator('#export-pdf').getAttribute('download')));
    await check('#topic',material,'复制文件夹路径');
    await check('.front h1',material,'在访达中打开文件夹');
    const pic='#article [data-fig] img',png=await image(pic);
    await check('[data-index="figures"]',path.dirname(png),'在访达中打开文件夹');
    await check('[data-index="annotations"]',annotations(folder));
    await p.locator('#open-notes').click();
    await check('#tab-notes',annotations(folder),'复制文件路径');
    if(await p.locator('#tab-guide').isVisible()) {
      const manuscript=path.join(material,'body.txt');
      await check('#tab-guide',manuscript);
      await check('.quick [aria-controls="reader-guide"]',manuscript,'复制文件路径');
    }
    await p.locator('#tab-notes').click();
    await check('#nb-file',annotations(folder));
    await p.locator('#notebook-close').click();
    await check(pic,png);
    await p.locator(pic).first().click();
    await check('#panel .enlarge img',png,'复制文件路径');
    assert.ok(await p.locator('#panel').isVisible());
    await p.keyboard.press('Escape');
    await p.locator('[data-index="figures"]').click();
    await check('#panel .item img',png);
    await p.keyboard.press('Escape');
    await native('#article .pair',false);
    await native('#article .katex',false);
    await native('#writing-text',false);
    await native('#tab-writing');
    await native('#menu');
  }
  const nested=dirs.find(d=>path.basename(path.dirname(d))==='Filters' && path.basename(d).endsWith('filter-av1'));
  const sensor=dirs.find(d=>path.basename(d).endsWith('sensor-av1'));
  for(const [folder,peer] of [[root,sensor],[root,nested],[nested,root]]) {
    await visit(folder,folder===nested);
    await p.locator('#switch-paper').click();
    const row=entry(peer);
    await p.locator(row).waitFor({state:'attached'});
    if(!await p.locator(row).isVisible()) await p.locator('.paper-folder:has('+row+') .folder-toggle').click();
    const group='.paper-folder:has('+row+') .folder-toggle';
    const groupDir=path.dirname(peer);
    await check(group,groupDir,'在访达中打开文件夹');
    await check(group,groupDir,'复制文件夹路径');
    const pdf=namedPdf(peer),note=path.join(peer,'data/论文笔记.md');
    await check(row,pdf,'在访达中显示原文 PDF');
    await check(row,path.dirname(pdf),'打开文献目录');
    await check(row,note,'在访达中显示论文笔记');
    await check(row,pdf,'复制原文 PDF 路径');
    await check(row,path.dirname(pdf),'复制文献目录路径');
    await check(row,note,'复制论文笔记路径');
    assert.equal(await p.locator(entry(folder)).getAttribute('aria-current'),'page');
  }
  // Use the same-origin HTTP reader. Invalid targets may neither launch nor return a path.
  const cmd=path.join(dir,'.test-open');
  fs.rmSync(cmd,{force:true});
  const call=options=>p.evaluate(async options=>{
    const response=await fetch('/reading',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({paper:paper.id,version:paper.version,fileAction:{action:'show',...options}})});
    return response.ok?(await response.json()).fileAction:response.status;
  },options);
  for(const options of [{kind:'folder',key:'folder/../'},{kind:'pdf',key:'paper/unknown/v1'},
    {kind:'pdf',path:'/etc/passwd'},{kind:'image',image:'../test.png'},{kind:'source',key:'paper/softmax-temperature/v1'},
    {kind:'image',image:'unlisted.png'},{kind:'pdf',action:'delete'}]) {
    const result=await call(options);
    assert.ok(result===400 || result.status==='missing',JSON.stringify(options));
  }
  const src=path.join(dir,'body.txt'),save=src+'.save';
  fs.renameSync(src,save);
  try {
    assert.deepEqual(await call({kind:'source'}),{status:'missing'});
    if(require('./symlink.cjs')(path.join(root,'index.html'),src)) {
      assert.deepEqual(await call({kind:'source',action:'copy'}),{status:'missing'});
      assert.deepEqual(await call({kind:'source'}),{status:'missing'});
    }
  } finally {fs.rmSync(src,{force:true});fs.renameSync(save,src);}
  assert.ok(!fs.existsSync(cmd));
  await p.close();
  assert.deepEqual(errors,[]);
  console.log('PASS Finder targets, folder and cross-paper actions, modal images, native Shift bypass, missing files, traversal and symlinks');
};
