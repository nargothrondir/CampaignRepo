<script>
  import App from '$ui/App.svelte';
  let { params } = $props();
</script>

{#key params.token}
  <App screen="invite" {params} />
{/key}
