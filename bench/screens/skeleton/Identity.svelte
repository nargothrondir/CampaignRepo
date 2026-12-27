<script lang="ts">
  import { Avatar } from '@skeletonlabs/skeleton-svelte';
  import { people } from '$lib/demo.svelte';
  let { person, large = false }: { person: (typeof people)[number]; large?: boolean } = $props();
</script>

<div class="flex items-center gap-4">
  <Avatar aria-hidden="true" class="shrink-0 preset-filled-surface-900 {large?'size-16 text-2xl':'size-12 text-xl'}">
    <Avatar.Fallback class="font-serif bg-slate-900! text-white!">{person.name.split(' ').slice(0,2).map(word=>word[0]).join('')}</Avatar.Fallback>
  </Avatar>
  <div>
    <p class="text-xs font-semibold uppercase tracking-widest text-primary-900 dark:text-primary-200">{person.role}</p>
    {#if large}
      <h1 class="font-serif text-3xl sm:text-5xl">{person.name}</h1>
    {:else}
      <h2 class="font-serif text-2xl">{person.name}</h2>
    {/if}
  </div>
</div>
