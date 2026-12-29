<script lang="ts">
 import type {Snippet} from 'svelte';
 import {Maximize,Minimize,PanelLeft,Link2,ArrowLeft,ChevronRight} from '@lucide/svelte';
 import Tip from './Tip.svelte';
 let {canBack=false,name,subtitle='',items,active,open,close,children,fold=$bindable(),zoom=$bindable(),detail=$bindable(),busy=false}:
 {canBack?:boolean,name:string,subtitle?:string,items:{name:string}[],active:boolean,open:(index:number,button:HTMLElement)=>void,close:()=>void,children?:Snippet,fold:boolean,zoom:boolean,detail:boolean,busy?:boolean}=$props();
 let width=$state(innerWidth);
</script>
<svelte:window bind:innerWidth={width}/>
<div class="actions">
 {#if canBack}<Tip data-prev label="Назад" class="btn-icon btn-icon-sm" disabled={busy} onclick={()=>history.back()}><ArrowLeft size={18}/></Tip>{/if}
 <Tip class="btn btn-sm tool" data-menu aria-controls="catalog" disabled={busy} label="Каталог" aria-expanded={width>900&&!fold&&!zoom} onclick={()=>{if(width<=900)detail=false;else if(zoom){zoom=false;fold=false}else fold=!fold}}><PanelLeft size={18}/><span class="touch">Каталог</span></Tip>
 <Tip data-focus class="btn btn-sm tool" aria-pressed={zoom} label={zoom?'Выйти из концентрации':'Концентрация'} onclick={()=>{if(active)close();zoom=!zoom}}>{#if zoom}<Minimize size={18}/>{:else}<Maximize size={18}/>{/if}</Tip>
 {@render children?.()}
</div>
<div class="head"><h1>{name}</h1>{#if subtitle}<span>{subtitle}</span>{/if}</div>
{#if items.length}
 <div class="targets">
  <Tip class="btn btn-sm tool" data-all aria-expanded={active} label={`Связи ${items.length} · Связи персонажа`} description="Связи персонажа" onclick={e=>active?close():open(-1,e.currentTarget)}><Link2 size={18}/><span class="touch">Связи {items.length}</span><span class="compact-count">{items.length}</span></Tip>
  {#each items.slice(0,2) as item,i (item.name)}
   <button class="btn btn-sm shortcut" onclick={e=>open(i,e.currentTarget)}>{item.name} <ChevronRight size={18}/></button>
  {/each}
 </div>
{/if}
