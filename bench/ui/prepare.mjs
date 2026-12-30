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
  flowbite:[...tw,'flowbite-svelte@1.33.1','flowbite@3.1.2']
}[kind];
if(!deps.length)process.exit(0);
run('npm',['install','--save-dev','--save-exact','--ignore-scripts','--no-audit','--no-fund',...deps],{stdio:'inherit'});
const after=lock();
for(const key of ['svelte','vite','@sveltejs/kit','@sveltejs/adapter-static'])
  assert.equal(before['node_modules/'+key].version,after['node_modules/'+key].version);
console.log('LOCK_DELTA',Object.keys(after).length-Object.keys(before).length);
let wiki=text('Wiki.svelte');
const label="{t('Hide portrait from players','Скрыть портрет от игроков')}";
const title="{t('Create from template','Создать по шаблону')} · {templates.length}";
const checked='draft.frontmatter.hidePortraitFromPlayers';
let imports='',panel='',toggle='';
let css='';
if(kind==='shadcn') {
  // Pin the upstream MIT registry source and retain its notice in this test checkout.
  const base='https://raw.githubusercontent.com/huntabyte/shadcn-svelte/bca34ee5996de4a66df8be376961b09a1d95cdb2/';
  const file=path=>run('curl',['-fsSL','--retry','3',base+path],{encoding:'utf8'});
  mkdirSync('src/lib',{recursive:true});
  write('src/lib/LICENSE.md',file('LICENSE.md'));
  for(const name of ['switch','collapsible','collapsible-content','collapsible-trigger']){
    const code=file('docs/src/lib/registry/ui/'+name.split('-')[0]+'/'+name+'.svelte');
    console.log(name,createHash('sha256').update(code).digest('hex'));
    write('src/lib/'+name+'.svelte',code.replace('$lib/utils.js','./utils.js'));
  }
  write('src/lib/utils.ts',"import {clsx,type ClassValue} from 'clsx';import {twMerge} from 'tailwind-merge';export const cn=(...v:ClassValue[])=>twMerge(clsx(v));export type WithoutChildrenOrChild<T>=Omit<T,'children'|'child'>;");
  imports="import SwitchRoot from './src/lib/switch.svelte';import Root from './src/lib/collapsible.svelte';import Trigger from './src/lib/collapsible-trigger.svelte';import Content from './src/lib/collapsible-content.svelte';";
}
if(kind==='bits'||kind==='shadcn'){
  if(kind==='bits')imports='import {Collapsible, Switch} from "bits-ui";';
  const prefix=kind==='bits'?'Collapsible.':'';
  panel='<'+prefix+'Root><'+prefix+'Trigger data-templates>'+title+'</'+prefix+'Trigger><'+prefix+'Content>BODY</'+prefix+'Content></'+prefix+'Root>';
  const tag=kind==='bits'?'Switch.Root':'SwitchRoot';
  toggle='<div><'+tag+' id="portrait" name="hidePortrait" disabled={saving} aria-labelledby="portrait-title" bind:checked={'+checked+'}>'+(kind==='bits'?'<Switch.Thumb/>':'')+'</'+tag+'><label id="portrait-title" for="portrait">'+label+'</label></div>';
  css='#portrait{display:inline-flex;align-items:center;justify-content:flex-start;min-width:64px;padding:6px;border:1px solid var(--line);background:var(--card)} #portrait:focus-visible{outline:3px solid var(--accent)} #portrait span{display:block;width:20px;height:20px;background:var(--accent);border-radius:50%} #portrait[aria-checked=true]{justify-content:flex-end;background:var(--accent)} #portrait[aria-checked=true] span{background:var(--paper)}';
}
if(kind==='skeleton'){
  imports='import {Accordion,Switch} from "@skeletonlabs/skeleton-svelte";';
  panel='<Accordion collapsible><Accordion.Item value="templates"><h3><Accordion.ItemTrigger data-templates>'+title+'</Accordion.ItemTrigger></h3><Accordion.ItemContent>BODY</Accordion.ItemContent></Accordion.Item></Accordion>';
  toggle='<Switch name="hidePortrait" disabled={saving} checked={!!'+checked+'} onCheckedChange={d=>{if(draft) '+checked+'=d.checked}}><Switch.Control><Switch.Thumb/></Switch.Control><Switch.Label>'+label+'</Switch.Label><Switch.HiddenInput/></Switch>';
}
if(kind==='skeleton'){
  panel='<div data-theme="cerberus">'+panel+'</div>';
  toggle='<div data-theme="cerberus">'+toggle+'</div>';
}
if(kind==='flowbite'){
  imports='import {Accordion,AccordionItem,Toggle} from "flowbite-svelte";';
  panel='<Accordion><AccordionItem>{#snippet header()}'+title+'{/snippet}BODY</AccordionItem></Accordion>';

  toggle='<div class="trial-flow"><Toggle name="hidePortrait" color="red" disabled={saving} bind:checked={'+checked+'}>'+label+'</Toggle></div>';
  css='.trial-flow{position:relative;min-width:0} .trial-flow input.sr-only{width:1px;min-height:1px;padding:0} .trial-flow:focus-within{outline:2px solid var(--accent)}';
}
if(deps.includes(tw[0])){
  write('vite.config.js',"import tailwindcss from '@tailwindcss/vite';\n"+text('vite.config.js').replace('plugins: [','plugins: [tailwindcss(),'));
  css='@import "tailwindcss" source(none);\n'+(kind==='skeleton'?'@import "@skeletonlabs/skeleton";\n@import "@skeletonlabs/skeleton/themes/cerberus";\n@source "./node_modules/@skeletonlabs/skeleton-svelte/dist";\n':kind==='flowbite'?'@plugin "flowbite/plugin";\n@source "./node_modules/flowbite-svelte/dist";\n':'@source "./src/lib";\n')+'@source "./Wiki.svelte";\n@custom-variant dark (&:where([data-theme="dark"],[data-theme="dark"] *));\n'+css;
}
write('trial.css',css);
assert.ok(wiki.includes(title)&&wiki.includes(label));
wiki=wiki.replace('<script lang="ts">','<script lang="ts">\n  '+imports+'\n  import "./trial.css";')
  .replace(/<details>\s*<summary>.*?<\/summary>([\s\S]*?)<\/details>/,(_,body)=>panel.replace('BODY',body))
  .replace(/<label><input type="checkbox" name="hidePortrait"[\s\S]*?<\/label>/,toggle)
  .replace(/  summary \{[^}]*\}/,'').replace(/  input\[type="checkbox"\] \{[^}]*\}/,'');
assert.ok(wiki.includes(toggle)&&!wiki.includes('<details>'));
write('Wiki.svelte',wiki);
