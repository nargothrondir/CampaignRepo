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
 import {Type} from '@lucide/svelte';
 let {appearance,scale=$bindable(16)}:{appearance:Appearance,scale?:number}=$props();
</script>
<label class="fontsize"><Type size={16}/><select aria-label="Размер текста документа" bind:value={scale}>
 {#each [16,18,20] as n (n)}<option value={n}>{n} px</option>{/each}
</select></label>
<select data-theme-mode aria-label="Тема оформления" value={appearance.mode} onchange={e=>appearance.choose(e.currentTarget.value)}>
 <option value="system">Как в системе</option><option value="light">Светлая</option><option value="dark">Тёмная</option>
</select>
