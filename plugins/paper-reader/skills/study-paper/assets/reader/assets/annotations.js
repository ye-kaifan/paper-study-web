'use strict';
window.createAnnotations=function({$,all,icon,esc,inline,paper,read,write,ordered,sidebar,panel,toast,download,jump,store}) {
  const colors={gold:'黄',mint:'绿',sky:'蓝',rose:'粉'};
  const article=$('#article'), tool=$('#ink-tool'), editor=$('.ink-edit',tool);
  const filter=$('#note-tools select'), query=$('#note-tools input');
  // Keep the editable notebook outside the two sources of selectable passages.
  const sources=[article,$('#guide-list')];
  const inSource=node=>sources.some(root=>root.contains(node));
  const blocks=new Map(), items=new Map(), anchors=new Map();
  const native=!!(window.Highlight && CSS.highlights);
  const api={get local(){return store.notes.local;},get count(){return items.size;},records:()=>[...items.values()],valid,merge,close:closeTool};
  let lastColor=read('inkColor','gold');
  if(!Object.hasOwn(colors,lastColor)) lastColor='gold';

  // Offsets are relative to one language or one explanation line, never to the page layout.
  // A KaTeX expression is one token with its original TeX, not duplicate MathML and visual text.
  function block(place,node,part,language) {
    if(!node) return;
    const key=place.id+'/'+part;
    const id=node.matches('.explanation > [id]')?node.id:place.id;
    blocks.set(key,{key,id,place,node,language});
    node.dataset.passage=key;
  }
  for(const p of ordered) {
    const node=p.node;
    if(node.matches('.pair,figure')) {
      for(const lang of ['en','zh']) block(p,$('p.'+lang,node),lang,lang);
    } else if(node.matches('.display')) block(p,$('.formula',node),'formula');
    else if(node.matches('.note')) {
      block(p,$('summary span',node),'question');
      p.fields.forEach(({line},i)=>block(p,line,'line-'+(i+1)));
    } else if(node.id.startsWith('ref-')) block(p,$('.ref>div',node),'ref');
  }
  function scan(b) {
    // Live examples can replace their output and formulas after an interaction.
    const example=b.node.matches('.example');
    if(b.tokens && !example) return b;
    b.text='';
    b.tokens=[];
    function walk(node) {
      if(example && node.nodeType===1 && node.matches('button,input,textarea,select,[contenteditable],script,style')) return;
      const math=node.nodeType===1 && node.matches('.katex');
      if(node.nodeType===Node.TEXT_NODE || math) {
        const value=math?'$'+$('annotation',node).textContent+'$':node.data;
        if(value) b.tokens.push({node,math,from:b.text.length,to:b.text.length+value.length});
        b.text+=value;
      } else if(node.nodeType===1 && !node.matches('svg')) {
        node.childNodes.forEach(walk);
      }
    }
    walk(b.node);
    return b;
  }
  function visible(b) {
    return (!b.node.closest('details:not([open])') || b.node.closest('summary')) && b.node.getClientRects().length;
  }
  // Native selection crosses alternating language nodes in DOM order. Constrain
  // it before the first drag frame, and apply the same boundary to our ranges.
  function lane(node,x) {
    const el=node.nodeType===1?node:node.parentElement;
    if(el?.closest('#reader-guide')) return 'guide';
    const p=el?.closest('.unit p.en,.unit p.zh');
    if(p) return p.classList.contains('zh')?'zh':'en';
    // The shorter paragraph leaves a blank area at the bottom of the row.
    if(x!==undefined && el?.matches('.unit .pair')) {
      for(const lang of ['en','zh']) {
        const box=$('p.'+lang,el)?.getBoundingClientRect();
        if(box?.width && x>=box.left && x<=box.right) return lang;
      }
    }
    return '';
  }
  function setLane(value) {
    if(value) article.dataset.selecting=value;
    else delete article.dataset.selecting;
  }
  function selectionLane(range) {
    if(article.dataset.selecting) return article.dataset.selecting;
    const start=lane(range.startContainer);
    return start===lane(range.endContainer)?start:'';
  }
  function selectedParts(range) {
    const locked=selectionLane(range);
    const parts=[];
    for(const b of blocks.values()) {
      if(locked && b.language && b.language!==locked) continue;
      if(locked && (locked==='guide')!==b.place.node.matches('.note')) continue;
      if(!range.intersectsNode(b.node) || !visible(b)) continue;
      let a=Infinity,z=0;
      for(const t of scan(b).tokens) {
        if(!range.intersectsNode(t.node)) continue;
        const start=t.from+(t.node===range.startContainer?range.startOffset:0);
        const end=t.node===range.endContainer?t.from+range.endOffset:t.to;
        if(start<end) { a=Math.min(a,start); z=Math.max(z,end); }
      }
      const slice=b.text.slice(a,z);
      if(slice.trim()) parts.push({key:b.key,from:a+slice.length-slice.trimStart().length,text:slice.trim()});
    }
    return parts;
  }
  function resolve(part) {
    const b=blocks.get(part.key);
    if(!b) return null;
    const {text,tokens}=scan(b);
    let from=part.from;
    if(!text.startsWith(part.text,from)) {
      // Recover an unambiguous quote after small edits, never guess between two matches.
      from=text.indexOf(part.text);
      if(from<0 || text.lastIndexOf(part.text)!==from) return null;
    }
    const to=from+part.text.length, runs=[];
    for(const t of tokens) {
      if(t.to<=from || t.from>=to) continue;
      if(t.math) {
        if(t.from<from || t.to>to) return null;
        runs.push(t.node);
      } else {
        const r=new Range();
        r.setStart(t.node,Math.max(0,from-t.from));
        r.setEnd(t.node,Math.min(to,t.to)-t.from);
        runs.push(r);
      }
    }
    return {b,runs,from};
  }
  function locate(item) {
    if(!anchors.has(item.id)) anchors.set(item.id,item.parts.map(resolve));
    return anchors.get(item.id);
  }
  const citations=window.noteFormat.citations;
  const order=new Map([...blocks.keys()].map((k,i)=>[k,i]));
  function firstPart(item) {
    return item.parts[0]||citations(item.note).sort(byLocation)[0];
  }
  function byLocation(a,b) {
    return (order.get(a?.key)??(a?1e8:1e9))-(order.get(b?.key)??(b?1e8:1e9)) || (a?.from||0)-(b?.from||0);
  }
  function sorted() {
    return api.records().map(x=>[x,firstPart(x)]).sort((a,b)=>byLocation(a[1],b[1])).map(pair=>pair[0]);
  }
  function valid(list) {
    return Array.isArray(list) && list.every(x=>typeof x?.id==='string' && /^[a-zA-Z0-9-]{6,80}$/.test(x.id)
      && typeof x.color==='string' && Object.hasOwn(colors,x.color) && typeof x.note==='string'
      && Array.isArray(x.parts) && x.parts.every(p=>typeof p?.key==='string' && typeof p.text==='string'
        && p.text.length>0 && Number.isSafeInteger(p.from) && p.from>=0));
  }
  function fresh(parts=[]) {
    return {id:crypto.randomUUID(),color:lastColor,note:'',parts};
  }
  function updateCounts() {
    const count=items.size;
    $('.quick [data-index="annotations"] span').textContent=count;
    if($('#note-panel').hidden) $('#nb-count').textContent=count||'';
    $('#export-md').disabled=!count;
    api.onchange?.();
  }
  function persist() {
    const saving=store.notes.save(api.records());
    updateCounts();
    return saving;
  }
  function put(item) {
    const previous=items.get(item.id);
    if(!item.parts.length && !item.note.trim()) items.delete(item.id);
    else items.set(item.id,item);
    const saving=persist();
    if(!previous || previous.color!==item.color || !!previous.note.trim()!==!!item.note.trim()) paint();
    else if(previous.note!==item.note && (previous.note.includes('../index.html#')||item.note.includes('../index.html#'))) paint();
    book.changed(item.id);
    return saving;
  }
  function remove(item) {
    const before=api.records();
    items.delete(item.id);
    anchors.delete(item.id);
    persist();
    paint();
    book.render();
    toast(item.parts.length?'已删除标注':'已删除注释','撤销',()=>{
      const other=api.records();
      items.clear();
      for(const row of before) if(row===item || other.includes(row)) items.set(row.id,row);
      for(const row of other) items.set(row.id,row);
      persist();
      paint();
      book.render();
      toast(api.local?'已恢复':'已恢复，当前页面有效');
    });
  }
  function merge(list) {
    let added=0, conflicts=0;
    for(const item of list) {
      const existing=items.get(item.id);
      if(!existing) {items.set(item.id,item);added++;}
      else if(item.note!==existing.note || item.color!==existing.color) conflicts++;
    }
    if(added) {
      persist();
      paint();
      query.value=filter.value='';
      book.render();
    }
    return [added?'新增 '+added+' 条高亮或注释':'',conflicts?conflicts+' 条标注保留本地版本':''].filter(Boolean);
  }

  // Use the actual aligned row, not the whole unit (which can contain several
  // paragraphs). A guide has moved into the sidebar but still owns its bulb.
  const notesByRow=new Map();
  function noteRow(b) {
    const pair=b.node.closest('.pair');
    if(pair) return pair;
    const place=b.place;
    if(!place.node.matches('.note,.display')) return null;
    const unit=document.getElementById(place.unit.id);
    if(place.node.matches('.note')) return $('.guide-marker',unit)?.parentElement;
    // Shared equations usually belong to the paragraph introducing them.
    for(let prev=place.node.previousElementSibling;prev;prev=prev.previousElementSibling) {
      if(prev.matches('.pair')) return prev;
    }
    return $('.pair',unit)||unit;
  }
  function syncMarkers() {
    for(const button of all('.note-marker',article)) {
      if(!notesByRow.has(button.parentElement)) button.remove();
    }
    for(const [row,ids] of notesByRow) {
      let button=$(':scope > .note-marker',row);
      if(!button) {
        button=document.createElement('button');
        button.type='button';
        button.className='note-marker';
        button.innerHTML=icon('notebook');
        button.setAttribute('aria-controls','notebook');
        button.onclick=()=>book.open(notesByRow.get(row),button);
        row.append(button);
      }
      // No private text or selectable count inside the paper.
      button.dataset.count=ids.size;
      button.title='查看本段注释（'+ids.size+' 条）';
      button.setAttribute('aria-label',button.title);
    }
  }

  // Native text highlights do not split text nodes, so article search and copy still work.
  const painted=new Map();
  function paint() {
    const sets={};
    for(const c of Object.keys(colors)) sets[c]=[];
    sets.noted=[];
    painted.clear();
    notesByRow.clear();
    for(const node of all('#article [data-ink],#guide-list [data-ink]')) {
      delete node.dataset.ink;
      node.classList.remove('ink-noted');
    }
    for(const item of items.values()) {
      for(const ref of citations(item.note)) {
        const block=blocks.get(ref.key);
        const row=block && noteRow(block);
        if(!row) continue;
        if(!notesByRow.has(row)) notesByRow.set(row,new Set());
        notesByRow.get(row).add(item.id);
      }
      for(const part of locate(item)) {
        if(!part) continue;
        if(item.note.trim()) {
          const row=noteRow(part.b);
          if(row) {
            if(!notesByRow.has(row)) notesByRow.set(row,new Set());
            notesByRow.get(row).add(item.id);
          }
        }
        if(!painted.has(part.b.key)) painted.set(part.b.key,[]);
        // Typing updates the note without repainting. Cache its location, not the note text.
        painted.get(part.b.key).push({id:item.id,runs:part.runs});
        for(const run of part.runs) {
          if(run instanceof Range) {
            sets[item.color].push(run);
            if(item.note.trim()) sets.noted.push(run);
          } else {
            run.dataset.ink=item.color;
            run.classList.toggle('ink-noted',!!item.note.trim());
          }
        }
      }
    }
    syncMarkers();
    if(native) {
      for(const [name,ranges] of Object.entries(sets)) {
        const group=new Highlight(...ranges);
        group.priority=name==='noted'?-1:-2;
        CSS.highlights.set('ink-'+name,group);
      }
    } else redraw();
  }
  // Older engines without CSS Highlights get a noninteractive background for visible text.
  let frame=0;
  function redraw() {
    if(frame) return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      const layer=$('#ink-layer');
      layer.replaceChildren();
      for(const [key,entries] of painted) {
        if(!visible(blocks.get(key))) continue;
        for(const {id,runs} of entries) for(const run of runs) {
          if(!(run instanceof Range)) continue;
          const item=items.get(id);
          for(const r of run.getClientRects()) {
            if(r.bottom<0 || r.top>innerHeight) continue;
            const mark=document.createElement('span');
            mark.dataset.ink=item.color;
            mark.classList.toggle('ink-noted',!!item.note.trim());
            mark.style.cssText='left:'+r.left+'px;top:'+r.top+'px;width:'+r.width+'px;height:'+r.height+'px';
            layer.append(mark);
          }
        }
      }
    });
  }
  if(!native) {
    const layer=document.createElement('div');
    layer.id='ink-layer';
    layer.setAttribute('aria-hidden','true');
    document.body.append(layer);
    const observer=new ResizeObserver(redraw);
    for(const root of sources) observer.observe(root);
    $('#guide-list').addEventListener('scroll',redraw,{passive:true});
    addEventListener('scroll',redraw,{passive:true});
  }

  function swatches(selected) {
    return Object.entries(colors).map(([c,name])=>'<button data-color="'+c+'" aria-label="'+name+'色高亮" title="'+name+'色高亮" aria-pressed="'+(selected===c)+'">'+icon('check')+'</button>').join('');
  }
  function setColor(group,c) {
    for(const btn of all('button[data-color]',group)) btn.setAttribute('aria-pressed',btn.dataset.color===c);
  }
  function title(item,source) {
    const b=source||locate(item).find(Boolean)?.b||blocks.get(firstPart(item)?.key);
    if(!b) return item.parts.length?'未找到原句':'独立注释';
    const {place,language}=b;
    const mixed=!source && language && locate(item).some(x=>x?.b.language && x.b.language!==language);
    const label=mixed?'中英对照':language==='en'?'英文':language==='zh'?'中文':place.label;
    return place.section+' · '+label+' · P. '+place.page;
  }
  function quote(item) {
    return item.parts.map((part,i)=>locate(item)[i]?inline(part.text,false):esc(part.text)).join('<br>');
  }
  // Both editors autosave plain text, including newlines and TeX typed by the reader.
  function noteField(host,state,done) {
    const shortcut=window.readerPaths?.shortcut || ((k,sp)=>'⌘'+(sp?' ':'')+k);
    host.innerHTML='<div class="memo-box"><textarea rows="3" aria-label="注释内容" placeholder="写下想法、问题或推导…"></textarea>'+
      '<div><small role="status"></small><button title="完成  '+shortcut('Enter',true)+'">完成</button></div></div>';
    const field=$('textarea',host);
    field.value=state.item.note;
    let touched=items.has(state.item.id);
    store.editMemo(host,text=>{
      if(!touched && !items.has(state.item.id) && !text.trim()) return 'empty';
      touched=true;
      state.item={...state.item,note:text};
      if(state===active) $('#erase-ink').hidden=false;
      return put(state.item);
    },done,'注释');
    field.setSelectionRange(field.value.length,field.value.length);
  }

  // Selection palette. Do not steal focus while the reader is still dragging the selection.
  let active=null, dragging=false, pending=0;
  const group=$('.swatches',tool);
  const share=window.createChatShare({$,icon,paper,store,resolve,toast,position:positionTool,close:closeTool,selection(){
    if(!active) return;
    // Copying or dragging the excerpt can move the browser selection into the panel.
    active.pinned=true;
    return active.item.parts;
  }});
  api.draft=share.draft;
  const extra=window.createSelectionChat({$,icon,tool,panel,share,ordered,queue:queueSelection,
    annotation(el) {
      const id=editor.contains(el)?active?.item.id:el.closest('[data-entry]')?.dataset.entry;
      if(!id) return;
      const item=editor.contains(el)?active.item:items.get(id);
      const refs=item?.parts.map(p=>blocks.get(p.key)).filter(Boolean);
      return {id,anchor:refs?.[0]?.place.id,origin:refs?.length?share.describe(refs):null};
    }});
  $('#add-chat').onclick=()=>{if(!extra.open()) share.togglePassage();};
  function closeTool(clear=true) {
    extra.close();
    book.closePicker();
    setLane('');
    if(!active) return;
    share.hide();
    active.surface?.destroy();
    active=null;
    tool.hidden=true;
    editor.replaceChildren();
    if(clear) getSelection().removeAllRanges();
  }
  function positionTool() {
    extra.position();
    if(!active) return;
    const viewport=window.visualViewport, pad=9;
    const top=$('.top').getBoundingClientRect().bottom+pad;
    const bottom=(viewport?viewport.height+viewport.offsetTop:innerHeight)-pad;
    const rect=active.rect;
    const h=tool.offsetHeight,w=tool.offsetWidth;
    const pane=$('#notebook');
    const inGuide=blocks.get(active.item.parts[0]?.key)?.place.node.matches('.note');
    const right=(!pane.hidden && !inGuide && innerWidth>980)?pane.getBoundingClientRect().left:innerWidth;
    const left=Math.max(pad,Math.min(right-w-pad,rect.left+(rect.width-w)/2));
    const below=rect.bottom+10, above=rect.top-h-10;
    const y=(active.forward && below+h<=bottom) || above<top ? below : above;
    const compact=innerWidth<=600 || matchMedia('(pointer: coarse)').matches;
    tool.style.left=(compact?(innerWidth-w)/2:left)+'px';
    const dock=(!pane.hidden && !inGuide && innerWidth<=980)?pane.getBoundingClientRect().top:bottom;
    tool.style.top=(compact && dock===bottom?Math.max(pad,bottom-h-8):Math.max(top,Math.min(y,dock-h-4)))+'px';
  }
  function editSelection() {
    share.hide();
    book.closePicker();
    const state=active;
    if(book.editing(state.item.id)) {closeTool();book.edit(state.item);return;}
    editor.hidden=false;
    $('#annotate').hidden=true;
    setColor(group,state.item.color);
    editor.innerHTML='<div class="ink-excerpt" data-color="'+state.item.color+'">'+quote(state.item)+'</div><div class="field"></div>';
    const host=$('.field',editor);
    noteField(host,state,()=>closeTool());
    book.previewQuick(host,state);
    positionTool();
  }
  function displayTool(item,rect,forward=false) {
    share.hide();
    book.closePicker();
    book.citeLabel();
    active?.surface?.destroy();
    active={item,rect,forward};
    const editing=items.has(item.id);
    tool.hidden=false;
    editor.hidden=true;
    $('#annotate').hidden=false;
    $('#erase-ink').hidden=!editing;
    const place=blocks.get(item.parts[0]?.key)?.place;
    api.onselect?.(place,item.parts.some(p=>blocks.get(p.key)?.place!==place));
    group.innerHTML=swatches(editing?item.color:null);
    if(editing && item.note.trim()) editSelection();
    else positionTool();
  }
  function selectedEdge(parts,reversed) {
    // The native range's rectangles can include nonselectable text in the other column.
    const pane=$('#notebook'), inGuide=article.dataset.selecting==='guide';
    const bounds=inGuide?$('#guide-list').getBoundingClientRect():null;
    const top=bounds?.top??$('.top').getBoundingClientRect().bottom;
    const docked=!pane.hidden && matchMedia('(max-width:980px)').matches;
    const bottom=bounds?.bottom??(docked?pane.getBoundingClientRect().top:innerHeight);
    for(const part of reversed?parts:[...parts].reverse()) {
      const runs=resolve(part)?.runs||[];
      for(const run of reversed?runs:runs.reverse()) {
        const rects=Array.from(run.getClientRects()).filter(r=>r.width>1 && r.height>2 && r.bottom>top && r.top<bottom);
        if(rects.length) return reversed?rects[0]:rects.at(-1);
      }
    }
  }
  function onSelection() {
    if(dragging || extra.update()) return;
    if(panel.open || share.open || !$('#cite-choices').hidden || (active && !editor.hidden)) return;
    const selection=getSelection();
    if(!selection.rangeCount || selection.isCollapsed) {
      // Clicking a highlight or returning from the chat menu moves the caret.
      if(!active?.pinned) closeTool(false);
      return;
    }
    const range=selection.getRangeAt(0);
    if(!inSource(range.commonAncestorContainer)) return closeTool(false);
    if(!article.dataset.selecting) setLane(selectionLane(range));
    const parts=selectedParts(range);
    if(!parts.length) return closeTool(false);
    // Keep the toolbar near the active end, including a selection that spans screens.
    const reversed=selection.focusNode===range.startContainer && selection.focusOffset===range.startOffset;
    const rect=selectedEdge(parts,reversed);
    if(!rect) {tool.hidden=true;return;}
    const existing=[...items.values()].find(item=>item.parts.length===parts.length &&
      item.parts.every((p,i)=>p.key===parts[i].key && p.text===parts[i].text && p.from===parts[i].from));
    displayTool(existing||fresh(parts),rect,!reversed);
  }
  function queueSelection() {
    clearTimeout(pending);
    pending=setTimeout(onSelection,55);
  }
  document.addEventListener('selectionchange',queueSelection);
  // Copy must also work before the palette appears. Encode KaTeX once and
  // avoid the whitespace left by non-selectable siblings in native text.
  document.addEventListener('copy',e=>{
    const selection=getSelection();
    if(!e.clipboardData || e.defaultPrevented || e.target.closest?.('textarea,input,[contenteditable]') ||
       !selection.rangeCount || selection.isCollapsed) return;
    const range=selection.getRangeAt(0);
    if(!inSource(range.commonAncestorContainer)) return;
    const parts=selectedParts(range);
    if(!parts.length) return;
    // Native copy includes both KaTeX layers. Preserve normal text and spaces.
    if(parts.length===1 && blocks.get(parts[0].key).node.contains(range.commonAncestorContainer) &&
       !resolve(parts[0])?.runs.some(run=>run instanceof Element)) return;
    e.clipboardData.setData('text/plain',share.plainText(parts));
    e.preventDefault();
  });
  document.addEventListener('pointerdown',e=>{
    if(extra.contains(e.target)) return;
    clearTimeout(pending);
    extra.close();
    if(tool.contains(e.target) && !editor.contains(e.target)) return;
    if(!tool.contains(e.target)) closeTool(false);
    dragging=inSource(e.target) || extra.supports(e.target);
    if(inSource(e.target)) setLane(lane(e.target,e.clientX));
  });
  document.addEventListener('pointerup',()=>{
    if(dragging) {dragging=false;queueSelection();}
  });
  document.addEventListener('pointercancel',()=>{dragging=false;queueSelection();});
  document.addEventListener('dragend',()=>{dragging=false;queueSelection();});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape' || e.isComposing || e.defaultPrevented || !active) return;
    e.preventDefault();
    if(share.open) {
      share.hide();
      positionTool();
      ($('#ink-tool .ink-edit:not([hidden]) .cm-content') || $('#add-chat')).focus({preventScroll:true});
    } else closeTool();
  });
  function onScroll() {
    if(!active || !editor.hidden || share.open) return;
    if(items.has(active.item.id)) closeTool();
    else queueSelection();
  }
  addEventListener('scroll',onScroll,{passive:true});
  $('#guide-list').addEventListener('scroll',onScroll,{passive:true});
  addEventListener('resize',positionTool);
  window.visualViewport?.addEventListener('resize',positionTool);
  tool.onmousedown=e=>{if(e.target.closest('.ink-buttons button')) e.preventDefault();};
  group.onclick=e=>{
    const button=e.target.closest('button');
    if(!button || !active) return;
    share.hide();
    book.closePicker();
    lastColor=button.dataset.color;
    write('inkColor',lastColor);
    active.item={...active.item,color:lastColor};
    put(active.item);
    if(editor.hidden) {
      closeTool();
      if(!api.local) toast('仅本次有效，请到注释里备份');
    } else {
      setColor(group,lastColor);
      $('.ink-excerpt',editor).dataset.color=lastColor;
      $('#erase-ink').hidden=false;
      positionTool();
    }
  };
  $('#annotate').onclick=editSelection;
  function cite(choose) {
    if(!active?.item.parts.length) return;
    active.pinned=true;
    share.hide();
    book.citeInto(active.item.parts,choose);
  }
  $('#cite-note').onclick=()=>cite(false);
  $('#cite-other').onclick=()=>cite(true);
  $('#close-ink').onclick=()=>closeTool();
  $('#erase-ink').onclick=()=>{
    const item=active.item;
    closeTool();
    remove(item);
  };
  function underPointer(e) {
    const block=e.target.closest('[data-passage]');
    if(!block || e.target.closest('a,button')) return;
    const entries=painted.get(block.dataset.passage);
    if(!entries) return;
    for(let i=entries.length-1;i>=0;i--) {
      for(const run of entries[i].runs) {
        for(const rect of run.getClientRects()) {
          if(e.clientX>=rect.left && e.clientX<=rect.right && e.clientY>=rect.top && e.clientY<=rect.bottom)
            return {id:entries[i].id,rect};
        }
      }
    }
  }
  for(const root of sources) {
    root.addEventListener('pointermove',e=>{
      if(e.pointerType==='mouse') root.classList.toggle('over-ink',!dragging && !!underPointer(e));
    });
    root.addEventListener('click',openHighlight);
  }
  function openHighlight(e) {
    if(!getSelection().isCollapsed) return;
    const hit=underPointer(e);
    const item=hit && items.get(hit.id);
    if(item) {
      e.preventDefault();
      clearTimeout(pending);
      displayTool(item,hit.rect);
      active.pinned=true;
    }
  }

  // Navigate to the actual selected line, including a hidden language, folded derivation or caption.
  function goTo(item,locations=locate(item)) {
    const first=locations.find(Boolean);
    if(!first) return;
    const {b,runs}=first;
    const hidden=locations.find(x=>x?.b.language && x.b.language!==document.body.dataset.mode);
    jump(b.id,{language:hidden?.b.language||b.language});
    const rect=runs[0]?.getClientRects()[0];
    if(rect && !b.node.closest('#reader-guide') && (rect.top<$('.top').offsetHeight || rect.top>innerHeight*.6)) scrollBy(0,rect.top-innerHeight*.32);
    if(native) {
      const focus=new Highlight(...runs.filter(r=>r instanceof Range));
      CSS.highlights.set('ink-focus',focus);
      setTimeout(()=>{if(CSS.highlights.get('ink-focus')===focus) CSS.highlights.delete('ink-focus');},2000);
    }
  }

  function follow(id,anchor,itemId,source) {
    const ref=citations(source??(items.get(itemId)?.note||active?.item.note||'')).find(p=>p.key+':'+p.from===anchor);
    const part=ref && resolve(ref);
    if(part) goTo(null,[part]);
    else if(document.getElementById(id)) jump(id,{language:ref&&blocks.get(ref.key)?.language});
    else toast('原句未找到，已保留引文');
  }
  const book=window.createNotebook({$,all,esc,icon,store,toast,sidebar,paper,download,
    items,blocks,sorted,swatches,setColor,quote,title,fresh,remove,put,noteField,goTo,follow,
    filter,query,closeTool,positionTool,colors});
  $('#export-md').onclick=()=>{
    const url=paper.sourceUrl || (paper.arxiv?'https://arxiv.org/abs/'+paper.arxiv:paper.doi?'https://doi.org/'+paper.doi:'');
    const lines=['# '+(paper.translation||paper.title),''];
    if(paper.translation) lines.push(paper.title,'');
    lines.push([paper.journal,paper.version,url&&'[原文]('+url+')'].filter(Boolean).join(' · '),'');
    // Keep comparisons such as $\mu_B>0$ intact inside Markdown math.
    const safe=s=>s.replace(/\$\$[\s\S]+?\$\$|\$[^$\n]+\$|[<>]/g,t=>t==='<'?'&lt;':t==='>'?'&gt;':t);
    for(const x of sorted()) {
      lines.push('## '+title(x)+(x.parts.length?' · '+colors[x.color]+'色高亮':''),'');
      for(const p of x.parts) lines.push('> '+safe(p.text).replaceAll('\n','\n> '),'');
      if(x.note.trim()) lines.push(safe(x.note),'');
    }
    download(paper.id+paper.version+'-注释摘录.md',lines.join('\n'),'text/markdown;charset=utf-8');
  };

  const initial=store.notes.initial;
  if(Array.isArray(initial)) for(const item of initial) if(valid([item])) items.set(item.id,item);
  updateCounts();
  paint();
  book.render();
  return api;
};
