<script lang="ts">
 import {resolve} from '$app/paths';
 import type {DossierPath} from './src/models';
 import {Tooltip} from '@skeletonlabs/skeleton-svelte';
 import type {HTMLButtonAttributes} from 'svelte/elements';
 import type {Snippet} from 'svelte';
 let {label,description=label,href,children,...rest}:HTMLButtonAttributes & {label:string,description?:string,href?:DossierPath,children:Snippet}=$props();
</script>
<Tooltip openDelay={250} closeDelay={70}>
 {#if href}
   {@const path=href}
   <Tooltip.Trigger {...rest} aria-label={label}>
     {#snippet element(attributes)}
       <a {...attributes as Record<string,unknown>} href={resolve(path)}>{@render children()}</a>
     {/snippet}
   </Tooltip.Trigger>
 {:else}
   <Tooltip.Trigger {...rest} aria-label={label}>{@render children()}</Tooltip.Trigger>
 {/if}
 <Tooltip.Positioner><Tooltip.Content class="edition-tip">{description}</Tooltip.Content></Tooltip.Positioner>
</Tooltip>
