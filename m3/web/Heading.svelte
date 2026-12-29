<script lang="ts">
 import type {Snippet} from 'svelte';
 import {Maximize,Minimize,Link2,ChevronRight} from '@lucide/svelte';
 import type {Translate} from './src/models';
 import Tip from './Tip.svelte';

 // Kit navigation and the catalog belong to the current audience's workspace.
 let {t,name,subtitle='',items,active,open,close,toolbar,children,zoom=$bindable()}: {
   t:Translate; name:string; subtitle?:string; items:{slug:string,name:string}[];
   active:boolean; open:(index:number,button:HTMLElement)=>void; close:()=>void;
   toolbar?:Snippet; children?:Snippet; zoom:boolean;
 }=$props();
</script>

<div class="actions">
 {@render toolbar?.()}
 <Tip data-focus class="btn btn-sm tool" aria-pressed={zoom} type="button" label={zoom?t('Exit focus mode','Выйти из концентрации'):t('Focus mode','Концентрация')} onclick={()=>{if(active)close();zoom=!zoom}}>{#if zoom}<Minimize size={18}/>{:else}<Maximize size={18}/>{/if}</Tip>
 {@render children?.()}
</div>
<div class="head"><h1 tabindex="-1">{name}</h1>{#if subtitle}<span>{subtitle}</span>{/if}</div>
{#if items.length}
 <div class="targets">
  <Tip class="btn btn-sm tool" type="button" data-connections data-all aria-expanded={active} label={t('Connections','Связи')+' '+items.length} description={t('Character connections','Связи персонажа')} onclick={e=>active?close():open(-1,e.currentTarget)}><Link2 size={18}/><span class="touch">{t('Connections','Связи')} {items.length}</span><span class="compact-count">{items.length}</span></Tip>
  {#each items.slice(0,2) as item,i (item.slug)}
   <button type="button" class="btn btn-sm shortcut" onclick={e=>open(i,e.currentTarget)}>{item.name} <ChevronRight size={18}/></button>
  {/each}
 </div>
{/if}
