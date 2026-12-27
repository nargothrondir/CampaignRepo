<script lang="ts">
  let { tags }: { tags:string[] } = $props();
</script>

<div class="tags">{#each tags as tag (tag)}<span>{tag}</span>{/each}</div>

<style>
  .tags { display:flex; gap:.4rem; flex-wrap:wrap }
  span { padding:.22rem .55rem; font-size:.85rem; background:var(--wash); color:var(--wine); border-radius:3px }
</style>
