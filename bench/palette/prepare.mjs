// Only in a disposable Actions checkout. Never ship these modifications.
import {readFileSync as read, writeFileSync as write, mkdirSync} from 'node:fs';
import {execFileSync as run} from 'node:child_process';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const kind=process.argv[2];
assert.equal(process.env.GITHUB_ACTIONS,'true');
process.chdir('m3/web');
const text=path=>read(path,'utf8');
const lock=()=>JSON.parse(text('package-lock.json')).packages;
const before=lock();
const bits=['bits-ui@2.24.3','@internationalized/date@3.12.4'];
const tw=['tailwindcss@4.3.5','@tailwindcss/vite@4.3.5'];
const deps={
  native:[],bits,shadcn:[...bits,...tw,'clsx@2.1.1','tailwind-merge@3.7.3'],
  skeleton:[...tw,'@skeletonlabs/skeleton@5.0.7','@skeletonlabs/skeleton-svelte@5.0.7'],
  melt:['melt@0.44.0','@floating-ui/dom@1.8.1']
}[kind];
if(deps.length)run('npm',['install','--save-dev','--save-exact','--ignore-scripts','--no-audit','--no-fund',...deps],{stdio:'inherit'});
const after=lock();
for(const key of ['svelte','vite','@sveltejs/kit','@sveltejs/adapter-static'])
  assert.equal(before['node_modules/'+key].version,after['node_modules/'+key].version);
console.log('LOCK_DELTA',Object.keys(after).length-Object.keys(before).length);

