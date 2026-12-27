<script lang="ts">
  let { name }: { name:string } = $props();
</script>

<span class="seal" aria-hidden="true">{name.split(' ').slice(0,2).map(s=>s[0]).join('')}</span>

<style>
  .seal {
    display:grid;
    place-items:center;
    border-radius:50%;
    width:var(--diameter,3rem);
    aspect-ratio:1;
    font:normal calc(var(--diameter,3rem)*.39) Georgia,serif;
    background:var(--wash);
    color:var(--wine);
    outline:1px solid currentColor;
    outline-offset:-4px;
  }
</style>
