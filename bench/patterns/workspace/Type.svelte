<script lang="ts">
 import {Moon,Sun,Type} from '@lucide/svelte';
 import Tip from './Tip.svelte';
 let {dark=$bindable(false),scale=$bindable(16)}:{dark?:boolean,scale?:number}=$props();
</script>
<label class="fontsize"><Type size={16}/><select aria-label="Размер текста документа" bind:value={scale}>
 {#each [16,18,20] as n (n)}<option value={n}>{n} px</option>{/each}
</select></label>
<Tip class="btn-icon btn-icon-sm" label={dark?'Светлая тема':'Тёмная тема'} onclick={()=>dark=!dark}>
 {#if dark}<Sun size={18}/>{:else}<Moon size={18}/>{/if}
</Tip>
