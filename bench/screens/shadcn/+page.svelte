<script lang="ts">
  import { resolve } from '$app/paths';
  import { t, people, ui } from '$lib/demo.svelte';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Input } from '$lib/components/ui/input/index.js';
  import { Label } from '$lib/components/ui/label/index.js';
  import { Separator } from '$lib/components/ui/separator/index.js';
  import Profile from './Profile.svelte';
  let query = $state('');
  const results = $derived(people.filter(p => p.name.toLowerCase().includes(query.trim().toLowerCase())));
</script>

<svelte:head><title>{t('Directory','Картотека')}</title></svelte:head>

<section class="flex flex-wrap items-center justify-between gap-6 rounded-2xl bg-linear-to-br from-zinc-950 via-zinc-900 to-rose-950 p-6 text-white sm:p-9">
  <div>
    <p class="mb-3 text-xs font-semibold tracking-widest text-rose-200 uppercase">{t('Campaign archive','Архив хроники')}</p>
    <h1 class="font-serif text-4xl sm:text-5xl">{t('People of the night','Люди ночи')}</h1>
  </div>
  <dl class="flex flex-wrap gap-6">
    {#each [[t('Dossiers','Досье'),people.length],[t('Places','Места'),new Set(people.map(p => p.place)).size],[t('Pinned','Избранное'),ui.favorites.length]] as stat (stat[0])}
      <div class="flex flex-col-reverse gap-1">
        <dt class="text-sm text-rose-100">{stat[0]}</dt>
        <dd class="font-serif text-3xl tabular-nums">{stat[1]}</dd>
      </div>
    {/each}
  </dl>
</section>

<div class="my-6 flex flex-wrap items-center justify-between gap-4">
  <Label for="person-query" class="font-serif text-2xl">{t('Directory','Картотека')}</Label>
  <Input type="search" id="person-query" data-search class="h-11 bg-background sm:max-w-xs"
    placeholder={t('Search by name','Поиск по имени')} bind:value={query}/>
</div>

<div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
  {#each results as person (person.id)}
    <a data-open href={resolve('/dossier')} onclick={() => ui.id = person.id} class="group rounded-xl outline-offset-4">
      <Card.Root data-person class="h-full gap-0 border transition-colors group-hover:border-rose-600 {ui.compact ? 'py-3' : 'py-6'}">
        <Card.Content class={ui.compact ? 'px-3' : 'px-6'}>
          <Profile {person}/>
        </Card.Content>
        <div class="mt-auto pt-4"><Separator/></div>
        <Card.Footer class="justify-between gap-2 pt-3 text-sm {ui.compact ? 'px-3' : 'px-6'}">
          {person.place}
          <span class="text-xl text-rose-800 dark:text-rose-300" aria-hidden="true">↗</span>
        </Card.Footer>
      </Card.Root>
    </a>
  {:else}
    <p class="col-span-full py-12 text-center" role="status">{t('No matching dossier','Ничего не найдено')}</p>
  {/each}
</div>
