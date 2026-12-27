<script lang="ts">
  import { t, ui, people, pin } from '$lib/demo.svelte';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Separator } from '$lib/components/ui/separator/index.js';
  import Profile from '../Profile.svelte';
  const person = $derived(people[ui.id]);
  const pinned = $derived(ui.favorites.includes(ui.id));
</script>

<svelte:head><title>{person.name}</title></svelte:head>

<div class="mb-7 flex flex-wrap items-center justify-between gap-4">
  <h1 class="font-serif text-4xl">{t('Dossier','Досье')} № 0{ui.id+1}</h1>
  <Button data-pin aria-pressed={pinned} variant={pinned ? 'default' : 'outline'} onclick={() => pin(ui.id)}>
    <span aria-hidden="true">{pinned ? '★' : '☆'}</span> {t('Favorite','Избранное')}
  </Button>
</div>
<div class="grid items-start gap-6 md:grid-cols-[2fr_1fr]">
  <Card.Root class="border-t-4 border-t-rose-800">
    <Card.Header><div><Profile {person} large/></div></Card.Header>
    <Separator/>
    <Card.Content class="font-serif text-xl leading-relaxed">{person.description}</Card.Content>
  </Card.Root>
  <Card.Root>
    <Card.Header>
      <Card.Description>{t('Location','Место')}</Card.Description>
      <Card.Title>{person.place}</Card.Title>
    </Card.Header>
    <Separator/>
    <Card.Content>
      <h2 class="mb-3 text-sm text-muted-foreground">{t('Known connection','Известная связь')}</h2>
      <Button variant="secondary" data-related class="h-auto w-full justify-between py-3 text-left whitespace-normal" onclick={() => ui.id = person.link}>
        {people[person.link].name} <span aria-hidden="true">→</span>
      </Button>
    </Card.Content>
  </Card.Root>
</div>
