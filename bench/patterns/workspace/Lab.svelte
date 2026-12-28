<script lang="ts">
 import {AppBar} from '@skeletonlabs/skeleton-svelte';
 import {tick,onDestroy} from 'svelte';
 import {people,notes,chapters,publicStory,initial,project,approved,publicName} from './people';
 import Type from './Type.svelte';
 import Player from './Player.svelte';
 import './lab.css';
 import {Box,ScanEye,Eye,EyeOff,Link2,LockKeyhole,Maximize,Minimize,PanelLeft,Pencil,X,ArrowLeft,ArrowUpRight} from '@lucide/svelte';
 import Divider from './Divider.svelte';
 import Tip from './Tip.svelte';
 let dark=$state(matchMedia('(prefers-color-scheme:dark)').matches);
 let mobile=$state(innerWidth<=900),detail=$state(false),fold=$state(false),zoom=$state(false);
 let id=$state(0),q=$state(''),term=$state(''),player=$state(false),edit=$state(false),busy=$state(false),msg=$state('');
 let saved=$state([...notes]),draft=$state(''),ref=$state(-1),panel=$state(false),discard=$state(false);
 let modal=$state<HTMLDialogElement>() as HTMLDialogElement,reader=$state<HTMLElement>() as HTMLElement,editor=$state<HTMLTextAreaElement>();
 let origin:HTMLElement|null=null,last:HTMLElement|null=null;
 let scale=$state(16),shown=$state([...initial]),subject=$state(-1),notice=$state('');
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
  if(player||busy||pending||(edit&&i===id)||subject>=0)return;
  failure='';
  if(panel)close();
  subject=i;
  await tick();
  confirmBox.showModal();
  confirmBox.querySelector<HTMLButtonElement>('[data-abort]')?.focus({preventScroll:true});
 }
 let timer:ReturnType<typeof setTimeout>|undefined;
 onDestroy(()=>clearTimeout(timer));
 // Demo-only session. The UI never predicts an acknowledgement.
 let pending=$state(false),unknown=$state(-1),failure=$state('');
 let confirmed=[...initial];
 async function apply(){
  if(!candidate||!projection||player||busy||pending||(edit&&subject===id)||!approved(subject))return;
  const target=subject,checking=unknown===target;
  pending=true;failure='';notice='';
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
  notice=(shown[target]?'Открыто · ':'Скрыто · ')+candidate.name;
  clearTimeout(timer);timer=setTimeout(()=>notice='',3500);
  await tick();confirmBox.close();
 }
 function collapse(){
  fold=true;document.querySelector<HTMLButtonElement>('[data-menu]')?.focus();
 }
 const title=(p:typeof people[number])=>p.name;
 const allowed=people;
 const matches=(s:string,t:string)=>s.toLowerCase().includes(t.trim().toLowerCase());
 const rows=$derived(allowed.filter(p=>matches(title(p)+' '+p.role,q)));
 const current=$derived(people[id]),dirty=$derived(edit&&draft!==saved[id]);
 const projectionForCurrent=$derived(project(shown.map((v,i)=>i===id||v)).find(p=>p.name===publicName(current)));
 const edges=$derived(allowed.filter(p=>p.id!==id));
 const links=$derived(edges.filter(p=>matches(title(p)+' '+p.verb,term)));
 const selected=$derived(people[ref]);
 const side=$derived(panel&&!discard&&!mobile);
 function resize(){
  mobile=window.innerWidth<=900;
  if(panel&&!discard){
   if(mobile&&!modal.open)modal.showModal();
   if(!mobile&&modal.open)modal.close();
  }
 }
 // A taller viewport may clamp scrollTop while the reference panel is open.
 let returnScroll:number|undefined;
 function resumeEditing(){returnScroll=undefined}
 async function open(target:number,button:HTMLElement,reset=false){
  if(!panel)returnScroll=editor?.scrollTop;
  origin=button;ref=target;discard=reset;term='';panel=true;last=null;
  await tick();
  if(mobile||reset)modal.showModal();
  else document.getElementById(target>=0?'dismiss':'filter')?.focus({preventScroll:true});
 }
 function close(){
  if(modal.open)modal.close();
  panel=false;discard=false;ref=-1;
  origin?.focus({preventScroll:true});
  const restore=returnScroll,field=editor;
  returnScroll=undefined;
  if(field&&restore!==undefined)void tick().then(()=>{
   if(editor===field&&!panel)field.scrollTop=restore;
  });
 }
 let top=0;
 async function toggle(){
  if(edit||unknown>=0||pending)return;
  if(panel)close();
  if(!player)top=reader.scrollTop;
  player=!player;
  if(!player){
   await tick();reader.scrollTop=top;
   document.querySelector<HTMLButtonElement>('[data-view]')?.focus({preventScroll:true});
  }
 }
 async function save(){
  if(!dirty||busy)return;
  busy=true;await new Promise(resolve=>setTimeout(resolve,1000));
  saved[id]=draft;busy=false;edit=false;msg='Сохранено в макете';
 }
 async function start(){
  detail=true;msg='';draft=saved[id];edit=true;await tick();editor?.focus({preventScroll:true});
 }
