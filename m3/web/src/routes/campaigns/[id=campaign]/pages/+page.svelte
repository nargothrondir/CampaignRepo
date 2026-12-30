<script>
  import App from '$ui/App.svelte';
  import Wiki from '$ui/Wiki.svelte';
  let { params } = $props();
</script>

<App screen="portal" {params} {Wiki} />
