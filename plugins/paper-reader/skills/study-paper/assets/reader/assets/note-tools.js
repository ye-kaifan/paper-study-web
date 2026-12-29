'use strict';
// Search the document, including folded sections and offscreen lines. The
// browser's native find operation can only see CodeMirror's mounted viewport.
window.noteTools=(()=>{
  function findBar(panel,getEditor,edit) {
    const bar=document.createElement('div');
    bar.id='note-find';bar.hidden=true;
    bar.innerHTML='<div><input type="text" placeholder="查找笔记" aria-label="查找笔记"><small role="status"></small>'+
      '<button title="上一个" data-find="prev">↑</button><button title="下一个" data-find="next">↓</button>'+
      '<button data-find="all">全选</button><button data-find="close" aria-label="关闭查找">×</button></div>'+
      '<div><input type="text" placeholder="替换为" aria-label="替换为"><button data-find="one">替换</button>'+
      '<button data-find="replace">全部替换</button></div>';
    panel.querySelector('#writing-body').before(bar);
    const [term,output]=bar.querySelectorAll('input'),status=bar.querySelector('small');
    let current=-1,hits=[];
    function update(select=true,at=-1) {
      const view=getEditor()?.cm;
      if(!view||bar.hidden) return;
      const q=term.value,s=view.state.doc.toString();
      hits=[];
      if(q) for(let i=s.indexOf(q);i>=0;i=s.indexOf(q,i+q.length)) hits.push(i);
      current=hits.findIndex(x=>x>=at);
      if(current<0&&hits.length) current=0;
      view.dispatch({effects:noteCommands.find.of(q)});
      if(select) go(0);else count();
    }
    function count(){status.textContent=hits.length?(current+1)+' / '+hits.length:'0';}
    function go(step) {
      count();
      if(!hits.length) return;
      current=(current+step+hits.length)%hits.length;
      const editor=getEditor(),view=editor.cm;
      const anchor=hits[current],head=anchor+term.value.length;
      const table=view.dom.closest('.note-surface').layout().parsed.tables.some(t=>anchor<t.to&&head>t.from);
      if(table) edit(true);
      view.dispatch({selection:{anchor,head},scrollIntoView:true});
      count();
    }
    function close(focus=true) {
      bar.hidden=true;
      const view=getEditor()?.cm;
      view?.dispatch({effects:noteCommands.find.of('')});
      if(focus) view?.focus();
    }
    function show(replace=false) {
      if(!getEditor()||!edit(false)) return;
      const {state}=getEditor().cm,r=state.selection.main;
      if(!r.empty && r.to-r.from<240 && state.doc.lineAt(r.from).number===state.doc.lineAt(r.to).number)
        term.value=state.sliceDoc(r.from,r.to);
      bar.hidden=false;
      update(true,r.from);
      term.focus();term.select();
      if(replace&&term.value) {output.focus();output.select();}
    }
    function action(kind) {
      if(kind==='close') return close();
      if(kind==='prev'||kind==='next') return go(kind==='prev'?-1:1);
      if(!hits.length) return;
      const view=getEditor().cm,Sel=view.state.selection.constructor,n=term.value.length;
      if(kind==='all') {
        if(hits.length>5000) return noteRich.warn('匹配超过 5000 处，请缩小查找范围');
        if(view.dom.closest('.note-surface').layout().parsed.tables.length) edit(true);
        view.dispatch({selection:Sel.create(hits.map(i=>Sel.range(i,i+n)),current),scrollIntoView:true});
        close();return;
      }
      if(kind!=='one'&&kind!=='replace') return;
      const insert=output.value,targets=kind==='one'?[hits[current]]:hits;
      if(targets.some(i=>view.state.sliceDoc(i,i+n)!==term.value)) return update();
      if(view.state.doc.length+(insert.length-n)*targets.length>16000000)
        return noteRich.warn('替换结果太长，请分次替换');
      const at=targets[0]+insert.length;
      view.dispatch({changes:targets.map(from=>({from,to:from+n,insert})),userEvent:'input.replace',selection:{anchor:at}});
      update(true,at);
    }
    bar.onclick=e=>action(e.target.dataset.find);
    term.oninput=()=>update();
    bar.onkeydown=e=>{
      if(e.isComposing) return;
      if(e.key==='Enter'||e.key==='Escape') {
        e.preventDefault();e.stopPropagation();
        action(e.key==='Escape'?'close':e.target===output?'one':e.shiftKey?'prev':'next');
      }
    };
    panel.addEventListener('keydown',e=>{
      if(e.isComposing) return;
      if((e.metaKey||e.ctrlKey)&&(e.key.toLowerCase()==='f'||e.code==='KeyF')) {
        e.preventDefault();e.stopPropagation();show(e.altKey);
      } else if(e.key==='Escape'&&!bar.hidden) {
        e.preventDefault();e.stopPropagation();close();
      }
    },true);
    panel.querySelector('#writing-text').addEventListener('input',()=>{
      if(!bar.hidden) queueMicrotask(()=>update(false,getEditor()?.cm.state.selection.main.head));
    });
    return {show,close,bar};
  }

  // Native HTML drag on a button is inconsistent across embedded views.
  // Pointer capture also prevents text or a whole section being pasted on drop.
  function drag(grip,host,selector,axis,finish) {
    grip.onpointerdown=e=>{
      if(e.button!==0) return;
      const x=e.clientX,y=e.clientY;
      let over,active=false;
      grip.setPointerCapture(e.pointerId);
      const clear=()=>{if(over) delete over.dataset.noteDrop;over=null;};
      grip.onpointermove=m=>{
        if(!active&&Math.hypot(m.clientX-x,m.clientY-y)<4) return;
        active=true;
        clear();
        const el=document.elementFromPoint(m.clientX,m.clientY)?.closest(selector);
        const rect=host.getBoundingClientRect();
        if(m.clientY<rect.top+15) host.scrollTop-=10;
        if(m.clientY>rect.bottom-15) host.scrollTop+=10;
        if(m.clientX<rect.left+15) host.scrollLeft-=10;
        if(m.clientX>rect.right-15) host.scrollLeft+=10;
        if(!el||!host.contains(el)) return;
        over=el;
        const area=el.getBoundingClientRect();
        over.dataset.noteDrop=axis==='heading'?(m.clientY>area.top+area.height/2?'after':'before'):axis;
      };
      grip.onpointerup=m=>{
        if(active) {
          m.preventDefault();m.stopPropagation();
          grip.addEventListener('click',suppress,{capture:true,once:true});
          function suppress(event){event.preventDefault();event.stopImmediatePropagation();}
          setTimeout(()=>grip.removeEventListener('click',suppress,true),0);
          if(over) finish(over);
        }
        clear();
      };
      grip.onlostpointercapture=()=>{clear();grip.onpointerup=grip.onpointermove=null;};
    };
  }
  function outline(entries,box,editor,close,edit) {
    const doc=editor.cm.state.doc;
    const buttons=Array.from(box.querySelectorAll('button'));
    for(const [i,b] of buttons.entries()) {
      b.title='拖动标题移动整节，包括下级标题';
      drag(b,box,'button','heading',target=>{
        if(doc===editor.cm.state.doc&&edit()) {
          editor.moveSection(entries[i].line,entries[buttons.indexOf(target)].line,target.dataset.noteDrop==='after');
          editor.focus();
        }
        close();
      });
    }
  }

  async function history({resource,settle,text,restore,toast}) {
    if(!await settle()) return;
    const dialog=document.createElement('dialog');
    dialog.id='note-history';
    dialog.innerHTML='<header><strong>历史版本</strong><button data-close aria-label="关闭历史版本">×</button></header>'+
      '<div class="history-content"><nav aria-label="快照时间"></nav><section><div><button data-version>查看旧稿</button>'+
      '<button data-compare aria-pressed="true">对比当前</button></div><pre tabindex="0"></pre></section></div>'+
      '<footer><span role="status">读取中…</span><button data-restore disabled>恢复此版本</button></footer>';
    document.body.append(dialog);
    const q=s=>dialog.querySelector(s),list=q('nav'),body=q('pre'),info=q('[role=status]'),button=q('[data-restore]');
    let selected,before=text(),old,compare=true,seq=0;
    function render() {
      q('[data-compare]').ariaPressed=String(compare);
      q('[data-version]').ariaPressed=String(!compare);
      body.replaceChildren();
      if(typeof old!=='string') return;
      button.disabled=old===before;
      if(!compare) body.textContent=old;
      else {
        const parts=NotePackages.diffLines(before,old,{timeout:350,maxEditLength:5000});
        if(!parts) {
          body.textContent=old;
          info.textContent='差异较多，已显示完整旧稿';
          return;
        }
        let first;
        for(const part of parts) {
          const node=document.createElement(part.added?'ins':part.removed?'del':'span');
          if(!first&&(part.added||part.removed)) first=node;
          node.textContent=part.value;body.append(node);
        }
        first?.scrollIntoView({block:'center'});
      }
      info.textContent=button.disabled?'与当前版本相同':compare?'恢复后绿色为新增，红色为移除':'恢复前会保留当前稿';
    }
    async function select(row) {
      const id=++seq;
      button.disabled=true;old=undefined;body.replaceChildren();
      for(const b of list.children) b.ariaPressed=String(b===row);
      info.textContent='读取中…';
      try {
        const value=await resource({version:row.dataset.id});
        if(id!==seq) return;
        selected=row;old=value.text;render();
      } catch {if(id===seq) info.textContent='此版本暂时不可用，请重新打开';}
    }
    q('[data-compare]').onclick=()=>{compare=true;render();};
    q('[data-version]').onclick=()=>{compare=false;render();};
    q('[data-close]').onclick=()=>dialog.close();
    dialog.onclose=()=>dialog.remove();
    dialog.onkeydown=e=>e.stopPropagation();
    dialog.showModal();
    button.onclick=async()=>{
      if(!selected||typeof old!=='string'||!confirm('将这份旧稿恢复为论文笔记？当前版本会保留。')) return;
      if(text()!==before) {toast('当前笔记已更新，请重新查看历史版本');dialog.close();return;}
      button.disabled=true;
      const ok=await restore(old);
      dialog.close();
      if(ok) toast('已恢复所选版本');
    };
    try {
      const rows=await resource({history:true});
      for(const row of rows) {
        const b=document.createElement('button');
        b.dataset.id=row.id;
        b.textContent=new Date(row.date).toLocaleString('zh-CN',{hour12:false})+' · '+Math.max(1,Math.ceil(row.bytes/1024))+' KB';
        b.onclick=()=>select(b);
        list.append(b);
      }
      if(list.firstChild) return select(list.firstChild);
      info.textContent='再次保存修改时，会自动保留上一版';
      body.textContent='暂无历史版本';
    } catch {info.textContent='无法读取历史版本，请检查本机服务';}
  }

  // Isolate the print document. Paper, drafts and annotations are never
  // cloned into this window. Also leave the regular paper print CSS alone.
  async function printNote(markdown,topic,toast,label='论文笔记') {
    const popup=window.open('','_blank');
    if(!popup) return toast('请允许当前页面打开打印窗口');
    const doc=popup.document;
    popup.opener=null;
    doc.documentElement.lang='zh-CN';
    doc.title=topic+'-'+label;
    const title=doc.createElement('h1'),article=doc.createElement('article');
    title.textContent=topic+' · '+label;
    article.className='prose note-export';
    article.innerHTML=noteFormat.html(markdown);
    const print=doc.createElement('button');print.textContent='打印或另存为 PDF';print.onclick=()=>popup.print();
    const tip=doc.createElement('p');tip.textContent='正在排版…';print.disabled=true;
    doc.body.append(print,tip,title,article);
    const page=doc.createElement('style');
    page.textContent='@page{size:A4;margin:15mm 16mm 17mm}';
    doc.head.append(page);
    const styles=await Promise.all(['katex/katex.min.css','note-rich.css'].map(file=>new Promise(resolve=>{
      const l=doc.createElement('link');l.rel='stylesheet';l.href=new URL('assets/'+file,location.href).href;
      l.onload=()=>resolve(true);l.onerror=()=>resolve(false);doc.head.append(l);
    })));
    if(popup.closed) return;
    const imgs=Array.from(article.querySelectorAll('[data-note-image]'));
    await Promise.all(imgs.map(noteRich.fill));
    await doc.fonts.ready;
    if(popup.closed) return;
    for(const el of article.querySelectorAll('.math-block,.katex-display,table,pre')) {
      if(el.scrollWidth>article.clientWidth) el.style.zoom=String((article.clientWidth-2)/el.scrollWidth);
    }
    print.disabled=false;
    if(styles.includes(false)||imgs.some(i=>!i.naturalWidth)||article.querySelector('.missing-image')) {
      tip.textContent='部分图片或样式无法载入，请检查后再打印。';return;
    }
    tip.textContent='打印目标选择“另存为 PDF”。';
    popup.print();
  }
  return {findBar,outline,history,printNote,drag};
})();
