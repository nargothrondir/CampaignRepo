<script lang="ts">
 import {AppBar,Toast,createToaster} from '@skeletonlabs/skeleton-svelte';
 import {tick,untrack} from 'svelte';
 import {people,notes,chapters,publicStory,initial,project,approved,publicName} from './people';
 import Heading,{Trail,type Router} from './Heading.svelte';
 import Context from './Context.svelte';
 import Type,{Appearance} from './Type.svelte';
 import Player from './Player.svelte';
 import './lab.css';
 import {Box,ScanEye,Eye,EyeOff,LockKeyhole,Pencil,X} from '@lucide/svelte';
 import Divider from './Divider.svelte';
 import Tip from './Tip.svelte';
 let {router}:{router?:Router}=$props();
 const trail=new Trail(untrack(()=>router));
 const toaster=createToaster({placement:'bottom-end',max:1});
 const appearance=new Appearance();
 let viewport=$state(innerWidth);
 let mobile=$state(innerWidth<=900),detail=$derived(trail.current.detail),fold=$state(false),zoom=$state(false);
 let id=$derived(trail.current.slot),q=$state(''),player=$derived(trail.current.preview!==undefined&&untrack(()=>editing<0&&unknown<0&&!pending)),editing=$state(-1),edit=$derived(editing===id),busy=$state(false),msg=$state('');
 let saved=$state([...notes]),draft=$state(''),ref=$state(-1),panel=$state(false),discard=$state(false);
 let modal=$state<HTMLDialogElement>() as HTMLDialogElement,reader=$state<HTMLElement>() as HTMLElement,editor=$state<HTMLTextAreaElement>();
 let origin:HTMLElement|null=null;
 let scale=$state(16),shown=$state([...initial]),subject=$state(-1);
 const world=$derived(project(shown));
 const candidate=$derived(people[subject]);
 const projection=$derived(subject<0?undefined:project(shown.map((v,i)=>i===subject||v)).find(p=>p.name===publicName(candidate)));
 const impact=$derived(projection?project(shown.map((v,i)=>i===subject||v)).filter(p=>p.mentions.includes(projection!.name)):[]);
 let confirmBox=$state<HTMLDialogElement>() as HTMLDialogElement;
 function hint(i:number){
  const status=unknown===i?'Результат неизвестен · Проверить':!approved(i)?'Не утверждён':shown[i]?'Открыт игрокам · Скрыть':'Скрыт · Настроить публикацию';
  return people[i].name+' · '+status;
 }
 async function review(i:number){
  if(player||busy||pending||editing===i||subject>=0)return;
  failure='';
  if(panel)close();
  subject=i;
  await tick();
  confirmBox.showModal();
  confirmBox.querySelector<HTMLButtonElement>('[data-abort]')?.focus({preventScroll:true});
 }
 // Demo-only session. The UI never predicts an acknowledgement.
 let pending=$state(false),unknown=$state(-1),failure=$state('');
 let confirmed=[...initial];
 async function apply(){
  if(!candidate||!projection||player||busy||pending||editing===subject||!approved(subject))return;
  const target=subject,checking=unknown===target;
  pending=true;failure='';
  await new Promise(resolve=>setTimeout(resolve,450));
  pending=false;
  if(!checking){
   const refusal:Record<string,string>={
    '#taken':'Публикация отклонена. Проверьте имя и содержимое.',
    '#stale':'Версия устарела. Проверьте актуальное состояние.',
    '#denied':'Запись отклонена сервером.'
   };
   if(Object.hasOwn(refusal,location.hash)){
    failure=refusal[location.hash];
    if(location.hash==='#stale')unknown=target;
    return;
   }
   confirmed[target]=!confirmed[target];
   if(location.hash==='#offline'){
    unknown=target;failure='Нет подтверждения. Сверьте состояние перед продолжением.';return;
   }
  }
  shown[target]=confirmed[target];unknown=-1;
  // Re-enable the trigger before the native dialog restores focus.
  await tick();
  confirmBox.close();
  toaster.success({title:candidate.name+(shown[target]?' · Открыт игрокам':' · Скрыт от игроков')});
 }
 function collapse(){
  fold=true;document.querySelector<HTMLButtonElement>('[data-menu]')?.focus();
 }
 const title=(p:typeof people[number])=>p.name;
 const allowed=people;
 const matches=(s:string,t:string)=>s.toLowerCase().includes(t.trim().toLowerCase());
 const rows=$derived(allowed.filter(p=>matches(title(p)+' '+p.role,q)));
 const current=$derived(people[id]),dirty=$derived(editing>=0&&draft!==saved[editing]);
 const projectionForCurrent=$derived(project(shown.map((v,i)=>i===id||v)).find(p=>p.name===publicName(current)));
 const edges=$derived(allowed.filter(p=>p.id!==id));
 const items=$derived(edges.map(p=>({name:p.name,summary:p.verb})));
 const side=$derived(panel&&!discard&&viewport>=1100);
 function resize(){viewport=innerWidth;mobile=viewport<=900}
 // A taller viewport may clamp scrollTop while the reference panel is open.
 let returnScroll:number|undefined;
 function resumeEditing(){returnScroll=undefined}
 async function open(target:number,button:HTMLElement,reset=false){
  if(!panel)returnScroll=editor?.scrollTop;
  origin=button;ref=target;discard=reset;panel=true;
  await tick();
  if(reset)modal.showModal();
 }
 function close(){
  if(modal?.open)modal.close();
  panel=false;discard=false;ref=-1;
  const trigger=origin;
  void tick().then(()=>(trigger?.getClientRects().length?trigger:document.querySelector<HTMLElement>('[data-all]'))?.focus({preventScroll:true}));
  const restore=returnScroll,field=editor;
  returnScroll=undefined;
  if(field&&restore!==undefined)void tick().then(()=>{
   if(editor===field&&!panel)field.scrollTop=restore;
  });
 }
 let top=0;
 $effect(()=>{
  const place=trail.current;
  untrack(()=>{
   if(panel)close();
   if(!pending&&confirmBox?.open)confirmBox.close();
   msg='';
   if(place.preview===undefined)void tick().then(()=>{if(reader)reader.scrollTop=0});
  });
 });
 async function toggle(){
  if(editing>=0||unknown>=0||pending)return;
  if(!player){
   if(panel)close();
   top=reader.scrollTop;
   toaster.dismiss();
   await trail.go({slot:id,detail,preview:shown[id]?publicName(current):''});
  }else{
   await trail.go({slot:id,detail:trail.current.detail});
   await tick();reader.scrollTop=top;
   document.querySelector<HTMLButtonElement>('[data-view]')?.focus({preventScroll:true});
  }
 }
 function visit(slot:number){
  if(id===slot&&trail.current.detail){detail=true;return}
  void trail.go({slot,detail:true});
 }
 async function save(){
  if(!dirty||busy)return;
  const target=id;
  busy=true;await new Promise(resolve=>setTimeout(resolve,1000));
  saved[target]=draft;busy=false;editing=-1;msg=id===target?'Сохранено в макете':'';
 }
 async function start(){
  detail=true;msg='';draft=saved[id];editing=id;await tick();editor?.focus({preventScroll:true});
 }