const original=text('Palette.svelte');
let code=original;
let vendor='',glue='',css='',script='',start='',end='';
const label="{t('Jump to','Перейти')}";
const title='aria-label="'+label+'"';
const close='visible=false';
const registry=kind==='shadcn';
const components=registry||kind==='bits'||kind==='skeleton';
if(registry){
  const base='https://raw.githubusercontent.com/huntabyte/shadcn-svelte/bca34ee5996de4a66df8be376961b09a1d95cdb2/';
  const file=path=>run('curl',['-fsSL','--retry','3',base+path],{encoding:'utf8'});
  mkdirSync('src/lib',{recursive:true});
  write('src/lib/LICENSE.md',file('LICENSE.md'));
  for(const name of ['dialog','dialog-overlay','dialog-content','dialog-portal']){
    let source=file('docs/src/lib/registry/ui/dialog/'+name+'.svelte');
    console.log('UPSTREAM',name,createHash('sha256').update(source).digest('hex'));
    // Keep the existing localized close button. Omit the optional icon and button subtrees.
    source=source.replace(/^\s*import (IconPlaceholder|\{ Button \}).*$/gm,'')
      .replace(/\s*showCloseButton[?: =].*$/gm,'')
      .replace(/\{#if showCloseButton\}[\s\S]*?\{\/if\}/,'')
      .replace('$lib/utils.js','./utils.js');
    vendor+=source;
    write('src/lib/'+name+'.svelte',source);
  }
  const util="import {clsx,type ClassValue} from 'clsx';\nimport {twMerge} from 'tailwind-merge';\nexport const cn=(...v:ClassValue[])=>twMerge(clsx(v));\nexport type WithoutChildrenOrChild<T>=Omit<T,'children'|'child'>;";
  write('src/lib/utils.ts',util);
  glue+=util;
}
if(deps.includes(tw[0])){
  const config="import tailwindcss from '@tailwindcss/vite';\n";
  write('vite.config.js',config+text('vite.config.js').replace('plugins: [','plugins: [tailwindcss(),'));
  glue+=config+'tailwindcss(),\n';
  css+='@import "tailwindcss" source(none);\n'+(registry?'@source "./src/lib";\n':'@import "@skeletonlabs/skeleton";\n@import "@skeletonlabs/skeleton/themes/cerberus";\n@source "./node_modules/@skeletonlabs/skeleton-svelte/dist";\n')+'@source "./Palette.svelte";\n@custom-variant dark (&:where([data-theme="dark"],[data-theme="dark"] *));\n';
}
if(kind==='melt'){
  script='  import {Dialog} from "melt/builders";\n  const modal=new Dialog({closeOnOutsideClick:false});\n';
  code=code.replace('dialog.showModal();','modal.open=true;').replaceAll('dialog.close()','modal.open=false')
    .replace('<dialog bind:this={dialog}', '<dialog {...modal.content} bind:this={dialog}')
    .replace(/    if \(dialog.open && event.key==='Escape'.*\n/,'');
}
if(components){
  const sk=kind==='skeleton';
  script+=registry?'  import Root from "./src/lib/dialog.svelte";\n  import Content from "./src/lib/dialog-content.svelte";\n'
    :sk?'  import {Dialog,Portal} from "@skeletonlabs/skeleton-svelte";\n':'  import {Dialog} from "bits-ui";\n';
  script+='  let visible=$state(false);\n  import "./panel.css";\n';
  const cls='class="trial-modal" '+title;
  if(sk){
    start='<Dialog open={visible} onOpenChange={e=>visible=e.open} initialFocusEl={()=>input} closeOnInteractOutside={false}>\n  <Portal><div data-theme="cerberus">\n    <Dialog.Backdrop class="trial-shade"/>\n    <Dialog.Positioner><Dialog.Content '+cls+'>';
    end='</Dialog.Content></Dialog.Positioner>\n  </div></Portal>\n</Dialog>';
  }else{
    const props=cls+' interactOutsideBehavior="ignore"';
    start=registry?'<Root bind:open={visible}>\n  <Content '+props+'>':'<Dialog.Root bind:open={visible}>\n  <Dialog.Portal><Dialog.Overlay class="trial-shade"/>\n    <Dialog.Content '+props+'>';
    end=registry?'</Content>\n</Root>':'</Dialog.Content>\n  </Dialog.Portal>\n</Dialog.Root>';
  }
  if(registry)script+='  import {Dialog} from "bits-ui";\n';
  start+='<Dialog.Title class="trial-title">'+label+'</Dialog.Title>';
  css+='.trial-title{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}\n';
  css+='.trial-modal{position:fixed;inset:auto;top:50%;left:50%;translate:-50% -50%;z-index:51;margin:0;padding:1em;overflow:auto;'+original.match(/  dialog \{(.*)\}/)[1]+'}\n.trial-shade,[data-slot="dialog-overlay"]{position:fixed;inset:0;z-index:50;background:#12121599}\n';
  write('panel.css',css);
  code=code.replace('dialog: HTMLDialogElement, input','input')
    .replace('dialog.showModal();\n    input.focus();','visible=true;')
    .replaceAll('dialog.close()',close)
    .replace(/    if \(dialog.open && event.key==='Escape'.*\n/,'')
    .replace('dialog.open &&','visible &&')
    .replace('dialog.querySelectorAll','input.closest(\'[role="dialog"]\')!.querySelectorAll')
    .replace(/<dialog bind:this=.*\n/,start+'\n').replace('</dialog>',end)
    .replace(/^  dialog.*$/gm,'');
}
code=code.replace('<script lang="ts">\n','<script lang="ts">\n'+script);
write('Palette.svelte',code);
const count=s=>({lines:s.split('\n').filter(l=>l.trim()).length,bytes:Buffer.byteLength(s)});
const metrics={kind,direct:deps.length,lockDelta:Object.keys(after).length-Object.keys(before).length,
  owned:count(code+css+glue),copied:count(vendor),integration:count(css+glue),
  changed:run('git',['diff','--numstat','--','Palette.svelte'],{encoding:'utf8'}).trim()};
console.log('EFFORT',JSON.stringify(metrics));
write('../../bench/ui/metrics.json',JSON.stringify(metrics,null,2));
