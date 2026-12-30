<script lang="ts">
  import { people, t, ui, pin } from '$lib/demo.svelte';
  import Identity from '../Identity.svelte';
  import Tags from '../Tags.svelte';
  const person = $derived(people[ui.id]);
  const favorite = $derived(ui.favorites.includes(person.id));
</script>

<article class="card mx-auto max-w-4xl overflow-hidden bg-white shadow-sm dark:bg-surface-900">
  <header class="flex flex-wrap items-center justify-between gap-5 border-t-4 border-primary-500 p-6 sm:p-10">
    <Identity {person} large/>
    <button type="button" class="btn preset-outlined" data-pin aria-pressed={favorite} onclick={()=>pin(person.id)}>
      <span aria-hidden="true">{favorite?'★':'☆'}</span> {t('Favorite','Избранное')}
    </button>
  </header>
  <div class="grid gap-8 border-t border-current/10 p-6 sm:grid-cols-[1.6fr_1fr] sm:p-10">
    <section>
      <h2 class="mb-3 text-xs font-bold uppercase tracking-[.15em]">{t('Field notes','Полевые заметки')}</h2>
      <p class="mb-6 font-serif text-xl leading-relaxed">{person.description}</p>
      <Tags tags={person.tags}/>
    </section>
    <aside class="card preset-tonal space-y-5 p-5">
      <div><h2 class="mb-2 font-bold">{t('Location','Место')}</h2>{person.place}</div>
      <h2 class="mb-2 font-bold">{t('Known contact','Связь')}</h2>
      <button type="button" data-related class="btn bg-primary-900 text-white dark:bg-primary-200 dark:text-black w-full whitespace-normal" onclick={()=>ui.id=person.link}>
        {people[person.link].name} <span aria-hidden="true">→</span>
      </button>
    </aside>
  </div>
</article>
