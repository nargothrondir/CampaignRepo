<script>
  import App from '$ui/App.svelte';
  let { params } = $props();
</script>

<App screen="members" {params} />
