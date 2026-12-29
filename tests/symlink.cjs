'use strict';
const fs=require('node:fs');

// Windows without Developer Mode can deny symlink creation to ordinary users.
module.exports=function tryLink(target,link) {
  try {
    fs.symlinkSync(target,link);
    return true;
  } catch(error) {
    if(process.platform!=='win32'||error.code!=='EPERM') throw error;
    console.warn('SKIP file symlink check (Windows permission denied)');
    return false;
  }
};
