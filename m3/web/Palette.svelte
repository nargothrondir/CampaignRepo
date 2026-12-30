<script lang="ts">
  import Tip from './Tip.svelte';
  import {Search} from '@lucide/svelte';
  import { resolve } from '$app/paths';
  import type { WikiPage, Campaign, Translate, BoardPath, DossierPath } from './src/models';
  let {t, pages, manager, campaign, boardPath, dossier, read, shortcutOnly=false}: {
    t: Translate; pages: WikiPage[]; manager: boolean; campaign: Campaign; boardPath: BoardPath;
    dossier: (slug: string) => DossierPath; read: (page: WikiPage) => void; shortcutOnly?: boolean;
  } = $props();
  type Choice = {label:string} & ({page:WikiPage; url?:never} | {url:string; page?:never});
  let dialog: HTMLDialogElement, input: HTMLInputElement;
  let term=$state('');
  let selected=$state(-1);
  const needle=$derived(term.trim().toLowerCase());
  const rank=(item: Choice)=>item.label.toLowerCase()===needle ? 0 : item.label.toLowerCase().startsWith(needle) ? 1 : 2;
  const choices=$derived([
    {label:t('Campaigns','Кампании'),url:'/dashboard'},
    {label:t('Investigation','Расследование'),url:resolve(boardPath)},
    ...(manager?[{label:t('Members','Участники'),url:'/campaigns/'+campaign.id+'/admin'}]:[]),
    ...pages.map(page=>({label:page.frontmatter.name || page.slug,page}))
  ].filter(item=>item.label.toLowerCase().includes(needle)).sort((a,b)=>rank(a)-rank(b)).slice(0,10));

  export function open() {
    term='';
    selected=-1;
    dialog.showModal();
    input.focus();
  }
  function choose(item: Choice) {
    dialog.close();
    if (item.page && manager) read(item.page);
    else location.assign(item.url ?? resolve(dossier(item.page.slug)));
  }
  function key(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (dialog.open && event.key==='Escape') {event.preventDefault();dialog.close();return;}
    if ((event.ctrlKey || event.metaKey) && event.code==='KeyK') {
      event.preventDefault();
      open();
    } else if (dialog.open && choices.length && ['ArrowDown','ArrowUp'].includes(event.key)) {
      event.preventDefault();
      selected=selected<0 ? (event.key==='ArrowDown'?0:choices.length-1) : (selected+choices.length+(event.key==='ArrowDown'?1:-1))%choices.length;
      dialog.querySelectorAll<HTMLElement>('[data-choice]')[selected].focus();
    } else if (event.target===input && event.key==='Enter' && choices.length) {
      event.preventDefault();
      choose(choices[0]);
    }
  }
</script>
<svelte:window onkeydown={key}/>
{#if !shortcutOnly}<Tip class="btn btn-icon" data-palette label={t('Jump to','Перейти')+' · Ctrl K'} aria-keyshortcuts="Control+k Meta+k" onclick={open}><Search size={18}/></Tip>{/if}
<dialog bind:this={dialog} aria-label={t('Jump to','Перейти')}>
  <div>
    <input type="search" aria-label={t('Find a page or action','Поиск страницы или действия')} bind:this={input} bind:value={term} oninput={()=>selected=-1} maxlength="120"/>
    <button onclick={()=>dialog.close()} aria-label={t('Close','Закрыть')}>×</button>
  </div>
  {#each choices as item,i (i)}
    <button data-choice onfocus={()=>selected=i} onclick={()=>choose(item)}>{item.label}</button>
  {:else}
    <p>{t('Nothing found','Ничего не найдено')}</p>
  {/each}
</dialog>
<style>
  dialog {width:min(92vw,32rem);max-height:80dvh;background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:12px}
  dialog::backdrop {background:#12121599}
  div {display:flex;gap:.5rem}
  input {min-width:0;flex:1}
  [data-choice] {display:block;width:100%;text-align:left;margin-top:.4rem;overflow-wrap:anywhere}
</style>
