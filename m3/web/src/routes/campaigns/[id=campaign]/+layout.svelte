<script>
  import { page } from '$app/state';
  let { children } = $props();
</script>

<!-- Drop the previous audience and abort its requests even between two
     instances of the same dynamic route. No private data in history state. -->
{#key page.url.pathname + page.url.search}
  {@render children()}
{/key}
