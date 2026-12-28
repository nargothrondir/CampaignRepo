<script lang="ts">
 import {AppBar} from '@skeletonlabs/skeleton-svelte';
 import {tick,onDestroy} from 'svelte';
 import {people,notes,chapters,publicStory,initial,project,approved,publicName} from './people';
 import Type from './Type.svelte';
 import Player from './Player.svelte';
 import './lab.css';
 const icons={hidden:'M2 2l20 20M9 5q7-2 13 7l-3 3M5 7l-3 5q6 9 14 6M9 9a4 4 0 0 0 6 6',menu:'M3 4h18v16H3zM10 4v16',focus:'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4',
 eye:'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 pen:'M4 16 16 4l4 4L8 20H4zM13 7l4 4',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 mark:'M12 2 22 8v8l-10 6-10-6V8zM2 8l10 6 10-6M12 14v8M12 2v6'};
 let book=$state(location.hash==='#sans'),dark=$state(matchMedia('(prefers-color-scheme:dark)').matches);
 let mobile=$state(innerWidth<=900),detail=$state(false),fold=$state(false),zoom=$state(false),size=$state(2);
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
  const status=!approved(i)?'Не утверждён':shown[i]?'Открыт игрокам · Скрыть':'Скрыт · Настроить публикацию';
  return people[i].name+' · '+status;
 }
 async function review(i:number){
  if(player||busy||edit||subject>=0)return;
  if(panel)close();
  subject=i;
  await tick();
  confirmBox.showModal();
  confirmBox.querySelector<HTMLButtonElement>('[data-abort]')?.focus({preventScroll:true});
 }
 let timer:ReturnType<typeof setTimeout>|undefined;
 onDestroy(()=>clearTimeout(timer));
 function apply(){
  if(!candidate||!projection||player||edit||!approved(subject))return;
  shown[subject]=!shown[subject];
  notice=(shown[subject]?'Открыто · ':'Скрыто · ')+candidate.name;
  clearTimeout(timer);timer=setTimeout(()=>notice='',3500);
  confirmBox.close();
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
 async function open(target:number,button:HTMLElement,reset=false){
  origin=button;ref=target;discard=reset;term='';panel=true;last=null;
  await tick();
  if(mobile||reset)modal.showModal();
  else document.getElementById(target>=0?'dismiss':'filter')?.focus({preventScroll:true});
 }
 function close(){
  if(modal.open)modal.close();
  panel=false;discard=false;ref=-1;
  origin?.focus({preventScroll:true});
 }
 let top=0;
 async function toggle(){
  if(edit)return;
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
<svelte:window onresize={resize} onkeydown={e=>{if(e.key==='Escape'&&side)close()}} onbeforeunload={e=>{if(dirty)e.preventDefault()}}/>
{#snippet icon(key:keyof typeof icons)}
 <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d={icons[key]}/></svg>
{/snippet}
{#if player}
 <Player pages={world} initial={shown[id]?publicName(current):''} bind:book bind:dark bind:scale back={{label:'К мастеру',action:toggle}}/>
{:else}
<div data-scale={scale} class={['lab','paper',{book,dark,fold,zoom,detail,side,player}]} data-theme="cerberus" data-width={size}>
 <AppBar class="banner"><AppBar.Toolbar class="bar">
  <AppBar.Headline class="brand">{@render icon('mark')} CampaignRepo <span> / &nbsp; Северный прилив · Макет без API</span></AppBar.Headline>
  <AppBar.Trail class="tools">
    <Type bind:book bind:dark bind:scale/>
    <button data-view class="btn btn-sm" disabled={edit} onclick={toggle}>{@render icon('eye')}{shown[id]?'Глазами игрока':'Обзор мира игрока'}</button>
  </AppBar.Trail>
 </AppBar.Toolbar></AppBar>
 <div class="workspace">
  <nav aria-label="Каталог">
   <div class="line"><span class="catalog-title" role="status">{notice||'Персонажи'}</span><span>{rows.length}</span></div>
   <input type="search" data-search aria-label="Поиск в каталоге" placeholder="Поиск по имени или роли" bind:value={q}/>
   <div class="results">
    {#each rows as p (p.id)}
     <div class="entry" data-tip={hint(p.id)}>
     <button data-id={p.id} aria-current={p.id===id} disabled={dirty&&p.id!==id} onclick={()=>{
      if(panel)close();
      if(id!==p.id){edit=false;id=p.id;msg='';reader.scrollTop=0}
      detail=true;
     }}>

      <span class="identity">{title(p)}<small>{p.role}</small></span>
     </button>
     <button class="btn-icon btn-icon-sm eye" data-eye={p.id} data-muted={!shown[p.id]} title={hint(p.id)} aria-label={hint(p.id)} aria-haspopup="dialog" disabled={edit} onclick={()=>review(p.id)}>
      {@render icon(shown[p.id]?'eye':'hidden')}
     </button>
     </div>
    {:else}<p>Ничего не найдено</p>{/each}
   </div>
   <button class="grip" popovertarget="widths" title="Нажмите для выбора ширины каталога" aria-label="Ширина каталога" data-grip><span></span></button>
   <div id="widths" popover="auto">
    <label>Ширина каталога · {168+size*36} px<input type="range" min="1" max="4" aria-valuetext={(168+size*36)+' px'} bind:value={size}/></label>
    <div>{#each [1,2,3,4] as step (step)}<button class="btn btn-sm" aria-pressed={size===step} onclick={()=>size=step}>{168+step*36}</button>{/each}</div>
   </div>
  </nav>
  <main>
   <div class="actions">
    <button class="btn-icon btn-icon-sm" title="Каталог" data-menu disabled={mobile&&edit} aria-label="Каталог" aria-expanded={!mobile&&!fold&&!zoom} onclick={()=>{if(mobile)detail=false;else if(zoom)zoom=false;else fold=!fold}}>{@render icon('menu')}</button>
    <button data-focus class="btn-icon btn-icon-sm" aria-pressed={zoom} aria-label="Концентрация" title="Концентрация" onclick={()=>zoom=!zoom}>{@render icon('focus')}</button>
    <div class="label">Мастер <span> / &nbsp; {shown[id]?'Открыто':'Скрыто'}</span></div>
    {#if edit}
     <button class="btn btn-sm" disabled={busy} data-cancel onclick={e=>{if(dirty)void open(-1,e.currentTarget,true);else edit=false}}>Отмена</button>
     <button class="btn btn-sm preset-filled-primary-500 mainbtn" data-save aria-busy={busy} disabled={!dirty||busy} onclick={save}>{busy?'Сохраняю…':'Сохранить'}</button>
    {:else if !player}
     <small role="status">{msg}</small>
     <button data-edit class="btn btn-sm preset-filled-primary-500 mainbtn" onclick={start}>{@render icon('pen')}Править</button>
    {/if}
   </div>
   <div class="head"><h1>{title(current)}</h1><span>{current.role}</span></div>
   <div class="targets">
    <button class="btn btn-sm preset-tonal" data-all onclick={e=>open(-1,e.currentTarget)}>Связи · {edges.length}</button>
    {#each edges.slice(0,2) as p (p.id)}
     <button class="btn btn-sm shortcut" onclick={e=>open(p.id,e.currentTarget)}>{title(p)} ↗</button>
    {/each}
   </div>
   {#if edit}
    <label class="editing"><strong>{@render icon('lock')} Только мастер · Заметки <span class="length">{draft.length} зн.</span></strong>
     <textarea aria-label="Текст заметки мастера" bind:this={editor} readonly={busy} bind:value={draft}></textarea>
     <small role="status">{busy?'Сохранение…':dirty?'Черновик · Для предпросмотра сохраните или отмените правки':'Сохранение только до перезагрузки'}</small>
    </label>
   {/if}
   <div class="reader" role="region" aria-label="Текст досье" bind:this={reader} hidden={edit}>
    <article>
     {#if !player}<section><strong>{@render icon('lock')} Только мастер</strong>
      <p>{saved[id].split('\n')[0]}</p><details><summary>Полный текст заметок</summary><p>{saved[id]}</p></details></section>{/if}
     {#if current.alias}
      <div class="alias">{@render icon('eye')}{shown[id]?'Для игроков':'При публикации'} · {current.alias}</div>
      <p>{projectionForCurrent?.summary}</p>
      <h3>Записи мастера</h3>
     {/if}
     <p>{current.fact}</p>
     {#each (current.alias?chapters:id===1?publicStory:[]) as chapter (chapter[0])}<h3>{chapter[0]}</h3><p>{chapter[1]}</p>{/each}

    </article>
   </div>
  </main>
  <dialog class="publish" bind:this={confirmBox} aria-labelledby="pubTitle" onclose={()=>subject=-1}>
   {#if candidate}
    <h2 id="pubTitle">{!projection?'Сначала требуется утверждение':shown[subject]?'Скрыть персонажа?':'Открыть игрокам?'}</h2>
    <p>{candidate.name} · {candidate.role}</p>
    <small>Макет · Изменения действуют до перезагрузки, без записи на сервер.</small>
    {#if projection}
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
    <div class="line">
     <button class="btn btn-sm" data-abort onclick={()=>confirmBox.close()}>{projection?'Отмена':'Закрыть'}</button>
     {#if projection}<button class="btn btn-sm mainbtn preset-filled-primary-500" data-apply onclick={apply}>{shown[subject]?'Скрыть':'Открыть игрокам'}</button>{/if}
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
     {#if ref>=0}<button class="btn btn-sm" data-back onclick={async()=>{ref=-1;await tick();(last??document.getElementById('filter'))?.focus({preventScroll:true})}}>← Все связи</button>{:else}<strong>Связи · {edges.length}</strong>{/if}
     <button class="btn-icon btn-icon-sm" id="dismiss" aria-label="Закрыть справку" onclick={close}>×</button>
    </div>
    <div hidden={ref>=0} class="picker">
     <input id="filter" type="search" placeholder="Имя или связь" aria-label="Поиск связи" bind:value={term}/>
     <div class="results">
      {#each links as p (p.id)}
       <button data-link={p.id} onclick={async e=>{last=e.currentTarget;ref=p.id;await tick();document.getElementById('dismiss')?.focus()}}><span class="identity">{title(p)}<small>{p.verb}</small></span>↗</button>
      {:else}<p>Ничего не найдено</p>{/each}
     </div>
    </div>
    {#if ref>=0}
     <div class="reference"><small>{selected.verb}</small><h2>{title(selected)}</h2><p>{selected.role}</p><p>{selected.fact}</p>
      {#if !player}<section><strong>{@render icon('lock')} Только мастер</strong><p>{saved[ref].split('\n')[0]}</p></section>{/if}
     </div>
    {/if}
   {/if}
  </dialog>
 </div>
</div>
{/if}
