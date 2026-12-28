<script lang="ts">
 let {book=$bindable(false),dark=$bindable(false),scale=$bindable(16)}:{book?:boolean,dark?:boolean,scale?:number}=$props();
</script>
<button class="btn btn-sm" title="Заголовки Literata" aria-pressed={!book} data-serif onclick={()=>book=false}>Literata</button>
<button class="btn btn-sm" title="Заголовки Inter" aria-pressed={book} data-sans onclick={()=>book=true}>Inter</button>
<select aria-label="Размер текста документа" title="Размер текста документа" bind:value={scale}>
 {#each [16,18,20] as n (n)}<option value={n}>{n} px</option>{/each}
</select>
<button class="btn-icon btn-icon-sm" title="Тёмная тема" aria-label="Тёмная тема" aria-pressed={dark} onclick={()=>dark=!dark}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4v16a8 8 0 0 0 0-16" fill="currentColor"/></svg></button>
