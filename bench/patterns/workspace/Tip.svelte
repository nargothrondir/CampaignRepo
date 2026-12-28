<script lang="ts">
 import {Tooltip} from '@skeletonlabs/skeleton-svelte';
 import type {HTMLButtonAttributes} from 'svelte/elements';
 import type {Snippet} from 'svelte';
 let {label,description=label,children,...rest}:HTMLButtonAttributes & {label:string,description?:string,children:Snippet}=$props();
</script>
<Tooltip openDelay={250} closeDelay={70}>
 <Tooltip.Trigger {...rest} aria-label={label}>{@render children()}</Tooltip.Trigger>
 <Tooltip.Positioner><Tooltip.Content class="edition-tip">{description}</Tooltip.Content></Tooltip.Positioner>
</Tooltip>
