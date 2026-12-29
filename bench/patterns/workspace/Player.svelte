<script lang="ts">
 import {AppBar} from '@skeletonlabs/skeleton-svelte';
 import Tip from './Tip.svelte';
 import {Box,ScanEye} from '@lucide/svelte';
 import Divider from './Divider.svelte';
 import Heading,{Trail} from './Heading.svelte';
 import Context from './Context.svelte';
 import {tick} from 'svelte';
 import Type,{Appearance} from './Type.svelte';
 import './lab.css';
 type Page={name:string,summary:string,story:string[][],mentions:string[]};
 let {pages,trail=new Trail(),back,appearance=new Appearance(),scale=$bindable(16)}:
 {pages:Page[],trail?:Trail,back?:{label:string,action:()=>void},appearance?:Appearance,scale?:number}=$props();
 let q=$state(''),detail=$derived(back?!!trail.current.reading:trail.current.detail),fold=$state(false),zoom=$state(false);
 let viewport=$state(innerWidth),panel=$state(false),selected=$state(-1);
 let origin:HTMLElement|undefined;
 const side=$derived(panel&&viewport>=1100);
 const items=$derived(pages.filter(p=>page?.mentions.includes(p.name)));
 function open(index:number,button:HTMLElement){origin=button;selected=index;panel=true}
 function close(){
  panel=false;
  const trigger=origin;
  void tick().then(()=>(trigger?.getClientRects().length?trigger:document.querySelector<HTMLElement>('[data-all]'))?.focus({preventScroll:true}));
 }
 const rows=$derived(pages.filter(p=>([p.name,p.summary,...p.story.flat(),...p.mentions].join(' ')).toLowerCase().includes(q.trim().toLowerCase())));
 const page=$derived(back?pages.find(p=>p.name===trail.current.preview)??pages[0]:pages[trail.current.slot]??pages[0]);
 let readerHeight=$state(0),articleHeight=$state(0);
 async function visit(name:string){
  panel=false;
  if(page.name!==name||!(back?trail.current.reading:trail.current.detail)){
   await trail.go(back?{...trail.current,preview:name,reading:true}:{slot:pages.findIndex(p=>p.name===name),detail:true});
  }
  detail=true;
 }
 $effect(()=>{
  const current=page;
  if(!current)return;
  panel=false;
  void tick().then(()=>{
  const article=document.querySelector('.world .reader');
  if(article instanceof HTMLElement&&article.offsetWidth){article.scrollTop=0;if(trail.canBack)article.focus({preventScroll:true})}
  });
 });
</script>
<svelte:window bind:innerWidth={viewport} onkeydown={e=>{if(e.key==='Escape'&&!document.querySelector(':popover-open')&&side)close()}}/>
<div class={['lab','paper','world',{dark:appearance.dark,detail,fold,zoom,side}]} data-theme="cerberus" data-scale={scale}>
 {#snippet utilities()}
   {#if back}<Tip class="btn btn-sm tool" data-leave label={back.label} onclick={back.action}><ScanEye size={18}/><span class="touch">{back.label}</span></Tip>{/if}
   <Type {appearance} bind:scale/>
  {/snippet}
 {#if viewport>900||!detail}
 <AppBar class="banner"><AppBar.Toolbar class="bar">
  <AppBar.Headline class="brand"><Box size={20}/> CampaignRepo <span>/ &nbsp; Северный прилив</span></AppBar.Headline>
  <AppBar.Trail class="tools">{@render utilities()}</AppBar.Trail>
 </AppBar.Toolbar></AppBar>
 {/if}
 <div class="workspace">
 <nav id="catalog" aria-label="Персонажи">
  <div class="line"><strong>Персонажи</strong></div>
  <input type="search" aria-label="Поиск персонажей" placeholder="Поиск по миру" bind:value={q}/>
  <div class="results">
   {#each rows as p (p.name)}
    <button aria-current={p===page} onclick={()=>visit(p.name)}><span class="identity">{p.name}<small>{p.summary}</small></span></button>
   {:else}{#if q}<p>Ничего не найдено</p>{/if}{/each}
  </div>
 </nav>
 <Divider collapse={()=>{fold=true;document.querySelector<HTMLButtonElement>('[data-menu]')?.focus()}}/>
 <div class="desk">
 <main>
  {#if page}
   <Heading canBack={trail.canBack} name={page.name} {items} active={panel} {open} {close} bind:fold bind:zoom bind:detail>
    {#if viewport<=900&&detail}<div class="tools">{@render utilities()}</div>{/if}
   </Heading>
   <!-- svelte-ignore a11y_no_noninteractive_tabindex (A scrollable region without links needs a tab stop for keyboard scrolling, WCAG 2.1.1.) -->
   <div class="reader" role="region" aria-label={page.name} bind:clientHeight={readerHeight} tabindex={articleHeight>readerHeight?0:-1}>
    <article bind:clientHeight={articleHeight}>
     <p>{page.summary}</p>
     {#each page.story as part (part[0])}<h2>{part[0]}</h2><p>{part[1]}</p>{/each}
    </article>
   </div>
  {:else}<h1>Северный прилив</h1>{/if}
 </main>
 {#if panel&&(selected<0||items[selected])}
  <Context {items} bind:selected {side} {close}>
   {#snippet children(index:number)}
    <h2>{items[index].name}</h2><p>{items[index].summary}</p>
    <button class="btn btn-sm preset-tonal" data-visit onclick={()=>visit(items[index].name)}>Открыть досье</button>
   {/snippet}
  </Context>
 {/if}
 </div>
 </div>
</div>
