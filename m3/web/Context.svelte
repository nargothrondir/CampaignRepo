<script lang="ts">
 import {tick,type Snippet} from 'svelte';
 import {ArrowLeft,ChevronRight,X} from '@lucide/svelte';
 import type {Translate} from './src/models';
 import Divider from './Divider.svelte';
 let {t,items,selected=$bindable(),side,close,children}:
 {t:Translate,items:{slug:string,name:string,summary:string}[],selected:number,side:boolean,close:()=>void,children:Snippet<[number]>}=$props();
 import Tip from './Tip.svelte';
 let dialog=$state<HTMLDialogElement>(),term=$state('');
 let last:HTMLElement|undefined;
 const rows=$derived(items.map((p,index)=>({...p,index})).filter(p=>(p.name+' '+p.summary).toLowerCase().includes(term.trim().toLowerCase())));
 $effect(()=>{
  if(!dialog)return;
  const target=selected;
  if(side){if(dialog.matches(':modal'))dialog.close();if(!dialog.open)dialog.show()}
  else if(!dialog.matches(':modal')){if(dialog.open)dialog.close();dialog.showModal()}
  dialog.querySelector<HTMLElement>(!side||target>=0?'[data-dismiss]':'#filter')?.focus({preventScroll:true});
 });
</script>

<svelte:window onkeydown={e=>{
 if(side&&e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector(':modal,:popover-open'))close();
}}/>
{#if side}<Divider right {t} controls="context" collapse={close}/>{/if}
<dialog id="context" data-connections-panel bind:this={dialog} aria-label={t('Connection reference','Справка по связям')} oncancel={e=>{e.preventDefault();close()}}>
 <div class="line">
  {#if selected>=0}<button type="button" class="btn btn-sm" data-back onclick={async()=>{selected=-1;await tick();(last??dialog?.querySelector<HTMLElement>('#filter'))?.focus({preventScroll:true})}}><ArrowLeft size={18}/> {t('All connections','Все связи')}</button>{:else}<strong>{t('Connections','Связи')} · {items.length}</strong>{/if}
  <Tip type="button" class="btn-icon btn-icon-sm" data-dismiss label={t('Close reference','Закрыть справку')} onclick={close}><X size={18}/></Tip>
 </div>
 <div hidden={selected>=0} class="picker">
  <input id="filter" type="search" placeholder={t('Name or description','Имя или описание')} aria-label={t('Find a connection','Поиск связи')} bind:value={term}/>
  <div class="results">
   {#each rows as item (item.slug)}
    <button type="button" data-related={item.name} onclick={e=>{last=e.currentTarget;selected=item.index}}><span class="identity">{item.name}<small>{item.summary}</small></span><ChevronRight size={18}/></button>
   {:else}<p>{t('No results','Ничего не найдено')}</p>{/each}
  </div>
 </div>
 {#if selected>=0}<div class="reference">{@render children(selected)}</div>{/if}
</dialog>
