# From tests/note-libs run npm ci --ignore-scripts then sh build.sh.
set -eu
cd "$(dirname "$0")"
for item in 'vendor NotePackages' 'math NoteJax'; do
 set -- $item
 ./node_modules/.bin/esbuild "$1.js" --bundle --minify --format=iife --global-name="$2" --outfile="../../plugins/paper-reader/skills/study-paper/assets/reader/assets/note-libs/$1.min.js" --metafile="$1.map.json"
done
node <<'JS'
const fs=require('node:fs'),modules=new Set();
for(const name of ['math','vendor'])for(const file in require('./'+name+'.map.json').inputs)if(file.startsWith('node_modules/')) modules.add(file.split('/')[1]);
let out='Local reader bundles built using esbuild 0.28.2. See tests/note-libs/ for build sources.\n';
for(const mod of modules){
const dir='node_modules/'+mod;
console.log(mod);
out+='\n'+mod+' '+JSON.parse(fs.readFileSync(dir+'/package.json')).version+'\n'+fs.readFileSync(dir+'/'+fs.readdirSync(dir).find(x=>/^license/i.test(x)),'utf8')+'\n';
}
fs.writeFileSync('../../plugins/paper-reader/skills/study-paper/assets/reader/assets/note-libs/LICENSE.txt',out.trimEnd()+'\n');
JS
rm -f vendor.map.json math.map.json
