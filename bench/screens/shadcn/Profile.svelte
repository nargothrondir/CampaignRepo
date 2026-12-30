<script lang="ts">
  import { people, ui } from '$lib/demo.svelte';
  import { Badge } from '$lib/components/ui/badge/index.js';
  let { person, large = false }: { person: typeof people[number]; large?: boolean } = $props();
</script>

<div class="flex items-center gap-4">
  <span aria-hidden="true" class="grid shrink-0 place-items-center rounded-full border border-rose-800/15 bg-rose-100 font-serif text-rose-900 dark:bg-rose-950 dark:text-rose-100 {large ? 'size-16 text-2xl' : 'size-12 text-xl'}">
    {person.name.split(' ').slice(0,2).map((part) => part[0]).join('')}
  </span>
  <div class="min-w-0">
    <div class="font-serif font-semibold text-balance {large ? 'text-3xl' : 'text-xl'}">
      {person.name}
      {#if ui.favorites.includes(person.id)}<span class="text-rose-800 dark:text-rose-300" aria-hidden="true">★</span>{/if}
    </div>
    <p class="mt-1 text-sm text-muted-foreground">{person.role}</p>
  </div>
</div>
<div class="mt-4 flex flex-wrap gap-2">
  {#each person.tags as tag (tag)}
    <Badge variant="secondary">{tag}</Badge>
  {/each}
</div>
