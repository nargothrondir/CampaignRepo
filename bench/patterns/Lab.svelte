<script lang="ts">
  import { AppBar, Avatar } from '@skeletonlabs/skeleton-svelte';
  import { tick } from 'svelte';
  import { people, links, type Person } from './people';
  import './lab.css';

  type Layout='a'|'b'|'c';
  let layout=$state<Layout>(location.hash==='#b'?'b':location.hash==='#a'?'a':'c');
  const book=$derived(layout==='b'), combined=$derived(layout==='c');
  let dark=$state(matchMedia('(prefers-color-scheme:dark)').matches);
  let player=$state(false), preview=$state(false), editing=$state(false);
  let query=$state(''), place=$state(''), id=$state(0), detail=$state(false);
  let inspect=$state<number|null>(null), previous=$state<number[]>([]);
  let records=$state(people.map(p=>({...p})));
  let story=$state(''), note=$state(''), status=$state('');
  let catalog=$state<HTMLElement>(), article=$state<HTMLElement>();
  const publicView=$derived(player||preview);
  const person=$derived(records[id]);
  const title=(p:Person)=>publicView?p.alias:p.name;
  const matches=$derived(records.filter(p=>(!player||p.story)&&(!place||p.place===place)&&title(p).toLowerCase().includes(query.toLowerCase().trim())));
  const related=$derived(links.filter(l=>(!publicView||!l.secret)&&(l.a===id||l.b===id)).map(l=>({...l,p:records[l.a===id?l.b:l.a]})));
  const dirty=$derived(editing&&(person.story!==story||person.note!==note));
  const approve=()=>!dirty||confirm('Отменить изменения? Несохранённый текст будет потерян.');
  function guard(e:BeforeUnloadEvent){if(dirty)e.preventDefault()}
  async function focus(selector:string,scroll=true){
    await tick();
    const el=document.querySelector<HTMLElement>(selector);
    el?.focus({preventScroll:true});
    if(scroll)el?.scrollIntoView({block:'nearest'});
  }
  function reset(nextLayout:Layout,nextPlayer:boolean){
    if(nextLayout===layout && nextPlayer===player)return;
    if(!approve())return;
    layout=nextLayout;player=nextPlayer;preview=editing=detail=false;
    query=place=status='';id=0;inspect=null;previous=[];
    window.scrollTo(0,0);if(catalog)catalog.scrollTop=0;
    focus('[data-search]');
  }
  function select(key:number,follow=false){
    if(!approve())return;
    previous=follow?[...previous,id]:[];
    detail=true;id=key;editing=false;inspect=null;status='';
    if(article)article.scrollTop=0;
    focus('[data-title]');
  }
  let top=0;
  function follow(key:number){
    top=article?.scrollTop??0;
    if(book||combined){
      detail=true;
      if(inspect===key){back();return}
      inspect=key;focus('[data-close]');
    }
    else select(key,true);
  }
  async function back(){
    const current=inspect??id;
    if(inspect!==null)inspect=null;
    else if(previous.length){
      if(!approve())return;
      id=previous.at(-1)??0;previous=previous.slice(0,-1);editing=false;status='';
    }else{
      if(!approve())return;
      detail=false;editing=false;status='';
      await tick();await focus(document.querySelector('[data-id="'+id+'"]')?'[data-id="'+id+'"]':'[data-search]');return;
    }
    await tick();if(article)article.scrollTop=top;
    await focus('[data-link="'+current+'"]');
  }
  function edit(){
    detail=true;note=person.note;story=person.story;status='';editing=true;focus('[data-note]');
  }
  function save(e:SubmitEvent){
    e.preventDefault();if(publicView||!editing||!note.trim()||(person.story&&!story.trim()))return;
    person.story=story;person.note=note;editing=false;status='Сохранено в макете';focus('[data-edit]');
  }
  let oldY=0, listY=0;
  function project(){
    if(!preview){detail=true;oldY=article?.scrollTop??0;listY=catalog?.scrollTop??0}
    preview=!preview;inspect=null;
    tick().then(()=>{if(catalog)catalog.scrollTop=listY;if(article)article.scrollTop=preview?0:oldY;focus(preview?'[data-return]':'[data-view]')});
  }