</script>
<svelte:window onresize={resize} onkeydown={e=>{if(e.key==='Escape'&&!document.querySelector(':popover-open')&&side&&!confirmBox.open)close()}} onbeforeunload={e=>{if(dirty)e.preventDefault()}}/>

{#if player}
 <Player pages={world} {trail} {appearance} bind:scale back={{label:'Глазами мастера',action:toggle}}/>
{:else}
<div data-scale={scale} class={['lab','paper',{dark:appearance.dark,fold,zoom,detail,side,player}]} data-theme="cerberus">
 {#snippet utilities()}
    <Tip data-view label={unknown>=0?'Сначала проверьте видимость':shown[id]?'Глазами игрока':'Обзор мира игрока'} class="btn btn-sm tool" disabled={editing>=0||unknown>=0} onclick={toggle}><ScanEye size={18}/><span class="touch">{unknown>=0?'Сначала проверьте видимость':shown[id]?'Глазами игрока':'Обзор мира игрока'}</span></Tip>
    <Type {appearance} bind:scale/>
  {/snippet}
 {#if viewport>900||!detail}
 <AppBar class="banner"><AppBar.Toolbar class="bar">
  <AppBar.Headline class="brand"><Box size={20}/> CampaignRepo <span> / &nbsp; Северный прилив · Макет без API</span></AppBar.Headline>
  <AppBar.Trail class="tools">{@render utilities()}</AppBar.Trail>
 </AppBar.Toolbar></AppBar>
 {/if}
 <div class="workspace">
  <nav id="catalog" aria-label="Каталог">
   <div class="line"><span class="catalog-title">Персонажи</span><span>{rows.length}</span></div>
   {#if editing>=0&&mobile}<button class="btn btn-sm preset-tonal" data-return onclick={()=>visit(editing)}>К черновику · {title(people[editing])}</button>{/if}
   <input type="search" data-search aria-label="Поиск в каталоге" placeholder="Поиск по имени или роли" bind:value={q}/>
   <div class="results">
    {#each rows as p (p.id)}
     <div class="entry">
     <button data-id={p.id} aria-current={p.id===id} disabled={pending||busy} onclick={()=>visit(p.id)}>

      <span class="identity">{title(p)}<small>{p.role}</small></span>
     </button>
     <Tip class="btn-icon btn-icon-sm eye" data-eye={p.id} data-muted={unknown===p.id?undefined:!shown[p.id]} label={hint(p.id)} aria-haspopup="dialog"
       disabled={busy||pending||editing===p.id||(unknown>=0&&unknown!==p.id)} onclick={()=>review(p.id)}>
       {#if unknown===p.id}?{:else if shown[p.id]}<Eye size={18}/>{:else}<EyeOff size={18}/>{/if}
     </Tip>
     </div>
    {:else}<p>Ничего не найдено</p>{/each}
   </div>
  </nav>
  <Divider {collapse}/>
  <div class="desk">
  <main>
   <Heading canBack={trail.canBack} name={title(current)} subtitle={current.role} {items} active={panel&&!discard} {open} {close} {busy} bind:fold bind:zoom bind:detail>
    <div class="label">Мастер <span> / &nbsp; {unknown===id?'Проверить':shown[id]?'Открыто':'Скрыто'}</span></div>
    {#if edit}
     <button class="btn btn-sm" disabled={busy} data-cancel onclick={e=>{if(dirty)void open(-1,e.currentTarget,true);else editing=-1}}>Отмена</button>
     <button class="btn btn-sm preset-filled-primary-500 mainbtn" data-save aria-busy={busy} disabled={!dirty||busy} onclick={save}>{busy?'Сохраняю…':'Сохранить'}</button>
    {:else if editing>=0}
     <button class="btn btn-sm" data-resume onclick={()=>visit(editing)}>К черновику</button>
    {:else if !player}
     <small role="status">{msg}</small>
     <Tip data-edit class="btn btn-sm tool" disabled={unknown===id} label="Править заметки" onclick={start}><Pencil size={18}/><span class="touch">Править</span></Tip>
    {/if}
    {#if viewport<=900&&detail}<div class="tools">{@render utilities()}</div>{/if}
   </Heading>
   {#if editing>=0}
    <label class="editing" hidden={!edit}><strong><LockKeyhole size={16}/> Только мастер · Заметки <span class="length">{draft.length} зн.</span></strong>
     <textarea onfocus={resumeEditing} onwheel={resumeEditing} onpointerdown={resumeEditing} aria-label="Текст заметки мастера" bind:this={editor} readonly={busy} bind:value={draft}></textarea>
     <small role="status">{busy?'Сохранение…':dirty?'Черновик · Для предпросмотра сохраните или отмените правки':'Сохранение только до перезагрузки'}</small>
    </label>
   {/if}
   <div class="reader" role="region" aria-label="Текст досье" bind:this={reader} hidden={edit}>
    <article>
     {#if !player}<section><strong><LockKeyhole size={16}/> Только мастер</strong>
      <p>{saved[id].split('\n')[0]}</p><details><summary>Полный текст заметок</summary><p>{saved[id]}</p></details></section>{/if}
     {#if current.alias}
      <div class="alias"><Eye size={16}/>{unknown===id?'Не подтверждено':shown[id]?'Для игроков':'При публикации'} · {current.alias}</div>
      <p>{projectionForCurrent?.summary}</p>
      <h3>Записи мастера</h3>
     {/if}
     <p>{current.fact}</p>
     {#each (current.alias?chapters:id===1?publicStory:[]) as chapter (chapter[0])}<h3>{chapter[0]}</h3><p>{chapter[1]}</p>{/each}

    </article>
   </div>
  </main>
  <Toast.Group {toaster}>
   {#snippet children(toast)}
    <Toast {toast} class="feedback">
     <Toast.Message><Toast.Title>{toast.title}</Toast.Title></Toast.Message>
     <Toast.CloseTrigger aria-label="Закрыть уведомление"><X size={18}/></Toast.CloseTrigger>
    </Toast>
   {/snippet}
  </Toast.Group>
  <dialog class="publish" bind:this={confirmBox} aria-labelledby="pubTitle" oncancel={e=>{if(pending)e.preventDefault()}} onclose={()=>subject=-1}>
   {#if candidate}
    <h2 id="pubTitle">{unknown===subject?'Проверить состояние':!projection?'Сначала требуется утверждение':shown[subject]?'Скрыть персонажа?':'Открыть игрокам?'}</h2>
    <p>{candidate.name} · {candidate.role}</p>
    <small>Макет · Изменения действуют до перезагрузки, без записи на сервер.</small>
    {#if unknown===subject}<p>Видимость не подтверждена. Повторная проверка не изменит запись.</p>
    {:else if projection}
     {#if shown[subject]}
      <p>«{projection.name}» исчезнет из каталога, поиска и упоминаний. Уже прочитанные сведения отозвать нельзя.</p>
     {:else}
      <section class="release">
       <strong>Так увидят игроки</strong>
       <h3>{projection.name}</h3><p>{projection.summary}</p>
       {#if projection.mentions.length}<p>{projection.mentions.join(' · ')}</p>{/if}
       {#if projection.story.length}<details><summary>Текст целиком</summary>{#each projection.story as part (part[0])}<h3>{part[0]}</h3><p>{part[1]}</p>{/each}</details>{/if}
      </section>
      <p>{candidate.alias?'Только публичное имя и описание.':'Будет раскрыто настоящее имя.'} Портрета нет. Заметки и граф мастера остаются закрытыми.</p>
     {/if}
     {#if impact.length}<p>{shown[subject]?'Ссылки на персонажа исчезнут из досье':'Игроки увидят ссылки на персонажа в досье'} «{impact.map(p=>p.name).join('», «')}».</p>{/if}
    {:else}
     <p>Публикация недоступна. Изменение видимости не утверждает материал.</p>
    {/if}
    {#if failure}<p role="alert">{failure}</p>{/if}
    <div class="line">
     <button class="btn btn-sm" disabled={pending} data-abort onclick={()=>confirmBox.close()}>{projection?'Отмена':'Закрыть'}</button>
     {#if projection}<button class="btn btn-sm mainbtn preset-filled-primary-500" data-apply disabled={pending} aria-busy={pending} onclick={apply}>{pending?'Ожидание…':unknown===subject?'Проверить':shown[subject]?'Скрыть':'Открыть игрокам'}</button>{/if}
    </div>
   {/if}
  </dialog>
  <dialog class="reset" bind:this={modal} aria-label="Сбросить изменения?" oncancel={e=>{e.preventDefault();close()}}>
   {#if discard}
    <h2>Сбросить изменения?</h2><p>Текущий черновик будет потерян.</p>
    <div class="line"><button class="btn btn-sm" data-keep onclick={close}>К тексту</button>
    <button class="btn btn-sm preset-filled-error-500 danger" data-drop onclick={()=>{close();editing=-1;draft=''}}>Сбросить</button></div>
   {/if}
  </dialog>
  {#if panel&&!discard&&(ref<0||edges[ref])}
   <Context {items} bind:selected={ref} {side} {close}>
    {#snippet children(index:number)}
     <small>{edges[index].verb}</small><h2>{edges[index].name}</h2><p>{edges[index].role}</p><p>{edges[index].fact}</p>
     <section><strong><LockKeyhole size={16}/> Только мастер</strong><p>{saved[edges[index].id].split('\n')[0]}</p></section>
    {/snippet}
   </Context>
  {/if}
  </div>
 </div>
</div>
{/if}
