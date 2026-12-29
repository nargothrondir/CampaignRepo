import {onMount} from 'svelte';

// Names and document contents never go into browser state. Only this mounted
// instance can resolve its opaque references, always against current projections.
type Place={slot:number,detail:boolean,preview?:string,reading?:boolean};
export type Router={read:()=>unknown,push:(key:string)=>Promise<void>};
export class Trail {
 private places=new Map<string,Place>();
 private offline=$state('');
 private router?:Router;
 private key=$derived(this.router?this.router.read():this.offline);
 private entry=$derived(typeof this.key==='string'?this.places.get(this.key):undefined);
 current=$derived(this.entry??{slot:0,detail:false} as Place);
 canBack=$derived(!!this.entry);
 constructor(router?:Router){
  this.router=router;
  if(!router)onMount(()=>{
   // Portable file:// artifacts have no Kit router.
   const pop=(e:PopStateEvent)=>{this.offline=e.state?.edition??''};
   window.addEventListener('popstate',pop);
   return ()=>window.removeEventListener('popstate',pop);
  });
 }
 async go(place:Place){
  const key=crypto.randomUUID();
  this.places.set(key,place);
  if(this.router)await this.router.push(key);
  else {history.pushState({edition:key},'');this.offline=key}
 }
}
