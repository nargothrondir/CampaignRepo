<script lang="ts">
  import { resolve } from '$app/paths';
  import { people, pin, t, ui } from '$lib/demo.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  import * as Card from '$lib/components/ui/card/index.js';
  import Profile from '../Profile.svelte';
</script>

<svelte:head><title>{t('Favorites','Избранное')}</title></svelte:head>

<div class="mx-auto max-w-3xl">
  <h1 class="mb-7 font-serif text-4xl">{t('Favorites','Избранное')}</h1>
  <ul class="grid gap-4">
    {#each ui.favorites as id (id)}
      {@const person = people[id]}
      <li data-entry>
        <Card.Root class={ui.compact ? 'py-3' : 'py-6'}>
          <Card.Content class="flex flex-wrap items-center justify-between gap-4">
            <a data-star href={resolve('/dossier')} onclick={() => ui.id = id}
              class="min-w-0 grow rounded-lg outline-offset-4 hover:text-rose-800 dark:hover:text-rose-300">
              <Profile {person}/>
              <p class="mt-3 text-sm text-muted-foreground">{person.place}</p>
            </a>
            <Button data-remove variant="outline" onclick={() => pin(id)}
              aria-label={t('Remove from favorites','Убрать из избранного') + ' — ' + person.name}>
              {t('Remove','Убрать')}
            </Button>
          </Card.Content>
        </Card.Root>
      </li>
    {:else}
      <li>
        <Card.Root class="border-dashed py-12 text-center">
          <Card.Header>
            <Card.Title>{t('No favorites yet','Пока нет избранных досье')}</Card.Title>
            <Card.Description>{t('Mark a dossier with a star to keep it here.','Отметьте досье звездой, чтобы добавить его сюда.')}</Card.Description>
          </Card.Header>
          <Card.Footer class="justify-center">
            <Button href="/">{t('Browse directory','Открыть картотеку')}</Button>
          </Card.Footer>
        </Card.Root>
      </li>
    {/each}
  </ul>
</div>
