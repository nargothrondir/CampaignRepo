<script lang="ts">
  import { resolve } from '$app/paths';
  import { people, t, ui, pin } from '$lib/demo.svelte';
  import Identity from '../Identity.svelte';
  import Tags from '../Tags.svelte';
  const stars = $derived(ui.favorites.map(id=>people[id]));
</script>

<section class="mx-auto max-w-4xl">
  <header class="mb-6 flex items-center gap-4">
    <h1 class="font-serif text-4xl">{t('Favorites','Избранное')}</h1>
    <span class="badge preset-tonal" aria-live="polite">{stars.length}</span>
  </header>
  <div class="space-y-4">
    {#each stars as person (person.id)}
      <article data-entry class="card flex flex-wrap items-center justify-between gap-4 border border-current/10 bg-white shadow-xs dark:bg-surface-900 {ui.compact?'p-3':'p-6'}">
        <a data-star href={resolve('/dossier')} onclick={()=>ui.id=person.id}
          class="grid grow gap-4 hover:underline sm:grid-cols-2 sm:items-center">
          <Identity {person}/>
          <div class="space-y-2">
            <p class="text-sm">{person.place}</p>
            <Tags tags={person.tags}/>
          </div>
        </a>
        <button type="button" data-remove class="btn preset-outlined"
          aria-label={t('Remove from favorites','Убрать из избранного')+' — '+person.name}
          onclick={()=>pin(person.id)}>
          {t('Remove','Убрать')}
        </button>
      </article>
    {:else}
      <div class="card preset-tonal space-y-5 p-8 text-center">
        <p>{t('Star someone in their dossier to see them here.','Отметьте звёздочкой персонажа в досье, чтобы добавить его сюда.')}</p>
        <a class="btn bg-primary-900 text-white dark:bg-primary-200 dark:text-black" href={resolve('/')}>{t('Browse directory','Открыть картотеку')}</a>
      </div>
    {/each}
  </div>
</section>
