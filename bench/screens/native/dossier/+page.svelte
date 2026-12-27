<script lang="ts">
  import { people, ui, t, pin } from '$lib/demo.svelte';
  import Seal from '../Seal.svelte';
  import Tags from '../Tags.svelte';
  let person = $derived(people[ui.id]);
  let favorite = $derived(ui.favorites.includes(person.id));
</script>

<svelte:head><title>{person.name}</title></svelte:head>
<article class="sheet paper">
  <div class="line">
    <span class="kicker">{t('File','Досье')} № 0{person.id+1}</span>
    <button data-pin aria-pressed={favorite} onclick={()=>pin(person.id)}>
      <span aria-hidden="true">{favorite?'★':'☆'}</span> {t('Favorite','Избранное')}
    </button>
  </div>
  <div class="portrait"><Seal name={person.name}/></div>
  <h1>{person.name}</h1>
  <p>{person.role} · {person.place}</p>
  <Tags tags={person.tags}/>
  <p class="bio">{person.description}</p>
  <div class="line row">
    <span class="kicker">{t('Connection','Связь')}</span>
    <button data-related onclick={()=>ui.id=person.link}>{people[person.link].name} →</button>
  </div>
</article>

<style>
  .portrait { --diameter:6rem; margin:2rem 0 1rem }
  .bio { font:1.25rem/1.65 Georgia,serif; color:var(--ink); margin:2rem 0 }
</style>
