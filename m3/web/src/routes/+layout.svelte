<script module lang="ts">
  if (typeof document !== 'undefined') {
    for (const {family, unicodeRange, data} of __EDITION_FONTS__) {
      const bytes = Uint8Array.from(atob(data), ch => ch.charCodeAt(0));
      document.fonts.add(new FontFace(family, bytes.buffer, {weight:'400 700', unicodeRange, display:'swap'}));
    }
  }
</script>
<script lang="ts">
  import '../../style.css';
  import '../../edition.css';
  let { children } = $props();
</script>

{@render children()}
