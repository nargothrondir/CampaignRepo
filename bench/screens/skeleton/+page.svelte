<script lang="ts">
  import { resolve } from '$app/paths';
  import { people, t, ui } from '$lib/demo.svelte';
  import Identity from './Identity.svelte';
  import Tags from './Tags.svelte';
  let query = $state('');
  const matches = $derived(people.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase())));
  const stats = $derived([
    [t('Dossiers','Досье'),people.length],
    [t('Locations','Места'),new Set(people.map(p=>p.place)).size],
    [t('Favorites','Избранное'),ui.favorites.length]
  ]);
</script>

<section class="card flex flex-wrap items-center justify-between gap-6 bg-linear-to-br from-surface-900 to-primary-950 p-5 text-white sm:p-9">
  <div>
    <p class="mb-2 text-xs font-bold uppercase tracking-[.2em] text-primary-200">{t('Chronicle','Хроника')} / 01</p>
    <h1 class="font-serif text-4xl sm:text-5xl">{t('People of the night','Лица ночи')}</h1>
  </div>
  <dl class="flex flex-wrap gap-4 sm:gap-8">
    {#each stats as stat (stat[0])}
      <div class="flex flex-col-reverse">
        <dt class="text-sm">{stat[0]}</dt>
        <dd class="font-serif text-4xl text-primary-200">{stat[1]}</dd>
      </div>
    {/each}
  </dl>
</section>

<div class="my-6 flex flex-wrap items-center justify-between gap-4">
  <p class="font-semibold" aria-live="polite">{t('Directory','Картотека')} <span class="badge preset-tonal">{matches.length}</span></p>
  <input class="input w-full bg-white sm:max-w-xs dark:bg-surface-900" type="search" data-search
    aria-label={t('Search by name','Поиск по имени')} placeholder={t('Search by name','Поиск по имени')} bind:value={query}/>
</div>
<div class="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
  {#each matches as person (person.id)}
    <a data-open data-person href={resolve('/dossier')} onclick={()=>ui.id=person.id}
      class="card flex flex-col border border-current/10 bg-white shadow-xs hover:border-primary-500 dark:bg-surface-900 {ui.compact?'gap-2 p-3':'gap-5 p-6'}">
      <Identity {person}/>
      <p class="flex justify-between gap-2 border-t border-current/10 pt-3 text-sm">
        {person.place} <span aria-hidden="true">{ui.favorites.includes(person.id)?'★':'↗'}</span>
      </p>
      <Tags tags={person.tags}/>
    </a>
  {:else}
    <p class="card preset-tonal col-span-full p-10 text-center">{t('No matches. Try another name.','Совпадений нет. Попробуйте другое имя.')}</p>
  {/each}
</div>
