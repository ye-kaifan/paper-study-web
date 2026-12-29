'use strict';
// URI paths use forward slashes even when the file picker uses drive letters.
// Keep the server's native paths for the clipboard and quoted sources.
window.readerPaths=(()=>{
  function fromURL(url) {
    if(url.protocol!=='file:' || /%2f|%5c|%00/i.test(url.pathname)) return '';
    let path;
    try { path=decodeURIComponent(url.pathname); } catch { return ''; }
    if(url.hostname) return '\\\\'+url.hostname+path.replaceAll('/','\\');
    if(/^\/[a-z]:\//i.test(path)) return path.slice(1).replaceAll('/','\\');
    return path;
  }
  function matchesRoot(url,root) {
    if(!root || typeof root!=='string') return false;
    const windows=/^(?:[a-z]:[\\/]|\\\\)/i.test(root);
    const normalize=path=>windows?path.replaceAll('\\','/').normalize().toLowerCase():path.normalize();
    return normalize(fromURL(url))===normalize(root).replace(/\/$/,'')+'/index.html';
  }
  const basename=path=>path.split(/[\\/]/).pop();
  const platform=navigator.userAgentData?.platform || navigator.platform;
  const mac=/Mac|iPad|iPhone/i.test(platform);
  const manager=/Mac/i.test(platform)?'访达':/^Win/i.test(platform)?'资源管理器':'文件管理器';
  const shortcut=(key,space=false)=>mac?'⌘'+(space?' ':'')+key:'Ctrl+'+key;
  return {fromURL,matchesRoot,basename,manager,mac,shortcut};
})();
