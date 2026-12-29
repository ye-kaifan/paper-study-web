'use strict';
// Grid operations are single document transactions. Never serialize a
// rendered cell (which may contain math, links, or hidden source markers).
window.noteGrid=(()=>{
  const pos=cell=>[cell.parentNode.rowIndex,cell.cellIndex];
  const actions=[
    ['up','上移行'],['down','下移行'],['move-left','左移列'],['move-right','右移列'],
    ['ascending','按此列升序'],['descending','按此列降序'],['copy-grid','复制整表'],['delete-grid','删除整表']
  ];
  const collator=new Intl.Collator('zh-CN',{numeric:true,sensitivity:'base'});
  function compare(a,b) {
    const clean=s=>String(s??'').trim().replace(/^\$|\$$/g,'').replaceAll('−','-');
    const x=clean(a),y=clean(b);
    if(x&&y&&Number.isFinite(+x)&&Number.isFinite(+y)) return +x-+y;
    return collator.compare(x,y);
  }
  function reorder(rows,rule,r,c,op) {
    const move=(a,i,j)=>a.splice(j,0,...a.splice(i,1));
    if(op==='ascending'||op==='descending') {
      const key=rows[r],head=rows.shift();
      rows.sort((x,y)=>compare(x[c],y[c])*(op==='ascending'?1:-1));rows.unshift(head);
      r=rows.indexOf(key);
    } else if(op==='up'||op==='down'||op.row!=null) {
      const target=op.row??(r+(op==='up'?-1:1));
      if(target<0||target>=rows.length) return;
      move(rows,r,target);r=target;
    } else {
      const target=op.col??(c+(op==='move-left'?-1:1));
      if(target<0||target>=rule.length) return;
      for(const row of [rule,...rows]) {
        while(row.length<rule.length) row.push('  ');
        move(row,c,target);
      }
      c=target;
    }
    return [r,c];
  }
  function serialize(t,rows,rule) {
    const lines=[rows[0],rule,...rows.slice(1)];
    return lines.map((cells,i)=>(i?t.rule.indent:t.rows[0].indent)+'|'+cells.join('|')+'|').join('\n');
  }
  function mount(view,box,grid,change,close,target) {
    let rect,origin,skip=false;
    const cellAt=(r,c)=>grid.rows[r]?.cells[c];
    const editable=()=>box.isConnected&&!box.closest('.note-surface').readOnly();
    function clear() {
      for(const cell of grid.querySelectorAll('.selected-cell')) cell.classList.remove('selected-cell');
      rect=null;
    }
    function select(first,last) {
      if(!first?.isConnected||!last) return;
      const [r,c]=pos(first),[i,j]=pos(last);
      clear();close();
      rect={row:Math.min(r,i),col:Math.min(c,j),bottom:Math.max(r,i),right:Math.max(c,j)};
      for(let y=rect.row;y<=rect.bottom;y++) for(let x=rect.col;x<=rect.right;x++)
        cellAt(y,x).classList.add('selected-cell');
      last.focus({preventScroll:true});
      getSelection().removeAllRanges();
    }
    const single=cell=>{const [row,col]=pos(cell);return {row,col,bottom:row,right:col};};
    function apply(region,values) {
      if(!editable() || !region || !values.length) return;
      const t=box.model;
      const {row,col,bottom,right}=region;
      const width=Math.max(...values.map(v=>v.length)),height=values.length;
      const h=Math.max(height,bottom-row+1),w=Math.max(width,right-col+1);
      if(!w||!h||Math.max(t.rows.length,row+h)*Math.max(t.cols,col+w)>50000)
        return noteRich.warn('表格过大，请分次粘贴');
      const rows=t.rows.map(r=>r.parts.slice()),rule=t.rule.parts.slice();
      while(rule.length<col+w) rule.push(' --- ');
      while(rows.length<row+h) rows.push([]);
      for(const cells of rows) while(cells.length<rule.length) cells.push('  ');
      for(let y=0;y<h;y++)for(let x=0;x<w;x++) {
        const text=String(values[y%height][x%width]??'').replace(/\r?\n/g,' ').replaceAll('|','\\|');
        rows[row+y][col+x]=' '+text+' ';
      }
      const insert=serialize(t,rows,rule);
      if(view.state.sliceDoc(t.from,t.to)!==t.source) return;
      clear();close();
      view.dispatch({changes:{from:t.from,to:t.to,insert},selection:{anchor:t.from+insert.length},userEvent:'input.grid'});
      const next=[...view.contentDOM.querySelectorAll('.note-table')].find(b=>b.model.from===t.from);
      next?.pick(row,col,row+h-1,col+w-1);
    }
    function copy(e) {
      if(!rect) return;
      const {row,col,bottom,right}=rect;
      const text=box.model.rows.slice(row,bottom+1).map(r=>r.tokens.slice(col,right+1).map(t=>t.content).join('\t')).join('\n');
      e.preventDefault();e.stopPropagation();
      e.clipboardData.setData('text/plain',text);
      if(e.type==='cut') apply(rect,[['']]);
    }
    box.pick=(a,b,c,d)=>{origin=cellAt(a,b);select(origin,cellAt(c,d));};
    box.gridInput=(cell,text)=>apply(single(cell),text.replace(/\r\n?/g,'\n').replace(/\n$/,'').split('\n').map(s=>s.split('\t')));
    box.addEventListener('copy',copy,true);
    box.addEventListener('cut',copy,true);
    box.addEventListener('paste',e=>{
      const cell=target(e.target);
      if(!cell||!editable()) return;
      const matrix=noteRich.matrix(e.clipboardData);
      if(!rect&&!matrix) return;
      e.preventDefault();e.stopPropagation();
      apply(rect||single(cell),matrix||[[e.clipboardData.getData('text/plain')]]);
    },true);
    box.addEventListener('keydown',e=>{
      if(!rect||e.isComposing) return;
      const cell=target(e.target);if(!cell)return;
      const [r,c]=pos(cell),key=e.key;
      if(key==='Escape') {clear();view.focus();}
      else if(key==='Backspace'||key==='Delete') apply(rect,[['']]);
      else if((e.metaKey||e.ctrlKey)&&key.toLowerCase()==='a') box.pick(0,0,grid.rows.length-1,box.model.cols-1);
      else if((e.metaKey||e.ctrlKey)&&key.toLowerCase()==='z') {
        clear();view.focus();
        ReaderCM.historyKeymap.find(b=>b.key===(e.shiftKey?'Mod-y':'Mod-z'))?.run(view);
      } else if(e.shiftKey&&/^Arrow/.test(key)) {
        const dest=cellAt(r+Number(key==='ArrowDown')-Number(key==='ArrowUp'),c+Number(key==='ArrowRight')-Number(key==='ArrowLeft'));
        if(dest) select(origin,dest);
      } else if(key==='Enter') {clear();box.openCell(r,c);}
      else return;
      e.stopPropagation();e.preventDefault();
    },true);
    box.addEventListener('mousedown',e=>{
      const cell=target(e.target);
      if(e.button!==0||!cell||e.target.closest('textarea,.note-cell-rich,button,a')||!editable()) return;
      skip=false;
      if(e.shiftKey&&origin?.isConnected) {select(origin,cell);skip=true;e.preventDefault();return;}
      clear();origin=cell;
      const over=ev=>{
        const end=target(ev.target);
        if(end && (end!==origin||skip)) {skip=true;select(origin,end);}
      };
      const up=()=>{box.removeEventListener('mouseover',over);setTimeout(()=>{skip=false;},0);};
      box.addEventListener('mouseover',over);
      window.addEventListener('mouseup',up,{once:true});
    },true);
    box.addEventListener('click',e=>{
      if(skip&&!e.target.closest('button')) {e.preventDefault();e.stopImmediatePropagation();skip=false;}
    },true);
    box.addEventListener('focusout',e=>{
      if(!box.contains(e.relatedTarget)&&!e.relatedTarget?.closest('#writing-file-menu')) clear();
    });
    function control(name,label,run) {
      const b=document.createElement('button');
      b.type='button';b.className='grid-control '+name;
      b.title=b.ariaLabel=label;b.tabIndex=-1;
      b.onmousedown=e=>{e.stopPropagation();e.preventDefault();};
      b.onclick=e=>{e.stopPropagation();e.preventDefault();run?.();};
      return b;
    }
    const col=control('add-column','在表格右侧添加列',()=>change(0,box.model.cols-1,'after'));
    const row=control('add-row','在表格底部添加行',()=>change(box.model.rows.length-1,0,'below'));
    const shell=document.createElement('div');
    shell.className='grid-shell';
    grid.before(shell);shell.append(grid,col,row);
    box.handles=()=>{
      clear();
      for(const [y,tr] of Array.from(grid.rows).entries()) for(const [x,cell] of Array.from(tr.cells).entries()) {
        if(!x||!y) {
          for(const axis of [...(!x?['row']:[]),...(!y?['col']:[])]) {
            const b=control('move-'+axis,axis==='row'?'拖动整行':'拖动整列');
            noteTools.drag(b,box,'th,td',axis,dest=>{
              const [row,col]=pos(dest);
              change(y,x,axis==='col'?{col}:{row});
            });
            (cell.handles??=[]).push(b);cell.append(b);
          }
        }
      }
    };
    box.addHandles=(cell)=>{
      const [y,x]=pos(cell);
      if(!x||!y) {
        // Rendering a cell replaces its children. Reattach only its own controls.
        for(const handle of cell.handles||[]) cell.append(handle);
      }
    };
    box.gridMenu=(r,c,t)=>actions.map(([op,label])=>({
      label,disabled:(op==='up'&&!r)||(op==='down'&&r===t.rows.length-1)||(op==='move-left'&&!c)||
        (op==='move-right'&&c===t.cols-1)||(['ascending','descending'].includes(op)&&t.rows.length<3),
      run:()=>{
        if(t!==box.model||!editable()) return;
        if(op==='copy-grid') {
          navigator.clipboard.writeText(t.source).then(()=>noteRich.warn('已复制 Markdown 表格'),()=>noteRich.warn('复制失败'));
        } else if(op==='delete-grid') {
          if(!confirm('删除整张表格？可使用撤销恢复。')) return;
          close();clear();
          // A structural command must not merge with a recent paste in CodeMirror's delete group.
          view.dispatch({changes:{from:t.from,to:t.to},selection:{anchor:t.from},userEvent:'table.delete'});
          view.focus();
        } else change(r,c,op);
      }
    }));
    box.clearGrid=clear;
  }
  return {mount,serialize,reorder};
})();
