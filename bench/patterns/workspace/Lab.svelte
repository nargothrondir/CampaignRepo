<script lang="ts">
 import {AppBar} from '@skeletonlabs/skeleton-svelte';
 import {tick} from 'svelte';
 import {people,notes,chapters} from './people';
 import './lab.css';
 const icons={menu:'M3 4h18v16H3zM10 4v16',focus:'M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4',
 eye:'M2 12Q12-3 22 12Q12 27 2 12ZM15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
 pen:'M4 16 16 4l4 4L8 20H4zM13 7l4 4',lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
 mark:'M12 2 22 8v8l-10 6-10-6V8zM2 8l10 6 10-6M12 14v8M12 2v6'};
 let book=$state(location.hash==='#archive'),dark=$state(matchMedia('(prefers-color-scheme:dark)').matches);
 let mobile=$state(innerWidth<=900),detail=$state(false),fold=$state(false),zoom=$state(false),size=$state(2);
 let id=$state(0),q=$state(''),term=$state(''),player=$state(false),edit=$state(false),busy=$state(false),msg=$state('');
 let saved=$state([...notes]),draft=$state(''),ref=$state(-1),panel=$state(false),discard=$state(false);
 let modal:HTMLDialogElement,reader:HTMLElement,editor=$state<HTMLTextAreaElement>();
 let origin:HTMLElement|null=null,last:HTMLElement|null=null;
 const title=(p:typeof people[number])=>player&&p.alias?p.alias:p.name;
 const allowed=$derived(people.filter(p=>!player||!p.secret));
 const matches=(s:string,t:string)=>s.toLowerCase().includes(t.trim().toLowerCase());
 const rows=$derived(allowed.filter(p=>matches(title(p)+' '+p.role,q)));
 const current=$derived(people[id]),dirty=$derived(edit&&draft!==saved[id]);
 const edges=$derived(allowed.filter(p=>p.id!==id&&(!player||p.id!==39)));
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
 let gm={q:'',id:0,top:0};
 async function toggle(){
  if(panel)close();
  if(!player)gm={q,id,top:reader.scrollTop};
  player=!player;q=player?'':gm.q;msg='';edit=false;
  if(!player)id=gm.id;
  await tick();reader.scrollTop=player?0:gm.top;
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
<div class={['lab','paper',{book,dark,fold,zoom,detail,side,player}]} data-theme="cerberus" data-width={size}>
 <AppBar class="banner"><AppBar.Toolbar class="bar">
  <AppBar.Headline class="brand">{@render icon('mark')} CampaignRepo <span> / &nbsp; Северный прилив</span></AppBar.Headline>
  <AppBar.Trail class="tools">
    <button class="btn btn-sm" aria-pressed={!book} data-edition onclick={()=>book=false}>Издание</button>
    <button class="btn btn-sm" aria-pressed={book} data-archive onclick={()=>book=true}>Архив</button>
    <button class="btn-icon btn-icon-sm" title="Тёмная тема" aria-label="Тёмная тема" aria-pressed={dark} onclick={()=>dark=!dark}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><circle cx="12" cy="12" r="8"/><path d="M12 4v16a8 8 0 0 0 0-16" fill="currentColor"/></svg></button>
    <button data-view class="btn btn-sm" disabled={dirty||current.secret} aria-pressed={player} onclick={toggle}>{@render icon('eye')}{player?'К мастеру':current.secret?'Скрыто от игроков':'Глазами игрока'}</button>
  </AppBar.Trail>
 </AppBar.Toolbar></AppBar>
 <div class="workspace">
  <nav aria-label="Каталог">
   <div class="line"><strong>Персонажи</strong><span>{rows.length}</span></div>
   <input type="search" data-search aria-label="Поиск в каталоге" placeholder="Поиск по имени или роли" bind:value={q}/>
   <div class="results">
    {#each rows as p (p.id)}
     <button data-id={p.id} aria-current={p.id===id} disabled={dirty&&p.id!==id} onclick={()=>{
      if(panel)close();
      if(id!==p.id){edit=false;id=p.id;msg='';reader.scrollTop=0}
      detail=true;
     }}>

      <span class="identity">{title(p)}<small>{p.role}</small></span>
      {#if p.secret}{@render icon('lock')}<span class="sr-only">Только мастер</span>{/if}
     </button>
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
    <div class="label">{player?'Вид игрока':'Мастер'} <span> / &nbsp; Досье</span></div>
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
     {#key player}<details open><summary class="public">{@render icon('eye')}{current.secret?'Закрытое досье':'Видно игрокам'} <span aria-hidden="true">⌄</span></summary>
     <p>{current.fact}</p>
     {#each chapters as chapter (chapter[0])}<h3>{chapter[0]}</h3><p>{chapter[1]}</p>{/each}
     </details>{/key}
    </article>
   </div>
  </main>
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
