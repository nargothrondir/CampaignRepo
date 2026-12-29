<script lang="ts">
 import {tick,type Snippet} from 'svelte';
 import {ArrowLeft,ChevronRight,RotateCcw,X} from '@lucide/svelte';
 import Divider from './Divider.svelte';
 let {items,selected=$bindable(),side,close,children}:
 {items:{name:string,summary:string}[],selected:number,side:boolean,close:()=>void,children:Snippet<[number]>}=$props();
 import Tip from './Tip.svelte';
 let divider=$state<Divider>();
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
{#if side}<Divider bind:this={divider} right collapse={close}/>{/if}
<dialog id="context" bind:this={dialog} aria-label="Справка по связям" oncancel={e=>{e.preventDefault();close()}}>
 <div class="line">
  {#if selected>=0}<button class="btn btn-sm" data-back onclick={async()=>{selected=-1;await tick();(last??document.getElementById('filter'))?.focus({preventScroll:true})}}><ArrowLeft size={18}/> Все связи</button>{:else}<strong>Связи · {items.length}</strong>{/if}
  {#if side}<Tip class="btn-icon btn-icon-sm" data-reset-context label="Вернуть ширину связей 288 px" onclick={()=>divider?.reset()}><RotateCcw size={18}/></Tip>{/if}
  <Tip class="btn-icon btn-icon-sm" data-dismiss label="Закрыть справку" onclick={close}><X size={18}/></Tip>
 </div>
 <div hidden={selected>=0} class="picker">
  <input id="filter" type="search" placeholder="Имя или связь" aria-label="Поиск связи" bind:value={term}/>
  <div class="results">
   {#each rows as item (item.name)}
    <button data-related={item.name} onclick={e=>{last=e.currentTarget;selected=item.index}}><span class="identity">{item.name}<small>{item.summary}</small></span><ChevronRight size={18}/></button>
   {:else}<p>Ничего не найдено</p>{/each}
  </div>
 </div>
 {#if selected>=0}<div class="reference">{@render children(selected)}</div>{/if}
</dialog>
