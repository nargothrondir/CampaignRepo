<script lang="ts">
 import Tip from './Tip.svelte';
 import Split from 'split-grid';
 import {onMount} from 'svelte';
 import {Settings2} from '@lucide/svelte';
 let {collapse,key}:{collapse:()=>void,key:string}=$props();
 let gutter:HTMLDivElement;
 const min=210;
 let ceiling=$state(380),width=$state(240);
 let preferred=240;
 function fit(){
  ceiling=Math.min(380,Math.max(min,Math.floor(window.innerWidth*.31)));
  width=Math.min(preferred,ceiling);
  gutter.parentElement!.style.gridTemplateColumns=width+'px 10px 1fr';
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
  const sizes:Record<string,number>={Home:min,End:ceiling,ArrowUp:width+step,ArrowDown:width-step,ArrowLeft:width-step,ArrowRight:width+step};
  if(e.key==='Enter'){e.preventDefault();collapse()}
  else if(Object.hasOwn(sizes,e.key)){e.preventDefault();change(sizes[e.key]);persist()}
 }
 onMount(()=>{
  try{
   const value=Number(localStorage.getItem(key));
   if(Number.isInteger(value)&&value>=min&&value<=380)preferred=value;
  }catch{/* No persistent storage. */}
  fit();
  const split=Split({columnGutters:[{element:gutter,track:1}],columnMinSizes:{0:min},snapOffset:0,
   writeStyle:(_grid,_prop,style)=>change(parseFloat(style)),onDragEnd:persist});
  window.addEventListener('resize',fit);
  return ()=>{window.removeEventListener('resize',fit);split.destroy(true)};
 });
</script>
<div class="divider" bind:this={gutter} role="slider" aria-controls="catalog" aria-orientation="horizontal" tabindex="0"
 aria-label="Ширина каталога" aria-valuemin={min} aria-valuemax={ceiling} aria-valuenow={width} aria-valuetext={width+' пикселей'}
 aria-describedby="width-help" onkeydown={keys}></div>
<Tip class="adjust btn-icon btn-icon-sm" label="Настроить ширину каталога" popovertarget="widths" data-grip><Settings2 size={16}/></Tip>
<span id="width-help" hidden>Потяните или используйте стрелки. Enter сворачивает каталог.</span>
<div id="widths" popover="auto">
 <label>Ширина каталога · {width} px<input type="range" {min} max={ceiling} value={width} oninput={e=>change(e.currentTarget.valueAsNumber)} onchange={persist}/></label>
 <button class="btn btn-sm" onclick={()=>{change(240);persist()}}>Вернуть 240 px</button>
</div>
