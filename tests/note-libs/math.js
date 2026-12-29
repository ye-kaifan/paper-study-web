import {mathjax} from 'mathjax-full/js/mathjax.js';
import {TeX} from 'mathjax-full/js/input/tex.js';
import {SVG} from 'mathjax-full/js/output/svg.js';
import {liteAdaptor} from 'mathjax-full/js/adaptors/liteAdaptor.js';
import {RegisterHTMLHandler} from 'mathjax-full/js/handlers/html.js';
import 'mathjax-full/js/input/tex/AllPackages.js';
const adaptor=liteAdaptor();
RegisterHTMLHandler(adaptor);
const output=new SVG({fontCache:'none'});
// No HTML, URL, autoload or require extensions. Isolate each conversion.
export function render(source,display) {
  const InputJax=new TeX({
    packages:['base','ams','boldsymbol','braket','physics','mathtools','cancel','cases','newcommand','mhchem','upgreek','textcomp','centernot','bbox','empheq','unicode','extpfeil'],
    maxMacros:600,maxBuffer:12000,formatError(jax,err){throw err;}
  });
  const doc=mathjax.document('',{InputJax,OutputJax:output});
  const node=doc.convert(source,{display,em:16,ex:8,containerWidth:720});
  return adaptor.outerHTML(node);
}