</script>

<svelte:window onbeforeunload={guard} onkeydown={e=>{if(e.key==='Escape'&&inspect!==null){e.preventDefault();back()}}} />
<div data-theme="cerberus" class={['lab',{book,combined,dark,detail,preview}]}>
<AppBar class="banner">
 <AppBar.Toolbar class="bar">
  <AppBar.Headline class="brand">
   <svg width="30" height="30" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="16" cy="16" r="13"/><path d="M16 0v6m0 20v6M0 16h6m20 0h6M9 23l4-10 10-4-4 10zM13 13l6 6"/></svg>
   <strong>CampaignRepo</strong><span>Остров туманов</span>
  </AppBar.Headline>
  <AppBar.Trail class="labtools">
   {#if preview}
    <button class="btn primary" data-return onclick={project}>← Вернуться к досье</button>
   {:else}
    <div class="btn-group" role="group" aria-label="Компоновка">
     <button class="btn" data-a aria-label="A · Реестр" aria-pressed={layout==='a'} onclick={()=>reset('a',player)}>A<span> · Реестр</span></button>
     <button class="btn" data-b aria-label="B · Журнал" aria-pressed={book} onclick={()=>reset('b',player)}>B<span> · Журнал</span></button>
     <button class="btn" data-c aria-label="C · Стол" aria-pressed={combined} onclick={()=>reset('c',player)}>C<span> · Стол</span></button>
    </div>
    <button class="btn role" data-role onclick={()=>reset(layout,!player)} aria-label={player?'Игрок. Перейти к мастеру':'Мастер. Перейти к игроку'}>{player?'Игрок':'Мастер'} ⇄</button>
   {/if}
   <button class="btn theme" data-dark aria-label="Тёмная тема" aria-pressed={dark} onclick={()=>dark=!dark}>{dark?'☀':'☾'}</button>
  </AppBar.Trail>
 </AppBar.Toolbar>
</AppBar>
<main>
 {#if !preview}
 <section class="index" aria-label="Персонажи">
  <div class="finder">
   <div class="line"><h1>Персонажи</h1><span class="badge preset-tonal">{matches.length}</span></div>
   <div class="fields">
    <input class="input" type="search" placeholder="Найти по имени" aria-label="Найти по имени" bind:value={query} data-search />
    <select class="select" aria-label="Место" bind:value={place} data-filter><option value="">Все места</option><option>Причал</option><option>Маяк</option><option>Ратуша</option></select>
   </div>
  </div>
  <div class="results" bind:this={catalog}>
   {#each matches as p (p.id)}
    <button data-id={p.id} aria-current={p.id===id&&(!book||detail)?'true':undefined} onclick={()=>select(p.id)}>
      {@render portrait(p)}
      <span><strong>{title(p)}</strong><small>{p.job} · {p.place}</small></span><span aria-hidden="true">›</span>
    </button>
   {:else}
    <p>Нет совпадений.</p><button class="btn" onclick={()=>{query=place='';focus('[data-search]')}}>Сбросить фильтры</button>
   {/each}
  </div>
 </section>
 {/if}
 <section class="reader" aria-label="Досье" bind:this={article}>
  <div class="actions">
    {#if preview}<strong>Вид игрока · Сохранённая версия</strong>
    {:else}
     <button class={['btn','back',{needed:previous.length>0}]} data-back onclick={back}>← {inspect!==null?'К досье':previous.length?'Назад':'Персонажи'}</button>
     <span class="badge preset-tonal state" role="status">{editing?(dirty?'Есть изменения':'Редактор'):status||'Досье'}</span>
     {#if editing}
       <button class="btn" data-cancel onclick={()=>{if(approve()){editing=false;focus('[data-edit]')}}}>Отмена</button>
       <button class="btn primary" form="draft" data-save>Сохранить</button>
     {:else if !player}
       {#if person.story}<button class="btn" data-view onclick={project}>Вид игрока</button>{/if}
       <button class="btn primary" data-edit onclick={edit}>Изменить</button>
     {/if}
    {/if}
  </div>
  <div class="sheet">
   <article class={{paired:combined && inspect!==null}}>
    <div class="identity">
     {@render portrait(person)}
     <div><small>{person.job}  ·  {person.place}</small><h2 tabindex="-1" data-title>{title(person)}</h2></div>
    </div>
    {#if combined && !preview}
     <section class="edges" aria-label="Связи">
      <h3>Связи · {related.length}</h3>
      <div class="targets">
       {#each related as edge (edge.p.id)}
        <button class="btn" data-link={edge.p.id} aria-expanded={inspect===edge.p.id} onclick={()=>follow(edge.p.id)}>
         <strong>{title(edge.p)}</strong>
         <small>{edge.what}{edge.secret?' · Скрыто':''}</small>
        </button>
       {:else}<p>Нет доступных связей.</p>{/each}
      </div>
     </section>
     {#each related.filter(edge=>edge.p.id===inspect) as edge (edge.p.id)}
      <aside class="reference" aria-label="Справка по связи">
       <div class="refbar"><h3>Справка</h3><button class="btn" data-close onclick={back}>× Закрыть</button></div>
       <div class="who">{@render portrait(edge.p)}<div><strong>{title(edge.p)}</strong><small>{edge.p.job} · {edge.p.place}</small></div></div>
       <p><b>{edge.what}</b><br/>{edge.hint}</p>
       <p data-fact>{edge.p.story}</p>
       {#if !player}<p class="private" data-linked-note>Только мастер · {edge.p.note}</p>{/if}
       <button class="btn" data-full onclick={()=>select(edge.p.id,true)}>Открыть досье →</button>
      </aside>
     {/each}
    {/if}
    {#if editing}
     <form id="draft" onsubmit={save}>
      <label>Только мастер · заметка<textarea class="textarea" required data-note rows="4" bind:value={note}></textarea></label>
      {#if person.story}
       <label>Игроки · {person.alias}<textarea data-public class="textarea" required rows="4" bind:value={story}></textarea></label>
      {/if}
     </form>
    {:else}
     {#if person.story}
      <section class="text"><h3>{publicView?'Что известно':'Игроки видят · '+person.alias}</h3><p data-story>{person.story}</p></section>
     {/if}
     {#if !publicView}
      <section class="private card"><h3>Только мастер</h3><p data-private>{person.note}</p></section>
     {/if}
    {/if}
   </article>
   {#if !combined || preview}
   <aside aria-label="Связи">
    <h3>Связи · {related.length}</h3>
    {#each related as edge (edge.p.id)}
     {#if preview}
      <p><b>{title(edge.p)}</b> · {edge.what}</p>
     {:else}
      <button data-link={edge.p.id} aria-expanded={book?inspect===edge.p.id:undefined} onclick={()=>follow(edge.p.id)}>
       {@render portrait(edge.p)}
       <span><strong>{title(edge.p)}</strong><small>{edge.what}{edge.secret?' · Скрыто':''}</small></span><span aria-hidden="true">↗</span>
      </button>
      {#if book && inspect===edge.p.id}
       <div class="inset card">
        <button class="btn" data-close onclick={back}>× Закрыть</button>
        <p>{edge.hint}</p><p data-fact>{edge.p.story}</p>
        {#if !player}<p data-linked-note>Только мастер · {edge.p.note}</p>{/if}
        <button class="btn" data-full onclick={()=>select(edge.p.id,true)}>Открыть досье →</button>
       </div>
      {/if}
     {/if}
    {:else}
      <p>Нет доступных связей.</p>
    {/each}
   </aside>
   {/if}
  </div>
 </section>
</main>
<footer>Учебные данные · Правки действуют до перезагрузки вкладки</footer>
</div>

{#snippet portrait(p:Person)}
 <Avatar aria-hidden="true" class={["face","ink"+(p.id%3)]}>
  <Avatar.Fallback class="initials">{title(p).split(' ').slice(0,2).map(s=>s[0]).join('')}</Avatar.Fallback>
 </Avatar>
{/snippet}
