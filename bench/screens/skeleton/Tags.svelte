<script lang="ts">
  let { tags }: { tags: string[] } = $props();
</script>

<div class="flex flex-wrap gap-2">
  {#each tags as tag (tag)}
    <span class="badge preset-tonal-primary text-primary-900 dark:text-primary-100">{tag}</span>
  {/each}
</div>
