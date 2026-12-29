'use strict';
// Run inside reader.cjs's temporary library. Finder and Obsidian
// launches are recorded, never executed. No system clipboard writes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
module.exports=async({browser,root,dirs,load,saved})=>{
  const p=await browser.newPage({viewport:{width:1340,height:830}});
  p.setDefaultTimeout(5100);
  const errors=[];
  p.on('pageerror',e=>{console.error(e.stack);errors.push(e.message);});
  p.on('dialog',d=>d.accept());
  await p.addInitScript(()=>{
    window.copies=[];navigator.clipboard.writeText=async t=>copies.push(t);
    const open=window.open.bind(window);
    window.open=(...args)=>{
      const tab=open(...args);
      if(tab&&args[0]==='') tab.print=()=>{tab.requested=true;};
      return tab;
    };
  });
  const mod=process.platform==='darwin'?'Meta':'Control';
  const file=path.join(root,'data','论文笔记.md');
  const url=pathToFileURL(path.join(root,'index.html')).href;
  const go=async target=>{await load(p,target);await saved(p);await p.click('#open-notes');await written();};
  const key=s=>p.keyboard.press(s);
  const insert=s=>p.keyboard.insertText(s);
  const field=p.locator('#writing-text'),body=p.locator('#writing-body'),cm=body.locator('.note-surface > .cm-editor > .cm-scroller > .cm-content').first();
  const note=()=>field.inputValue();
  const select=(anchor,head=anchor)=>cm.evaluate((el,selection)=>{
    const v=ReaderCM.EditorView.findFromDOM(el);v.focus();v.dispatch({selection,scrollIntoView:true});
  },{anchor,head});
  const edit=async s=>{
    await select(0,(await note()).length);await insert(s);assert.equal(await note(),s);
  };
  const written=async()=>{
    await p.waitForFunction(()=>document.querySelector('#writing-status').textContent==='已保存到项目');
    assert.equal(fs.readFileSync(file,'utf8'),await note());
  };
  const menu=async(el,label)=>{
    await el.click({button:'right'});await p.locator('#writing-file-menu').getByText(label,{exact:true}).click();
  };
  const paste=(el,text='',html='')=>el.evaluate((node,{text,html})=>{
    const data=new DataTransfer();
    if(html)data.setData('text/html',html);
    if(text)data.setData('text/plain',text);
    node.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:data}));
  },{text,html});
  const errorsNone=()=>assert.deepEqual(errors,[]);
  await go(url);
  await p.click('#notebook-expand');
  await edit('推导');await select(0,2);await key(mod+'+b');assert.equal(await note(),'**推导**');
  await key(mod+'+b');assert.equal(await note(),'推导');
  await key(mod+'+i');assert.equal(await note(),'*推导*');
  await key(mod+'+i');assert.equal(await note(),'推导');
  await key(mod+'+k');assert.equal(await note(),'[推导](https://)');
  await insert('https://example.org');assert.equal(await note(),'[推导](https://example.org)');
  await edit('前缀');await key(mod+'+b');await insert('中文');assert.equal(await note(),'前缀**中文**');
  await edit('x');await select(0,1);await key('Control+m');assert.equal(await note(),'$x$');
  await key('Control+m');assert.equal(await note(),'x');
  await edit('$$\nx^2\n$$');await select(4);await p.click('[data-format=block]');assert.equal(await note(),'x^2');
  await edit('a ');await p.keyboard.type('(x)');assert.equal(await note(),'a (x)');
  await p.keyboard.type('[');await key('Backspace');assert.equal(await note(),'a (x)');
  for(const chars of ['$$x^2$$','==hello==','~~s~~','**hi**[a](b)','```python\nx=2\n```','* hello','***x***']) {
    await edit(' ');await select(0,1);await key('Backspace');
    await p.keyboard.type(chars);assert.equal(await note(),chars);
  }
  await edit('- 甲\n- 乙');await key('Tab');assert.match(await note(),/    - 乙/);
  await key('Shift+Tab');assert.equal(await note(),'- 甲\n- 乙');
  await key('Enter');await insert('丙');assert.equal(await note(),'- 甲\n- 乙\n- 丙');
  await edit('A');await paste(cm,'test','<h2>公式</h2><p><strong>结果</strong> 和 <a href="https://example.com/">说明</a></p><ol><li>第一步</li></ol><script>evil()</script>');
  assert.match(await note(),/## 公式[\s\S]*\*\*结果\*\*[\s\S]*\[说明\][\s\S]*1\. +第一步/);
  assert.ok(!(await note()).includes('evil'));
  await edit(' ');await select(0,1);
  await paste(cm,'x\ty\n3\t5');assert.equal(await note(),'| x | y |\n| --- | --- |\n| 3 | 5 |');
  await edit('推导');await select(0,2);await menu(cm,'绿色高亮');assert.match(await note(),/background-color: #95e4bc/);
  await select(0);await cm.locator('mark').waitFor();
  assert.ok(await cm.evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{shiftKey:true,cancelable:true,bubbles:true}))));
  errorsNone();console.log('PASS 05 07 08 10 11 18 23 format toggles, math, menus, pairing, lists, HTML and color');
  await edit('X X X');await select(0,1);await key(mod+'+d');await insert('α');assert.equal(await note(),'α α X');
  await select(0);const coords=await cm.evaluate(el=>{
    const {left,top}=ReaderCM.EditorView.findFromDOM(el).coordsAtPos(2);return [left+1,top+4];
  });
  await p.keyboard.down('Alt');await p.mouse.click(...coords);await p.keyboard.up('Alt');
  assert.equal(await cm.evaluate(el=>ReaderCM.EditorView.findFromDOM(el).state.selection.ranges.length),2);
  await insert('β');assert.equal(await note(),'βα βα X');
  await key('Escape');
  await edit('# A\n\n内容1\n\n## A1\n\n子节\n\n# B\n\n内容2');
  await cm.locator('.fold-control').first().click();assert.ok(!(await cm.innerText()).includes('子节'));
  await cm.locator('.fold-control').first().click();assert.match(await cm.innerText(),/子节/);
  await p.click('#writing-headings');
  const anchors=p.locator('#writing-outline button');
  await p.evaluate(()=>{window.ev=[];for(const name of ['mousedown','dragstart','dragover','drop','dragend','mouseup'])document.addEventListener(name,e=>ev.push([name,e.target.tagName,e.target.id,e.target.textContent.slice(0,10),e.target.dataset.drop]),true);});
  await anchors.nth(2).dragTo(anchors.first(),{targetPosition:{x:8,y:4}});
  assert.match(await note(),/^# B\n\n内容2\n# A[\s\S]*子节/);
  await key(mod+'+z');assert.match(await note(),/^# A/);
  await menu(cm,'折叠全部');assert.ok(!(await cm.innerText()).includes('子节'));
  await key(mod+'+f');await p.fill('#note-find input:first-child >> nth=0','子节');
  await p.locator('#note-find input').nth(1).fill('新内容');await p.click('[data-find=one]');
  assert.match(await note(),/新内容/);await p.click('[data-find=close]');
  const long=Array.from({length:200},(_,i)=>'## 推导 '+i+'\n\n$k_'+i+'$').join('\n\n');
  await edit(long);await key(mod+'+f');await p.locator('#note-find input').first().fill('k_');
  await p.locator('#note-find input').last().fill('m_');await p.click('[data-find=replace]');
  assert.equal(await note(),long.replaceAll('k_','m_'));
  await p.locator('#note-find input').first().fill('推导');await p.click('[data-find=all]');await insert('过程');
  assert.equal(await note(),long.replaceAll('k_','m_').replaceAll('推导','过程'));
  await written();errorsNone();console.log('PASS 03 04 09 Alt-click, multiedit, heading drag and undo, fold, 200-section search, replace, select all');
  const sample='## 推导\n\n==重点== [^a]、再次 [^a] 和 ^[行内说明]。\n\n[^a]: 说明与 $x$。\n\n$$x^2\\label{test}$$\n\n$\\eqref{test}$ 与 $\\dv{x}{y}$\n\n~~~python\ndef f(x):\n    return x+2\n~~~\n\n结束';
  await edit(sample);
  await cm.locator('.note-jax svg').first().waitFor();
  assert.equal(await cm.locator('.math-warning').count(),0);
  assert.equal(await cm.locator('.note-ref').count(),4);
  assert.equal(await cm.locator('mark').innerText(),'重点');
  assert.equal(await cm.locator('.token.keyword').count(),2);
  await p.click('#writing-done');const preview=p.locator('#writing-preview');
  assert.equal(await preview.locator('.footnote-ref').count(),3);
  assert.equal(await preview.locator('.footnote-backref').count(),3);
  assert.equal(await preview.locator('code .token.keyword').count(),2);
  assert.equal(await preview.locator('.math-warning').count(),0);
  assert.equal(await preview.locator('.math-block annotation').textContent(),'x^2\\tag{1}');
  await preview.locator('.footnote-ref a').first().click();
  await preview.locator('.footnote-backref').first().click();
  assert.equal(await note(),sample);await p.click('#writing-done');
  errorsNone();console.log('PASS 17 23 24 28 MathJax fallback, equation numbering, footnotes, code in both modes');
  const grid=body.locator('.note-table table');
  const cell=(r,c)=>grid.locator('tr').nth(r).locator('td,th').nth(c);
  const input=body.locator('.note-cell-input');
  const source='| A | B |\n| --- | ---: |\n| 1 | 2 |\n| 3 | 4 |';
  await edit(source);
  await cell(1,0).click();
  await paste(input,'10\t−3\n2\t0.4\n−1\t31');
  assert.equal(await grid.locator('tr').count(),4);
  assert.equal(await cell(3,1).innerText(),'31');
  assert.equal(await grid.locator('.selected-cell').count(),6);
  const copy=()=>body.locator('.selected-cell').first().evaluate(el=>{
    const clipboardData=new DataTransfer();
    el.dispatchEvent(new ClipboardEvent('copy',{bubbles:true,cancelable:true,clipboardData}));
    return clipboardData.getData('text/plain');
  });
  assert.equal(await copy(),'10\t−3\n2\t0.4\n−1\t31');
  await cell(1,0).dragTo(cell(2,1));assert.equal(await copy(),'10\t−3\n2\t0.4');
  await paste(cell(2,1),'22');assert.equal(await copy(),'22\t22\n22\t22');
  await key(mod+'+z');
  await menu(cell(1,0),'按此列升序');await key('Escape');assert.equal(await cell(1,0).innerText(),'−1');
  await menu(cell(1,0),'按此列降序');await key('Escape');assert.equal(await cell(1,0).innerText(),'10');
  await menu(cell(1,0),'下移行');await key('Escape');assert.equal(await cell(1,0).innerText(),'2');
  await menu(cell(0,0),'右移列');await key('Escape');assert.equal(await cell(0,0).innerText(),'B');
  await cell(0,0).locator('.move-col').dragTo(cell(0,1));await key('Escape');assert.equal(await cell(0,0).innerText(),'A');
  await cell(1,0).locator('.move-row').dragTo(cell(2,0));await key('Escape');assert.equal(await cell(1,0).innerText(),'10');
  await body.locator('.add-column').click();await key('Escape');assert.equal(await grid.locator('th').count(),3);
  await body.locator('.add-row').click();await key('Escape');assert.equal(await grid.locator('tr').count(),5);
  await cell(1,0).click();
  await paste(input,'data','<table><tr><td>a</td><td>b</td></tr><tr><td>c</td><td>d</td></tr></table>');
  assert.equal(await cell(2,1).innerText(),'d');
  const original=await note();
  await menu(cell(0,0),'复制整表');assert.equal(await p.evaluate(()=>copies.pop()),original);
  await menu(cell(1,0),'删除整表');assert.equal(await note(),'');await key(mod+'+z');assert.equal(await note(),original);
  const quoted='> | A | B |\n> | --- | --- |\n> | **粗体** 与 *斜体* $x$ | 示例 |';
  await edit(quoted);assert.equal(await grid.count(),1);
  await cell(1,0).click();
  const mixed=cm.locator('.note-cell-rich .cm-content');
  await mixed.waitFor();
  assert.equal(await mixed.locator('.md-strong').count(),1);
  await mixed.locator('.md-strong').click();
  assert.match(await mixed.innerText(),/\*\*粗体\*\*/);
  assert.equal(await mixed.locator('.md-em').count(),1);
  await insert('测');await key('Tab');assert.equal(await input.inputValue(),'示例');
  await key('Escape');await written();
  assert.ok((await note()).split('\n').every(row=>row.startsWith('> |')));
  assert.match(await note(),/测/);errorsNone();
  console.log('PASS 01 19–22 rectangle, TSV, HTML, sort, drag, edge controls, delete and undo, nested quoted rich cells');
  const png=await p.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=360;canvas.height=110;
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fcfcfc';ctx.fillRect(0,0,360,110);
    ctx.fillStyle='#2e8673';ctx.fillRect(24,46,280,3);
    return canvas.toDataURL().split(',')[1];
  });
  await edit('插图测试\n\n');
  const picker=p.waitForEvent('filechooser');
  await p.click('#writing-tools [data-format=image]');
  await (await picker).setFiles({name:'结果.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  const hasImages=n=>p.waitForFunction(n=>{
    const imgs=[...document.querySelectorAll('#writing-body .note-surface img.note-image')];
    return imgs.length===n&&imgs.every(img=>img.naturalWidth>0);
  },n);
  await hasImages(1);
  await menu(cm.locator('.note-image'),'宽度 320 px');
  assert.match(await note(),/结果\|320/);
  await menu(cm.locator('.note-image'),'原图宽度');
  const imageNote=await note();
  assert.match(imageNote,/!\[结果\]\(attachments\/[a-f0-9]+\.png\)/);
  const pathInNote=imageNote.match(/\((attachments\/[^)]+)\)/)[1];
  const diskImage=path.join(root,'data',pathInNote);
  assert.equal(fs.readFileSync(diskImage).toString('base64'),png);
  await edit(imageNote.replace('结果]', '结果|180]')+'\n\n');
  await hasImages(1);
  assert.ok((await cm.locator('.note-image').boundingBox()).width<=181);
  for(const [i,kind] of ['paste','drop'].entries()) {
    await cm.evaluate((el,{kind,png})=>{
      const transfer=new DataTransfer(),data=Uint8Array.from(atob(png),s=>s.charCodeAt(0));
      transfer.items.add(new File([data],kind+'.png',{type:'image/png'}));
      const opts={bubbles:true,cancelable:true},rect=el.getBoundingClientRect();
      el.dispatchEvent(kind==='paste'?new ClipboardEvent(kind,{...opts,clipboardData:transfer}):
        new DragEvent(kind,{...opts,dataTransfer:transfer,clientX:rect.x+25,clientY:rect.bottom-15}));
    },{kind,png});
    await hasImages(i+2);
  }
  assert.equal(fs.readdirSync(path.dirname(diskImage)).length,1);
  await written();
  const prefix=await note();
  await go(url);await hasImages(3);assert.equal(await note(),prefix);
  await edit(prefix+'\n\n'+sample+'\n\n[相邻笔记](other.md)');await written();
  const other=path.join(root,'data','other.md');
  fs.writeFileSync(other,'external');
  const opened=async target=>{
    const record=path.join(root,'.test-open');
    for(let i=0;i<60;i++) {
      if(fs.existsSync(record)&&fs.readFileSync(record,'utf8').includes(path.basename(target))) break;
      await p.waitForTimeout(45);
    }
    assert.deepEqual(JSON.parse(fs.readFileSync(record,'utf8')),['/usr/bin/open','-a','Obsidian',target]);
  };
  await p.click('#writing-more');await p.click('#writing-external');await opened(file);
  await p.click('#writing-done');
  await p.click('#writing-preview [data-note-link]');await opened(other);
  await p.click('#writing-done');
  const popup=p.waitForEvent('popup');await p.click('#writing-pdf');
  const pdf=await popup;pdf.setDefaultTimeout(5000);
  await pdf.waitForFunction(()=>document.querySelector('.note-export')&&!document.querySelector('button').disabled);
  assert.equal(await pdf.locator('.note-image').count(),3);
  assert.equal(await pdf.locator('#article,#notebook,.draft,.ink-excerpt').count(),0);
  assert.equal(await pdf.locator('.note-jax svg').count(),1);
  assert.equal(await pdf.evaluate(()=>window.requested),true);
  await pdf.emulateMedia({media:'print'});
  const data=await pdf.pdf({format:'A4',printBackground:true,preferCSSPageSize:true});
  assert.ok(data.length>6500);
  if(process.env.READER_ARTIFACTS) {
    fs.writeFileSync(path.join(process.env.READER_ARTIFACTS,'print.pdf'),data);
    await p.screenshot({path:path.join(process.env.READER_ARTIFACTS,'live.png')});
  }
  await pdf.close();
  errorsNone();console.log('PASS 02 06 34 pick, paste and drop images, dedup, relative width, reload, external app command, isolated PDF');
  const last=await note();
  await edit('保存第二版');await written();await edit('保存第三版');await written();
  await p.click('#writing-more');await p.click('#writing-versions');
  const dialog=p.locator('#note-history');
  await dialog.locator('ins').first().waitFor();
  assert.match(await dialog.locator('pre').innerText(),/保存第二版/);
  await dialog.locator('[data-version]').click();
  assert.equal(await dialog.locator('pre').innerText(),'保存第二版');
  await dialog.locator('[data-restore]').click();await dialog.waitFor({state:'hidden'});await written();
  assert.equal(await note(),'保存第二版');
  const versions=path.join(root,'data/history');
  const all=fs.readdirSync(versions).map(f=>fs.readFileSync(path.join(versions,f),'utf8'));
  assert.ok(all.includes(last)&&all.includes('保存第三版'));
  await go(url);assert.equal(await note(),'保存第二版');
  const config=JSON.parse(fs.readFileSync(path.join(root,'data/connection.js'),'utf8').split('=')[1].split(';')[0]);
  const endpoint='http://127.0.0.1:'+config.port;
  const handshake=p.waitForRequest(r=>r.url().endsWith('/reading')&&r.method()==='POST');
  await go(endpoint+'/');
  const {paper,version}=(await handshake).postDataJSON();
  await edit(last);await written();await hasImages(3);
  const linked=require('./symlink.cjs')('other.md',path.join(root,'data','symlink.md'));
  const forbidden=await p.evaluate(async({paper,version,linked})=>{
    const jobs=[{open:'../a.md'},{image:'../data/connection.js'},{upload:'AAAA'},{version:'../论文笔记.md'},
      {open:'/tmp/other.md'},{open:'connection.js'}];
    if(linked) jobs.push({open:'symlink.md'});
    const file=await fetch('/data/论文笔记.md');
    const results=[file.status];
    for(const noteResource of jobs) {
      const response=await fetch('/reading',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paper,version,noteResource})});
      results.push(response.status);
    }
    return results;
  },{paper,version,linked});
  assert.deepEqual(forbidden,[404,...Array(linked?7:6).fill(400)]);
  errorsNone();console.log('PASS 36 compare, restore, backup of replaced content, reload, HTTP private data restrictions');
  await p.close();
};
