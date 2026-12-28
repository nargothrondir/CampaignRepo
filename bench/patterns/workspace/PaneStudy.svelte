<script lang="ts">
 import {PaneGroup,Pane,PaneResizer} from 'paneforge';
</script>
<main>
 <PaneGroup direction="horizontal">
  <Pane defaultSize={25} minSize={15} maxSize={40}><div id="left">Catalog</div></Pane>
  <PaneResizer class="divider"/>
  <Pane defaultSize={75}>Document</Pane>
 </PaneGroup>
</main>
<style>
 main{height:560px}
 main :global(.divider){width:10px;background:#555}
</style>