</script>
<svelte:window onresize={resize} onkeydown={e=>{if(e.key==='Escape'&&side&&!confirmBox.open)close()}} onbeforeunload={e=>{if(dirty)e.preventDefault()}}/>

{#if player}
 <Player pages={world} initial={shown[id]?publicName(current):''} bind:dark bind:scale back={{label:'К мастеру',action:toggle}}/>
{:else}
<div data-scale={scale} class={['lab','paper',{dark,fold,zoom,detail,side,player}]} data-theme="cerberus">
 <AppBar class="banner"><AppBar.Toolbar class="bar">
  <AppBar.Headline class="brand"><Box size={20}/> CampaignRepo <span> / &nbsp; Северный прилив · Макет без API</span></AppBar.Headline>
  <AppBar.Trail class="tools">
    <Type bind:dark bind:scale/>
    <Tip data-view label={unknown>=0?'Сначала проверьте видимость':shown[id]?'Глазами игрока':'Обзор мира игрока'} class="btn btn-sm tool" disabled={edit||unknown>=0} onclick={toggle}><ScanEye size={18}/><span class="touch">{unknown>=0?'Сначала проверьте видимость':shown[id]?'Глазами игрока':'Обзор мира игрока'}</span></Tip>
  </AppBar.Trail>
 </AppBar.Toolbar></AppBar>
 <div class="workspace">
  <nav id="catalog" aria-label="Каталог">
   <div class="line"><span class="catalog-title" role="status">{notice||'Персонажи'}</span><span>{rows.length}</span></div>
   {#if edit&&mobile}<button class="btn btn-sm preset-tonal" data-return onclick={()=>detail=true}>К черновику · {title(current)}</button>{/if}
   <input type="search" data-search aria-label="Поиск в каталоге" placeholder="Поиск по имени или роли" bind:value={q}/>
   <div class="results">
    {#each rows as p (p.id)}
     <div class="entry">
     <button data-id={p.id} aria-current={p.id===id} disabled={(edit||pending)&&p.id!==id} onclick={()=>{
      if(panel)close();
      if(id!==p.id){edit=false;id=p.id;msg='';reader.scrollTop=0}
      detail=true;
     }}>

      <span class="identity">{title(p)}<small>{p.role}</small></span>
     </button>
     <Tip class="btn-icon btn-icon-sm eye" data-eye={p.id} data-muted={unknown===p.id?undefined:!shown[p.id]} label={hint(p.id)} aria-haspopup="dialog"
       disabled={busy||pending||(edit&&id===p.id)||(unknown>=0&&unknown!==p.id)} onclick={()=>review(p.id)}>
       {#if unknown===p.id}?{:else if shown[p.id]}<Eye size={18}/>{:else}<EyeOff size={18}/>{/if}
     </Tip>
     </div>
    {:else}<p>Ничего не найдено</p>{/each}
   </div>
  </nav>
  <Divider key="edition.catalog.width" {collapse}/>
  <div class="desk">
  <main>
   <div class="actions">
    <Tip class="btn btn-sm tool" data-menu aria-controls="catalog" disabled={busy} label="Каталог" aria-expanded={!mobile&&!fold&&!zoom} onclick={()=>{if(mobile)detail=false;else if(zoom)zoom=false;else fold=!fold}}><PanelLeft size={18}/><span class="touch">Каталог</span></Tip>
    <Tip data-focus class="btn btn-sm tool" aria-pressed={zoom} label={zoom?'Выйти из концентрации':'Концентрация'} onclick={()=>zoom=!zoom}>{#if zoom}<Minimize size={18}/>{:else}<Maximize size={18}/>{/if}</Tip>
    <div class="label">Мастер <span> / &nbsp; {unknown===id?'Проверить':shown[id]?'Открыто':'Скрыто'}</span></div>
    {#if edit}
     <button class="btn btn-sm" disabled={busy} data-cancel onclick={e=>{if(dirty)void open(-1,e.currentTarget,true);else edit=false}}>Отмена</button>
     <button class="btn btn-sm preset-filled-primary-500 mainbtn" data-save aria-busy={busy} disabled={!dirty||busy} onclick={save}>{busy?'Сохраняю…':'Сохранить'}</button>
    {:else if !player}
     <small role="status">{msg}</small>
     <Tip data-edit class="btn btn-sm preset-filled-primary-500 mainbtn tool" disabled={unknown===id} label="Править заметки" onclick={start}><Pencil size={17}/><span class="touch">Править</span></Tip>
    {/if}
   </div>
   <div class="head"><h1>{title(current)}</h1><span>{current.role}</span></div>
   <div class="targets">
    <Tip class="btn btn-sm preset-tonal tool" data-all label={`Связи ${edges.length} · Связи персонажа`} description="Связи персонажа" onclick={e=>open(-1,e.currentTarget)}><Link2 size={18}/><span class="touch">Связи {edges.length}</span><span class="compact-count">{edges.length}</span></Tip>
    {#each edges.slice(0,2) as p (p.id)}
     <button class="btn btn-sm shortcut" onclick={e=>open(p.id,e.currentTarget)}>{title(p)} <ArrowUpRight size={15}/></button>
    {/each}
   </div>
   {#if edit}
    <label class="editing"><strong><LockKeyhole size={16}/> Только мастер · Заметки <span class="length">{draft.length} зн.</span></strong>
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
  <dialog bind:this={modal} aria-label={discard?'Сбросить изменения?':'Справка по связям'} oncancel={e=>{e.preventDefault();close()}}>
   {#if discard}
    <h2>Сбросить изменения?</h2><p>Текущий черновик будет потерян.</p>
    <div class="line"><button class="btn btn-sm" data-keep onclick={close}>К тексту</button>
    <button class="btn btn-sm preset-filled-error-500 danger" data-drop onclick={()=>{close();edit=false;draft=''}}>Сбросить</button></div>
   {:else if panel}
    <div class="line">
     {#if ref>=0}<button class="btn btn-sm" data-back onclick={async()=>{ref=-1;await tick();(last??document.getElementById('filter'))?.focus({preventScroll:true})}}><ArrowLeft size={16}/> Все связи</button>{:else}<strong>Связи · {edges.length}</strong>{/if}
     <button class="btn-icon btn-icon-sm" id="dismiss" aria-label="Закрыть справку" onclick={close}><X size={18}/></button>
    </div>
    <div hidden={ref>=0} class="picker">
     <input id="filter" type="search" placeholder="Имя или связь" aria-label="Поиск связи" bind:value={term}/>
     <div class="results">
      {#each links as p (p.id)}
       <button data-link={p.id} onclick={async e=>{last=e.currentTarget;ref=p.id;await tick();document.getElementById('dismiss')?.focus()}}><span class="identity">{title(p)}<small>{p.verb}</small></span><ArrowUpRight size={15}/></button>
      {:else}<p>Ничего не найдено</p>{/each}
     </div>
    </div>
    {#if ref>=0}
     <div class="reference"><small>{selected.verb}</small><h2>{title(selected)}</h2><p>{selected.role}</p><p>{selected.fact}</p>
      {#if !player}<section><strong><LockKeyhole size={16}/> Только мастер</strong><p>{saved[ref].split('\n')[0]}</p></section>{/if}
     </div>
    {/if}
   {/if}
  </dialog>
  </div>
 </div>
</div>
{/if}
