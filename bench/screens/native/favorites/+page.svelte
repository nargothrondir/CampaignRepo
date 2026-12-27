<script lang="ts">
  import { resolve } from '$app/paths';
  import { people, ui, t, pin } from '$lib/demo.svelte';
  import Seal from '../Seal.svelte';
  import Tags from '../Tags.svelte';
  let favorites = $derived(ui.favorites.map(id=>people[id]));
</script>

<svelte:head><title>{t('Starred','Избранное')}</title></svelte:head>
<section class="paper sheet" class:compact={ui.compact}>
  <div class="kicker">{t('Personal index','Личный указатель')}</div>
  <h1>{t('Starred','Избранное')}</h1>
  {#each favorites as p (p.id)}
    <article data-entry class="line row">
      <a data-star href={resolve('/dossier')} onclick={()=>ui.id=p.id}>
        <Seal name={p.name}/>
        <div>
          <h2>{p.name}</h2>
          <p>{p.role} · {p.place}</p>
          <Tags tags={p.tags}/>
        </div>
      </a>
      <button data-remove aria-label={t('Remove ','Убрать ') + p.name} onclick={()=>pin(p.id)}>
        {t('Remove','Убрать')}
      </button>
    </article>
  {:else}
    <p role="status">{t('Star a profile in its dossier to keep it here.','Отметьте досье звёздочкой, чтобы добавить его сюда.')}</p>
  {/each}
</section>

<style>
  h1 { margin-bottom:1.5rem }
  a { display:flex; align-items:center; gap:1rem; flex:1 1 17rem; min-width:0 }
  a:hover h2 { color:var(--wine); text-decoration:underline }
  p { margin:.3rem 0 .6rem; color:var(--mute) }
  .compact article { padding:.5rem 0 }
</style>
