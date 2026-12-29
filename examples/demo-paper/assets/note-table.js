'use strict';
// Markdown-it owns block recognition, escaping and inline rendering. Only map
// rows it has already accepted to their source, so code and TeX stay literal.
window.noteTables=(()=>{
  const {Decoration,WidgetType,historyKeymap}=ReaderCM;
  const delim={left:':---',center:':---:',right:'---:',start:'---'};
  function lineInfo(line,nested) {
    const indent=nested?line.text.match(/^(?:(?:\s*>[ \t]?)+\s*|\s+|(?:[-*+]|\d+[.)])\s+)/)?.[0]||'':'';
    const parts=line.text.slice(indent.length).split(/(?<!\\)\|/);
    const prefix=parts.length>1&&!parts[0].trim()?parts.shift()+'|':'';
    const suffix=parts.length>1&&!parts.at(-1).trim()?'|'+parts.pop():'';
    return {line,indent,prefix,suffix,parts,tokens:[]};
  }
  function parse(doc,blocks) {
    const tables=[];
    let table,row,index;
    for(const t of blocks) {
      // Preserve quote and list prefixes when editing or rebuilding rows.
      if(t.type==='table_open') {
        const [first,end]=t.map;
        const rows=[];
        for(let n=first+1;n<=end;n++) rows.push(lineInfo(doc.line(n),t.level>0));
        const [rule]=rows.splice(1,1);
        const align=rule.parts.map(s=>{
          s=s.trim();
          return s.startsWith(':')?(s.endsWith(':')?'center':'left'):s.endsWith(':')?'right':'start';
        });
        const from=rows[0].line.from,to=doc.line(end).to;
        table={from,to,rows,rule,align,cols:align.length,source:doc.sliceString(from,to)};
        index=0;
      } else if(table) {
        if(t.type==='tr_open') row=table.rows[index++];
        if(t.type==='inline') row.tokens.push(t);
        if(t.type==='table_close') {
          if(table.rows.every(r=>r.tokens.length===table.cols)) tables.push(table);
          table=null;
        }
      }
    }
    return tables;
  }

  function at(t,r,c) {
    const row=t.rows[r];
    const start=row.line.from+row.indent.length+row.prefix.length+row.parts.slice(0,c).reduce((n,s)=>n+s.length+1,0);
    return Math.min(row.line.to,start);
  }
  function locate(t,pos) {
    const r=Math.max(0,t.rows.findLastIndex(row=>row.line.from<=pos));
    const row=t.rows[r];
    let offset=row.line.from+row.indent.length+row.prefix.length;
    for(let c=0;c<t.cols-1;c++) {
      offset+=(row.parts[c]||'').length;
      if(offset>=pos) return [r,c];
      offset++;
    }
    return [r,t.cols-1];
  }
  // Keep padding, missing outer pipes, column widths and other rows as typed.
  // A blank edge cell or a cell beginning with Markdown block syntax needs
  // an outer border so the row cannot turn into a list, quote or heading.
  function editLine(t,c,value,original) {
    const {parts,prefix,suffix}=original;
    const raw=parts[c]??'  ',space=raw.match(/^\s*/)[0];
    const left=raw.trim()?space:space.slice(0,Math.ceil(space.length/2));
    const right=raw.trim()?raw.match(/\s*$/)[0]:space.slice(left.length);
    const cells=parts.slice();
    while(cells.length<t.cols) cells.push('  ');
    cells[c]=left+value.replaceAll('|','\\|')+(right||(/\\$/.test(value)?' ':''));
    const first=prefix||(!cells[0].trim()||/^\s*(?:[#>*+_\x60~-]|\d+[.)]\s|\s{4})/.test(cells[0])?'|':'');
    const last=suffix||(!cells.at(-1).trim()?'|':'');
    return original.indent+first+cells.join('|')+last;
  }
  function structure(t,r,c,op) {
    const rows=t.rows.map(row=>row.parts.slice());
    const rule=t.rule.parts.slice();
    const cols=t.cols;
    if(op==='above'||op==='below') {
      if(op==='below') r++;
      rows.splice(r,0,Array(cols).fill('  '));
    } else if(op==='remove-row') {
      if(rows.length===1) return;
      rows.splice(r,1);
      r=Math.min(r,rows.length-1);
    } else if(op==='before'||op==='after'||op==='remove-col') {
      const remove=op==='remove-col';
      if(remove && cols===1) return;
      if(op==='after') c++;
      for(const cells of [...rows,rule]) {
        while(cells.length<cols) cells.push('  ');
        if(remove) cells.splice(c,1);
        else cells.splice(c,0,cells===rule?'---':'  ');
      }
      c=Math.min(c,rule.length-1);
    } else if(Object.hasOwn(delim,op)) rule[c]=delim[op];
    else {
      const next=noteGrid.reorder(rows,rule,r,c,op);
      if(!next) return;
      [r,c]=next;
    }
    return {text:noteGrid.serialize(t,rows,rule),r,c};
  }

  function mount(view,box) {
    const grid=document.createElement('table');
    grid.setAttribute('aria-label','Markdown 表格');
    box.className='note-table';
    box.append(grid);
    let editing=null;
    const cellAt=(r,c)=>grid.rows[r]?.cells[c];
    function render(cell) {
      const t=box.model,r=cell.parentNode.rowIndex,c=cell.cellIndex;
      const token=t.rows[r].tokens[c];
      cell.style.textAlign=t.align[c];
      if(cell===editing?.cell) return;
      if(cell.markdown===token.content) return;
      cell.markdown=token.content;
      cell.innerHTML=window.noteFormat.renderCell(token);
      box.addHandles(cell);
      for(const el of cell.querySelectorAll('[data-math],a')) el.tabIndex=-1;
    }
    function paint(model) {
      box.model=model;
      if(grid.rows.length!==model.rows.length || grid.rows[0]?.cells.length!==model.cols) {
        editing?.surface?.destroy();
        editing=null;
        grid.replaceChildren();
        const head=grid.createTHead(),body=grid.createTBody();
        for(let r=0;r<model.rows.length;r++) {
          const row=(r?body:head).insertRow();
          for(let c=0;c<model.cols;c++) {
            const cell=document.createElement(r?'td':'th');
            if(!r) cell.scope='col';
            cell.tabIndex=!r&&!c?0:-1;
            row.append(cell);
          }
        }
      }
      for(const row of grid.rows) for(const cell of row.cells) render(cell);
      if(!grid.rows[0].cells[0].handles) box.handles();
    }
    function close() {
      if(!editing) return;
      const {cell,surface}=editing;
      editing=null;
      surface?.destroy();
      cell.classList.remove('editing');
      delete cell.markdown;
      render(cell);
      view.requestMeasure();
    }
    function exit(before=false) {
      close();
      const t=box.model;
      view.focus();
      view.dispatch({selection:{anchor:before?t.from:t.to},scrollIntoView:true});
    }
    function change(r,c,op) {
      if(!box.isConnected || box.closest('.note-surface').readOnly()) return;
      close();
      const t=box.model,next=structure(t,r,c,op);
      if(!next || view.state.sliceDoc(t.from,t.to)!==t.source) return;
      if(next.text!==t.source) {
        view.dispatch({changes:{from:t.from,to:t.to,insert:next.text},
          selection:{anchor:t.from+next.text.length},userEvent:'input.table'});
      }
      activate(view,t.from,next.r,next.c);
    }
    function move(r,c,step) {
      const {cols,rows}=box.model;
      const index=r*cols+c+step;
      if(index<0) exit(true);
      else if(index>=rows.length*cols) change(r,0,'below');
      else open(Math.floor(index/cols),index%cols);
    }
    function open(r,c,position) {
      if(!box.isConnected || box.closest('.note-surface').readOnly()) return;
      const cell=cellAt(r,c);
      if(!cell || editing?.cell===cell) return;
      close();box.clearGrid();
      const original=box.model.rows[r],field=document.createElement('textarea');
      field.className='note-cell-input';
      field.rows=1;
      field.spellcheck=false;
      field.setAttribute('aria-label',(r?'第 '+r+' 行':'表头')+'，第 '+(c+1)+' 列');
      field.dataset.line=original.line.number;
      field.value=original.tokens[c].content;
      const preview=document.createElement('div');
      preview.className='note-cell-preview';
      preview.setAttribute('aria-hidden','true');
      editing={cell,field};
      // Start a fresh history group on the first edit of each cell, even
      // when a paste or another edit on this row was less than 500ms ago.
      let first=true;
      cell.classList.add('editing');
      cell.replaceChildren(field,preview);
      function refresh() {
        if(editing?.surface) {preview.hidden=true;return;}
        preview.innerHTML=/\$|\\[([]/.test(field.value)?window.noteFormat.previewCell(field.value):'';
        preview.hidden=!preview.querySelector('.katex,.math-warning');
        view.requestMeasure();
      }
      function input() {
        if(field!==editing?.field || !box.isConnected) return;
        const t=box.model,{line}=t.rows[r];
        const insert=editLine(t,c,field.value,original);
        if(insert!==line.text) {
          view.dispatch({changes:{from:line.from,to:line.to,insert},
            selection:{anchor:t.to+insert.length-line.length},userEvent:first?'input.cell':'input.type'});
          first=false;
        }
        refresh();
      }
      field.oninput=()=>{
        // A physical newline would split the Markdown row.
        if(field.value.includes('\t') && !editing?.surface) {
          box.gridInput(cell,field.value);return;
        }
        if(field.value.includes('\n')) {
          const pos=field.selectionStart;
          field.value=field.value.replace(/\n/g,' ');
          field.setSelectionRange(pos,pos);
        }
        input();
      };
      field.onblur=()=>{if(editing?.field===field) close();};
      field.onkeydown=e=>{
        if(e.isComposing || e.keyCode===229 || e.defaultPrevented) return;
        const mod=e.metaKey||e.ctrlKey,key=e.key.toLowerCase();
        if(key==='tab') move(r,c,e.shiftKey?-1:1);
        else if(key==='escape') exit();
        else if(key==='enter' && mod) box.closest('.note-surface').saveNote();
        else if(key==='enter') {
          const next=r+(e.shiftKey?-1:1);
          if(cellAt(next,c)) open(next,c); else exit(next<0);
        } else if(noteCommands.command(e)) wrap(field,noteCommands.command(e));
        else if(mod && (key==='z'||key==='y')) {
          const redo=key==='y'||e.shiftKey;
          close();
          const binding=historyKeymap.find(b=>b.key===(redo?'Mod-y':'Mod-z'));
          if(binding) binding.run(view);
          if(!activate(view,box.model.from,r,c)) view.focus();
        } else return;
        e.preventDefault();
        e.stopPropagation();
      };
      refresh();
      field.focus({preventScroll:true});
      const single=original.tokens[c].children;
      const pos=position??(single.length===1 && single[0].type==='reader_math'?
        single[0].meta.end-single[0].meta.close.length:field.value.length);
      field.setSelectionRange(pos,pos);
      // Mixed cells use the very same span decorations as paragraphs. A
      // bare number or a single formula keeps the lightweight input instead.
      if(single.some(t=>['strong_open','em_open','s_open','link_open','mark_open','code_inline'].includes(t.type))
          || single.length>1 && single.some(t=>t.type==='reader_math')) {
        field.onblur=null;
        const handle=editing;
        const surface=window.createNoteEditor(field,{click:()=>box.closest('.note-surface').saveNote(),addEventListener(){}},()=>{});
        handle.surface=surface;
        const cm=surface.cm;
        cm.dom.parentNode.classList.add('note-cell-rich');
        cm.dom.addEventListener('keydown',e=>{
          if(['Tab','Enter','Escape'].includes(e.key)) field.onkeydown(e);
        },true);
        cm.dom.addEventListener('beforeinput',e=>{
          if(e.inputType==='insertLineBreak'||e.inputType==='insertParagraph') e.preventDefault();
        });
        cm.contentDOM.onblur=()=>{if(editing===handle) close();};
        cm.dispatch({selection:{anchor:Math.min(cm.state.doc.length,pos)}});
        cm.focus();
        refresh();
      }
      cell.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    function target(el) {
      const cell=el.closest('th,td');
      return cell?.closest('table')===grid?cell:null;
    }
    noteGrid.mount(view,box,grid,change,close,target);
    box.onmousedown=e=>{
      if(e.button===0 && target(e.target) && !e.target.closest('textarea,.note-cell-rich,button')) e.preventDefault();
    };
    box.onclick=e=>{
      const cell=target(e.target);
      if(!cell || cell===editing?.cell) return;
      if(e.target.closest('a') && (e.metaKey||e.ctrlKey)) return;
      e.preventDefault();
      e.stopPropagation();
      const r=cell.parentNode.rowIndex,c=cell.cellIndex;
      const index=[...cell.querySelectorAll('.note-math')].indexOf(e.target.closest('.note-math'));
      const math=box.model.rows[r].tokens[c].children.filter(t=>t.type==='reader_math')[index];
      open(r,c,math?math.meta.end-math.meta.close.length:undefined);
    };
    box.onkeydown=e=>{
      if(e.target.matches('td,th') && (e.key==='Enter'||e.key===' ')) {
        e.preventDefault();
        open(e.target.parentNode.rowIndex,e.target.cellIndex);
      }
    };
    box.tableMenu=el=>{
      const cell=target(el);
      if(!cell || box.closest('.note-surface').readOnly()) return;
      const t=box.model,r=cell.parentNode.rowIndex,c=cell.cellIndex;
      const actions=[['above','在上方插入行'],['below','在下方插入行'],['remove-row','删除行',t.rows.length===1],
        ['before','在左侧插入列'],['after','在右侧插入列'],['remove-col','删除列',t.cols===1],
        ['left','左对齐'],['center','居中对齐'],['right','右对齐'],['start','默认对齐']];
      return {table:true,anchor:cell,label:'表格操作',items:actions.map(([op,label,disabled])=>({
        label,disabled,checked:op in delim?t.align[c]===op:null,run:()=>{if(t===box.model) change(r,c,op);}
      })).concat(box.gridMenu(r,c,t))};
    };
    box.openCell=open;
    box.paint=paint;
    box.sourcePosition=()=>{
      if(!editing) return;
      const {cell,field}=editing,r=cell.parentNode.rowIndex,c=cell.cellIndex;
      const raw=box.model.rows[r].parts[c]||'';
      const indent=raw.length-raw.trimStart().length;
      const before=field.value.slice(0,editing.surface?.cm.state.selection.main.head??field.selectionStart).replaceAll('|','\\|').trimStart();
      return Math.min(at(box.model,r,c)+indent+before.length,box.model.rows[r].line.to);
    };
  }

  class Grid extends WidgetType {
    constructor(model) {super();this.model=model;}
    eq(other) {
      const a=this.model,b=other.model;
      return a.from===b.from && a.source===b.source && a.rows[0].line.number===b.rows[0].line.number;
    }
    toDOM(view) {
      const box=document.createElement('div');
      mount(view,box);
      box.paint(this.model);
      return box;
    }
    updateDOM(box) {
      box.paint(this.model);
      return true;
    }
    get estimatedHeight() {return 37*this.model.rows.length+16;}
  }
  function ranges(tables) {
    return tables.map(t=>Decoration.replace({widget:new Grid(t),block:true,inclusive:false}).range(t.from,t.to));
  }
  function activate(view,from,r,c,position) {
    const box=[...view.contentDOM.querySelectorAll('.note-table')].find(b=>b.model.from===from);
    if(!box) return false;
    box.openCell(Math.min(r,box.model.rows.length-1),Math.min(c,box.model.cols-1),position);
    return true;
  }
  function openAt(view,table,pos) {
    const [r,c]=locate(table,pos);
    const raw=table.rows[r].parts[c]||'';
    const start=at(table,r,c)+raw.length-raw.trimStart().length;
    const offset=pos<=start?0:view.state.sliceDoc(start,pos).replaceAll('\\|','|').length;
    return activate(view,table.from,r,c,offset);
  }
  // A block widget is one atomic range to CodeMirror. Backspace/Delete at
  // its edge should reach the adjacent cell, never erase the entire table.
  function edge(view,parsed,back) {
    const sel=view.state.selection.main;
    if(!sel.empty) return false;
    const table=parsed.tables.find(t=>(back?t.to:t.from)===sel.head);
    if(!table) return false;
    openAt(view,table,sel.head);
    return true;
  }
  // Text typed at an outside caret needs a paragraph boundary, otherwise
  // Markdown-it will silently treat it as another cell or a new table row.
  function separate(tr,tables) {
    if(!tr.docChanged || !tr.isUserEvent('input') || !tables.length) return tr;
    const {main,ranges}=tr.startState.selection;
    if(!main.empty || ranges.length!==1) return tr;
    const t=tables.find(t=>t.from===main.head || t.to===main.head);
    if(!t) return tr;
    let extra;
    tr.changes.iterChanges((from,to,a,b,text)=>{
      if(from!==to || from!==main.head || !text.length) return;
      const after=from===t.to,body=text.toString();
      const n=after?body.match(/^\n*/)[0].length:body.match(/\n*$/)[0].length;
      if(n>=2) return;
      const insert='\n'.repeat(2-n);
      extra={changes:{from:after?a:b,insert},sequential:true,
        selection:{anchor:tr.newSelection.main.head+(after?insert.length:0)}};
    });
    return extra?[tr,extra]:tr;
  }
  function wrap(field,type) {
    const inner=field.parentNode.querySelector('.note-cell-rich');
    if(inner) return inner.format(type);
    const {selectionStart:from,selectionEnd:to,value}=field;
    const op=noteCommands.wrapped(value,{from,to},type,noteFormat.scan(value).spans,true);
    if(!op) return;
    field.setRangeText(op.insert,op.from,op.to,'end');
    field.setSelectionRange(op.anchor,op.head??op.anchor);
    field.dispatchEvent(new InputEvent('input',{bubbles:true}));
    field.focus();
  }
  return {parse,ranges,activate,openAt,edge,separate,wrap};
})();
