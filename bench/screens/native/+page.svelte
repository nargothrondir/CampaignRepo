<script lang="ts">
  import { resolve } from '$app/paths';
  import { people, ui, t } from '$lib/demo.svelte';
  import Seal from './Seal.svelte';
  import Tags from './Tags.svelte';
  let query = $state('');
  let items = $derived(people.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase())));
</script>

<svelte:head><title>{t('Directory','Картотека')}</title></svelte:head>
<section class="intro">
  <div>
    <div class="kicker">{t('Chronicle archive','Архив хроники')}</div>
    <h1>{t('People','Персонажи')}</h1>
  </div>
  <dl>
    <div><dt>{t('Profiles','Досье')}</dt><dd>{people.length}</dd></div>
    <div><dt>{t('Locations','Локации')}</dt><dd>{new Set(people.map(p=>p.place)).size}</dd></div>
    <div><dt>{t('Starred','Избранное')}</dt><dd>{ui.favorites.length}</dd></div>
  </dl>
</section>
<input type="search" data-search bind:value={query} aria-label={t('Find by name','Поиск по имени')} placeholder={t('Find by name…','Поиск по имени…')}/>
<div class="cards" class:compact={ui.compact}>
  {#each items as p (p.id)}
    <a class="paper" data-person data-open href={resolve('/dossier')} onclick={()=>ui.id=p.id}>
      <div class="line">
        <Seal name={p.name}/>
        <div class="kicker">{ui.favorites.includes(p.id)?'★ ':''}№ 0{p.id+1}</div>
      </div>
      <div>
        <h2>{p.name}</h2>
        {p.role}
      </div>
      <Tags tags={p.tags}/>
      <div class="line place">{p.place}<span aria-hidden="true">↗</span></div>
    </a>
  {:else}
    <p role="status">{t('No matching profiles','Досье не найдены')}</p>
  {/each}
</div>

<style>
  .intro,dl { display:flex; align-items:center; gap:1.5rem; flex-wrap:wrap; justify-content:space-between }
  dl { margin:0; font-size:.9rem; gap:1rem }
  dl div { border-left:1px solid var(--rule); padding-left:.9rem }
  dd { margin:0; font:2rem Georgia,serif; color:var(--wine) }
  input { padding:.85rem 1rem; border:1px solid var(--rule); background:var(--paper); color:var(--ink); width:100%; margin:1.6rem 0 1.2rem; border-radius:5px }
  input::placeholder { color:var(--mute) }
  .cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,19rem),1fr)); gap:1rem }
  a { display:grid; gap:1rem; padding:1.4rem; color:var(--mute) }
  .compact a { padding:.8rem; gap:.6rem }
  a:hover { border-color:var(--wine) }
  .place { border-top:1px solid var(--rule); padding-top:.6rem; align-self:end; color:var(--ink) }
  .place span { color:var(--wine); font-size:1.2rem }
</style>
