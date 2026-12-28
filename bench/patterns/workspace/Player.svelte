<script lang="ts">
 import {AppBar} from '@skeletonlabs/skeleton-svelte';
 import {PanelLeft,ArrowLeft,ArrowUpRight} from '@lucide/svelte';
 import Divider from './Divider.svelte';
 import Tip from './Tip.svelte';
 import {tick} from 'svelte';
 import Type from './Type.svelte';
 import './lab.css';
 type Page={name:string,summary:string,story:string[][],mentions:string[]};
 let {pages,initial='',back,dark=$bindable(matchMedia('(prefers-color-scheme:dark)').matches),scale=$bindable(16)}:
 {pages:Page[],initial?:string,back?:{label:string,action:()=>void},dark?:boolean,scale?:number}=$props();
 let q=$state(''),chosen=$state(''),detail=$state(false),expanded=$state(false);
 const rows=$derived(pages.filter(p=>([p.name,p.summary,...p.story.flat(),...p.mentions].join(' ')).toLowerCase().includes(q.trim().toLowerCase())));
 const page=$derived(pages.find(p=>p.name===(chosen||initial))??pages[0]);
 let previous=$state<string[]>([]);
 async function visit(name:string,record=true){
  if(record&&page&&page.name!==name)previous.push(page.name);
  chosen=name;detail=true;
  await tick();
  const article=document.querySelector('.world article');
  if(article instanceof HTMLElement){article.scrollTop=0;article.focus({preventScroll:true})}
 }
</script>
<div class={['lab','paper','world',{dark,detail,fold:expanded}]} data-theme="cerberus" data-scale={scale}>
 <AppBar class="banner"><AppBar.Toolbar class="bar">
  <AppBar.Headline class="brand">CampaignRepo <span>/ &nbsp; Северный прилив</span></AppBar.Headline>
  <AppBar.Trail class="tools">
   <Type bind:dark bind:scale/>
   {#if back}<button class="btn btn-sm" data-leave onclick={back.action}>{back.label}</button>{/if}
  </AppBar.Trail>
 </AppBar.Toolbar></AppBar>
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
 <Divider key="edition.reader.width" collapse={()=>{expanded=true;document.querySelector<HTMLButtonElement>('[data-index]')?.focus()}}/>
 <main>
  {#if page}
   <div class="actions">
    <Tip class="btn btn-sm tool" data-index aria-controls="catalog" aria-expanded={!expanded} label={expanded?'Показать каталог':'Персонажи'} onclick={()=>{if(innerWidth<=900)detail=false;else expanded=!expanded}}><PanelLeft size={18}/><span class="touch">Персонажи</span></Tip>
    {#if previous.length}<button class="btn btn-sm" data-prev onclick={()=>visit(previous.pop()!,false)}><ArrowLeft size={16}/> Назад</button>{/if}
   </div>
   <article class="reader" aria-label={page.name} tabindex="-1">
    <div class="story"><h1>{page.name}</h1>
    <p>{page.summary}</p>
    {#if page.mentions.length}
     <div class="mentions">
      {#each page.mentions as name (name)}
       <button class="btn btn-sm preset-tonal" onclick={()=>visit(name)}>{name} <ArrowUpRight size={14}/></button>
      {/each}
     </div>
    {/if}
    {#each page.story as part (part[0])}<h2>{part[0]}</h2><p>{part[1]}</p>{/each}
    </div>
   </article>
  {:else}<h1>Северный прилив</h1>{/if}
 </main>
 </div>
</div>
