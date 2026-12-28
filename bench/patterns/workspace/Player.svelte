<script lang="ts">
 import {AppBar} from '@skeletonlabs/skeleton-svelte';
 import {tick} from 'svelte';
 import Type from './Type.svelte';
 import './lab.css';
 type Page={name:string,summary:string,story:string[][],mentions:string[]};
 let {pages,initial='',back,book=$bindable(location.hash==='#sans'),dark=$bindable(matchMedia('(prefers-color-scheme:dark)').matches),scale=$bindable(16)}:
 {pages:Page[],initial?:string,back?:{label:string,action:()=>void},book?:boolean,dark?:boolean,scale?:number}=$props();
 let q=$state(''),chosen=$state(''),detail=$state(false),expanded=$state(false);
 const rows=$derived(pages.filter(p=>([p.name,p.summary,...p.story.flat(),...p.mentions].join(' ')).toLowerCase().includes(q.trim().toLowerCase())));
 const page=$derived(pages.find(p=>p.name===(chosen||initial))??pages[0]);
 let previous=$state<string[]>([]);
 async function visit(name:string,record=true){
  if(record&&page&&page.name!==name)previous.push(page.name);
  chosen=name;detail=true;expanded=false;
  await tick();
  const article=document.querySelector('.world article');
  if(article instanceof HTMLElement){article.scrollTop=0;article.focus({preventScroll:true})}
 }
</script>
<div class={['lab','paper','world',{book,dark,detail,fold:expanded}]} data-theme="cerberus" data-scale={scale}>
 <AppBar class="banner"><AppBar.Toolbar class="bar">
  <AppBar.Headline class="brand">CampaignRepo <span>/ &nbsp; Северный прилив</span></AppBar.Headline>
  <AppBar.Trail class="tools">
   <Type bind:book bind:dark bind:scale/>
   {#if back}<button class="btn btn-sm" data-leave onclick={back.action}>{back.label}</button>{/if}
  </AppBar.Trail>
 </AppBar.Toolbar></AppBar>
 <div class="workspace">
 <nav aria-label="Персонажи">
  <div class="line"><strong>Персонажи</strong></div>
  <input type="search" aria-label="Поиск персонажей" placeholder="Поиск по миру" bind:value={q}/>
  <div class="results">
   {#each rows as p (p.name)}
    <button aria-current={p===page} onclick={()=>visit(p.name)}><span class="identity">{p.name}<small>{p.summary}</small></span></button>
   {:else}{#if q}<p>Ничего не найдено</p>{/if}{/each}
  </div>
 </nav>
 <main>
  {#if page}
   <div class="actions">
    <button class="btn btn-sm" data-index onclick={()=>{if(innerWidth<=900)detail=false;else expanded=!expanded}}>{expanded?'Показать каталог':'Персонажи'}</button>
    {#if previous.length}<button class="btn btn-sm" data-prev onclick={()=>visit(previous.pop()!,false)}>← Назад</button>{/if}
   </div>
   <article class="reader" aria-label={page.name} tabindex="-1">
    <h1>{page.name}</h1>
    <p>{page.summary}</p>
    {#if page.mentions.length}
     <div class="mentions">
      {#each page.mentions as name (name)}
       <button class="btn btn-sm preset-tonal" onclick={()=>visit(name)}>{name} ↗</button>
      {/each}
     </div>
    {/if}
    {#each page.story as part (part[0])}<h2>{part[0]}</h2><p>{part[1]}</p>{/each}
   </article>
  {:else}<h1>Северный прилив</h1>{/if}
 </main>
 </div>
</div>
