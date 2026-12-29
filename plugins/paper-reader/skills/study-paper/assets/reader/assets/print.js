'use strict';

// Only the title block and paper sections belong on paper. Make a temporary
// copy so printing cannot change the reader's language, notes or scroll state.
window.installPaperPrint=function(paper) {
  const link=document.getElementById('export-pdf');
  const original=paper.bilingual===false;
  const edition=original?'原文打印版':'中英对照';
  const name=(paper.topic||paper.id).replace(/[\\/:*?"<>|#%]/g,'-')+'-'+edition+'.pdf';
  if(original) {
    link.dataset.original='';
    link.title='导出原文打印版 PDF · A4';
    link.setAttribute('aria-label','导出原文打印版 PDF');
    link.querySelector('span').textContent='导出打印版';
  }
  link.href='assets/print/'+name;
  link.download=name;
  const standalone=location.search==='?print';
  // Appendices can be on either side of the bibliography. Mark only their
  // own sections, so citations and later main sections remain untouched.
  const sections=document.querySelectorAll('#article > section');
  for(const section of sections) {
    const headings=section.querySelectorAll('.section-title h2');
    if(/^(?:sec-)?append(?:ix|ices)(?:-|$)/i.test(section.id) ||
       Array.from(headings).some(h=>/^(?:附录|附錄|appendix\b|appendices\b)/i.test(h.textContent.trim()))) {
      section.dataset.appendix='';
    }
  }
  function printOption(id,label,available) {
    if(standalone || !available) return null;
    const option=document.createElement('label');
    const input=document.createElement('input');
    input.type='checkbox';
    input.id=id;
    input.autocomplete='off';
    option.className='print-option';
    option.append(label,input);
    option.title='勾选后通过打印窗口存为 PDF 或直接打印';
    document.getElementById('settings').append(option);
    return input;
  }
  const appendices=printOption('print-appendices','导出时包含附录',document.querySelector('#article > section[data-appendix]'));
  const refsOption=printOption('print-references','导出时包含参考文献',document.querySelector('#article details.bibliography'));
  link.onclick=e=>{
    if(!paper.nativePrint && !appendices?.checked && !refsOption?.checked) return;
    e.preventDefault();
    window.print();
  };
  const style=document.createElement('style');
  style.textContent='@page { @bottom-left { content: '+JSON.stringify(paper.topic||paper.id)+'; } }';
  document.head.append(style);
  let copy;
  function create() {
    if(copy) return;
    copy=document.createElement('div');
    copy.id='print-copy';
    if(original) copy.classList.add('original');
    const front=document.querySelector('.front').cloneNode(true);
    front.querySelector('.publication').dataset.edition=edition;
    front.querySelectorAll('.art,svg').forEach(el=>el.remove());
    const authors=document.createElement('div');
    authors.className='print-authors';
    authors.textContent=paper.authors.join('  ·  ');
    front.querySelector('#authors').replaceWith(authors);
    const source=document.createElement('div');
    source.className='print-source';
    source.textContent=[paper.doi && 'DOI '+paper.doi,paper.license].filter(Boolean).join('　');
    if(source.textContent) front.append(source);
    copy.append(front);
    for(const section of sections) {
      if(section.hasAttribute('data-appendix') && !appendices?.checked) continue;
      copy.append(section.cloneNode(true));
    }
    for(const refs of copy.querySelectorAll('details.bibliography')) {
      if(refsOption?.checked) {
        refs.replaceWith(...refs.querySelectorAll('.ref'));
        continue;
      }
      // @references occupies one unit.
      const section=refs.closest('section');
      refs.closest('.unit').remove();
      if(!section.querySelector('.unit')) section.remove();
    }
    copy.querySelectorAll('details,.guide-marker,.note-marker,.page svg,.katex-mathml,.width-handle').forEach(el=>el.remove());
    for(const figure of copy.querySelectorAll('figure')) {
      const img=figure.querySelector('img');
      // Use the original width in PDF points, independent of raster resolution.
      const box=paper.clips?.[figure.id];
      if(box && box[3]-box[1]>=360) img.classList.add('wide');
      figure.querySelector('button').replaceWith(img);
    }
    copy.querySelectorAll('button.citation').forEach(btn=>btn.replaceWith(btn.textContent));
    copy.querySelectorAll('.located,.at-hit').forEach(el=>el.classList.remove('located','at-hit'));
    for(const el of copy.querySelectorAll('[data-ink]')) {
      delete el.dataset.ink;
      el.classList.remove('ink-noted');
    }
    copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
    // Do not embed machine-specific file links in the exported document.
    for(const a of copy.querySelectorAll('a')) if(!/^https?:\/\//i.test(a.getAttribute('href')||'')) a.removeAttribute('href');
    document.body.append(copy);
  }
  function fit() {
    // Measure with the print fonts and full A4 column widths, never the
    // current browser width or the reader's on-screen equation scale.
    const displays=Array.from(copy.querySelectorAll('.formula .katex-display'));
    for(const el of displays) el.style.removeProperty('font-size');
    const scales=displays.map(el=>Math.min(1,(el.parentElement.clientWidth-2)/el.getBoundingClientRect().width));
    displays.forEach((el,i)=>{if(scales[i]<1) el.style.fontSize=(scales[i]*99)+'%';});
    const unbreakable=Array.from(copy.querySelectorAll('p .katex .base,h2 .katex .base'));
    const wide=unbreakable.map(el=>[el,el.closest('p,h2').clientWidth/el.getBoundingClientRect().width]).filter(([,ratio])=>ratio<1);
    for(const [el,ratio] of wide) el.style.fontSize=(ratio*99)+'%';
  }
  if(standalone) {
    document.title=name.slice(0,-4);
    create();
  }
  addEventListener('beforeprint',()=>{create();fit();});
  addEventListener('afterprint',()=>{copy?.remove();copy=null;});
  return standalone;
};
