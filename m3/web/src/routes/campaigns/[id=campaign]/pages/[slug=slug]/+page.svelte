<script>
  import App from '$ui/App.svelte';
  import Article from '$ui/Article.svelte';
  let { params } = $props();
</script>

<App screen="dossier" {params} {Article} />
