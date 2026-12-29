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
 const current=$derived(modes.find(m=>m.id===appearance.mode)??modes[0]);
 let themes:HTMLDivElement,reading:HTMLDivElement;
</script>
<Tip data-theme-mode={current.id} class="btn-icon btn-icon-sm" label={'Тема · '+current.name} popovertarget="themes">
 <current.icon size={18}/>
</Tip>
<div id="themes" class="preferences" bind:this={themes} popover="auto" role="group" aria-label="Тема оформления">
 <strong>Тема оформления</strong>
 {#each modes as mode (mode.id)}
  <button class="btn btn-sm" data-mode={mode.id} aria-pressed={mode.id===current.id} onclick={()=>{appearance.choose(mode.id);themes.hidePopover()}}>
   <mode.icon size={18}/>{mode.name}{#if mode.id===current.id}<Check size={18}/>{/if}
  </button>
 {/each}
</div>
<Tip data-more class="btn-icon btn-icon-sm" label="Настройки чтения" popovertarget="reading"><Ellipsis size={18}/></Tip>
<div id="reading" class="preferences" bind:this={reading} popover="auto" role="group" aria-label="Настройки чтения">
 <strong>Размер текста документа</strong>
 {#each [16,18,20] as n (n)}
  <button data-size={n} class="btn btn-sm" aria-pressed={scale===n} onclick={()=>{scale=n;reading.hidePopover()}}>{n} px{#if scale===n}<Check size={18}/>{/if}</button>
 {/each}
</div>
