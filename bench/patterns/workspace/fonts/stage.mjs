import fs from 'node:fs';
const names=['inter','literata','ibm-plex-sans','source-serif-4'];
let css='',js='',licenses='';
const sizes={};
for(const name of names){
 const root='bench/patterns/workspace/fonts/node_modules/@fontsource-variable/'+name;
 licenses+=name+'\n'+fs.readFileSync(root+'/LICENSE','utf8')+'\n\n';
 sizes[name]={};
 for(const part of ['latin','cyrillic']){
  const file=name+'-'+part+'-wght-normal.woff2';
  const bytes=fs.readFileSync(root+'/files/'+file);
  sizes[name][part]=bytes.length;
  const range=part==='latin'?'U+0000-00FF,U+2000-206F,U+20AC,U+2122,U+2190-2199,U+2212,U+FEFF,U+FFFD':'U+0400-045F,U+0490-0491,U+04B0-04B1,U+20BD,U+2116';
  fs.writeFileSync('lab/src/routes/'+file,bytes);
  css+='@font-face{font-family:"'+name+'";font-style:normal;font-weight:400 600;font-display:swap;unicode-range:'+range+';src:url("./'+file+'") format("woff2")}\n';
  js+='globalThis.document.fonts.add(new globalThis.FontFace("'+name+'",Uint8Array.from(atob("'+bytes.toString('base64')+'"),c=>c.charCodeAt(0)),{weight:"400 600",unicodeRange:"'+range+'"}));\n';
 }
}
fs.writeFileSync('results/font-bytes.json',JSON.stringify(sizes,null,2));
fs.writeFileSync('results/LICENSES.txt',licenses);
fs.writeFileSync('lab/src/routes/fonts.css',css);
fs.writeFileSync('lab/embedded.js',js);
