<script lang="ts">
 import {goto} from '$app/navigation';
 import {page} from '$app/state';
 import Lab from './Lab.svelte';
 const router={
  read:()=>(page.state as {edition?:string}).edition,
  push:(edition:string)=>goto(page.url,{shallow:true,state:{edition}})
 };
</script>
<Lab {router}/>
