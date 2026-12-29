<script module lang="ts">
 import {MediaQuery} from 'svelte/reactivity';
 export class Appearance {
  system=new MediaQuery('(prefers-color-scheme: dark)');
  mode=$state('system');
  dark=$derived(this.mode==='system'?this.system.current:this.mode==='dark');
  constructor(){
   try{
    const saved=localStorage.getItem('edition.theme');
    if(saved==='light'||saved==='dark')this.mode=saved;
   }catch{/* System preference remains available. */}
  }
  choose(value:string){
   this.mode=value;
   try{localStorage.setItem('edition.theme',value)}catch{/* Keep this session's choice. */}
  }
 }
</script>
<script lang="ts">
 import {Monitor,Sun,Moon,Ellipsis,Check} from '@lucide/svelte';
 import Tip from './Tip.svelte';
 let {appearance,scale=$bindable(16)}:{appearance:Appearance,scale?:number}=$props();
 const modes=[{id:'system',name:'Как в системе',icon:Monitor},{id:'light',name:'Светлая',icon:Sun},{id:'dark',name:'Тёмная',icon:Moon}];
 const index=$derived(modes.findIndex(mode=>mode.id===appearance.mode));
 const current=$derived(modes[index]);
 const next=$derived(modes[(index+1)%modes.length]);
 let reading:HTMLDivElement;
</script>
<Tip data-theme-mode={current.id} class="btn-icon btn-icon-sm" label={'Тема · '+current.name+'. Переключить на «'+next.name+'»'} onclick={()=>appearance.choose(next.id)}>
 <current.icon size={18}/>
</Tip>
<Tip data-more class="btn-icon btn-icon-sm" label="Настройки чтения" popovertarget="reading"><Ellipsis size={18}/></Tip>
<div id="reading" class="preferences" bind:this={reading} popover="auto" role="group" aria-label="Настройки чтения">
 <strong>Размер текста документа</strong>
 {#each [16,18,20] as n (n)}
  <button data-size={n} class="btn btn-sm" aria-pressed={scale===n} onclick={()=>{scale=n;reading.hidePopover()}}>{n} px{#if scale===n}<Check size={18}/>{/if}</button>
 {/each}
</div>
