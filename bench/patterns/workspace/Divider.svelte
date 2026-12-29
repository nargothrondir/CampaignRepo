<script lang="ts">
 import Split from 'split-grid';
 import {onMount} from 'svelte';
 let {collapse,right=false}:{collapse:()=>void,right?:boolean}=$props();
 const key=$derived(right?'edition.context.width':'edition.catalog.width');
 const initial=$derived(right?288:240);
 let gutter:HTMLDivElement;
 const min=$derived(right?252:210);
 let ceiling=$state(380),width=$state(240);
 let preferred=240;
 function fit(){
  ceiling=Math.min(380,Math.max(min,Math.floor(window.innerWidth*.31)));
  width=Math.min(preferred,ceiling);
  gutter.parentElement!.style.gridTemplateColumns=right?'1fr 10px '+width+'px':width+'px 10px 1fr';
 }
 function change(value:number){
  if(!Number.isFinite(value))return;
  preferred=Math.min(ceiling,Math.max(min,Math.round(value)));fit();
 }
 function persist(){
  try{localStorage.setItem(key,String(preferred))}catch{/* Session-only when storage is unavailable. */}
 }
 function keys(e:KeyboardEvent){
  const step=e.shiftKey?24:8;
  const sizes:Record<string,number>={Home:min,End:ceiling,ArrowUp:width+step,ArrowDown:width-step,ArrowLeft:width+(right?step:-step),ArrowRight:width+(right?-step:step)};
  if(e.key==='Enter'){e.preventDefault();collapse()}
  else if(Object.hasOwn(sizes,e.key)){e.preventDefault();change(sizes[e.key]);persist()}
 }
 onMount(()=>{
  preferred=initial;
  try{
   const value=Number(localStorage.getItem(key));
   if(Number.isInteger(value)&&value>=min&&value<=380)preferred=value;
  }catch{/* No persistent storage. */}
  fit();
  const split=Split({columnGutters:[{element:gutter,track:1}],columnMinSizes:{[right?2:0]:min},snapOffset:0,
   writeStyle:(_grid,_prop,style)=>change(parseFloat(right?style.trim().split(/\s+/)[2]:style)),onDragEnd:persist});
  window.addEventListener('resize',fit);
  return ()=>{window.removeEventListener('resize',fit);split.destroy(true)};
 });
</script>
<div class={['divider',{right}]} bind:this={gutter} role="slider" aria-controls={right?'context':'catalog'} aria-orientation="horizontal" tabindex="0"
 aria-label={right?'Ширина связей':'Ширина каталога'} aria-valuemin={min} aria-valuemax={ceiling} aria-valuenow={width} aria-valuetext={width+' пикселей'}
 aria-describedby={right?'context-help':'width-help'} onkeydown={keys}></div>
<span id={right?'context-help':'width-help'} hidden>Потяните или используйте стрелки. Enter {right?'закрывает связи':'сворачивает каталог'}.</span>
