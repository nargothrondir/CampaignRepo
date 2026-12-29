<script lang="ts">
 import {resolve} from '$app/paths';
 import {goto} from '$app/navigation';
 import {page} from '$app/state';
 import Lab from './Lab.svelte';
 const router={
  read:()=>(page.state as {edition?:string}).edition,
  push:(edition:string)=>goto(resolve('/'),{shallow:true,state:{edition}})
 };
</script>
<Lab {router}/>
