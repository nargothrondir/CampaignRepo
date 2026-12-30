<script lang="ts">
  import { goto } from '$app/navigation';
  import { page as route } from '$app/state';
  import { resolve } from '$app/paths';
  import type { Translate, ArticleData, WikiVisit, WikiPage, Fields, Snapshot, Campaign, BoardPath, DossierPath } from './src/models';
  import {ArrowLeft, Eye, EyeOff, PanelLeft, Pencil, BookOpen, X, LockKeyhole, FileText, SlidersHorizontal} from '@lucide/svelte';
  import Tip from './Tip.svelte';
  import Divider from './Divider.svelte';
  import Palette from "./Palette.svelte";
  import Settings from './Settings.svelte';
  let settings=$state(false);
  import Article from './Article.svelte';
  import {onMount, tick, type Snippet} from 'svelte';
  import {slugify} from '../../lib/slug.ts';

  let {t, visits, campaign, wiki, api, boardPath, dossier, signal, denied, editing = $bindable(), workspace = $bindable(false), viewHref = $bindable(''), utilities}: {
    visits: WikiVisit[];
    t: Translate; campaign: Campaign; wiki: Snapshot; api: string; boardPath: BoardPath;
    dossier: (slug: string) => DossierPath; signal: AbortSignal; denied: () => void; editing?: boolean; workspace?: boolean; viewHref?: string; utilities: Snippet;
  } = $props();
  const manager = $derived(['owner','gm'].includes(campaign.role));
  let snapshot = $state.raw<Snapshot | null>(null);
  const pages = $derived((snapshot ?? wiki).pages);
  const templates = $derived(manager ? (snapshot ?? wiki).templates : []);
  const categories = $derived([...new Set(pages.map(p => p.frontmatter.category).filter(Boolean))].sort());
  let query = $state('');
  let category = $state('');
  const matches = $derived.by(() => {
    const term = query.trim().toLowerCase();
    return pages.filter(({frontmatter:f, body}) =>
      (!category || category === f.category) &&
      (!term || [f.name, f.summary, f.tags, f.aliases, body].some(v => String(v ?? '').toLowerCase().includes(term))));
  });

  let draft = $state<{create: boolean, editTemplate: boolean, slug: string, sha: string | null, template: {path: string, sha: string} | null, originalBody?: string, body: string, previous: Partial<Fields>, frontmatter: Fields} | null>(null);
  const unchanged = $derived.by(() => {
    const item = draft;
    if (!item || item.create || item.body !== item.originalBody) return false;
    // Binding an absent optional field can initialize it to the control's
    // empty value. Compare input values without rewriting the snapshot.
    return Boolean(item.previous.hidePortraitFromPlayers) === Boolean(item.frontmatter.hidePortraitFromPlayers)
      && (['name','category','summary','visibility','playerName','playerDescription'] as const)
        .every(key => (item.previous[key] ?? '') === (item.frontmatter[key] ?? ''));
  });
  let saving = $state(false);
  let problem = $state('');
  let stale = $state(false);
  let catalogFilter = {query:'',category:''};
  let saved = $state('');
  let nameInput = $state<HTMLInputElement>(), searchInput = $state<HTMLInputElement>();

  let reading = $state.raw<WikiPage | null>(null);
  let watching = $state<boolean | null>(null);
  let preview = $state(false);
  let watchError = $state(false);
  let watchRequest = 0;

  let viewport = $state(0);
  let folded = $state(false);
  let zoom = $state(false);
  let fieldsOpen = $state(false);
  let editor = $state<HTMLTextAreaElement>();
  let base = $state.raw<WikiPage>();
  let actions = $state<HTMLDivElement>();
  let palette = $state<{open: () => void}>();
  $effect(() => {
    workspace = Boolean(manager && (reading || draft));
    viewHref = reading && hasPlayerView(reading.frontmatter) && !unconfirmed(reading.frontmatter)
      ? dossier(reading.frontmatter.playerId || reading.slug) : '';
  });
  const desktop = $derived(viewport > 900);
  let reference = $state.raw<WikiPage | null>(null);
  let catalog = $state<HTMLDialogElement>();
  let lookup = $state<HTMLDialogElement>();
  let consulting = $state(false);
  let audience = $state<HTMLSelectElement>();

  let lastField: HTMLTextAreaElement | HTMLInputElement | null = null;
  let returnScroll = 0;

  function hasPlayerView(f: Fields) {
    return f.visibility === 'players' && f.approvalStatus === 'approved' && Boolean(f.playerId || !f.playerName);
  }

  function unconfirmed(f: Partial<Fields>) {
    return stale || (f.visibility === 'players' && f.approvalStatus === 'approved' && Boolean(f.playerName && !f.playerId));
  }

  function visibilityLabel(f: Fields) {
    return (hasPlayerView(f) ? t('Published','Опубликовано') : t('Unpublished','Не опубликовано')) +
      ' · ' + t('Review visibility','Проверить видимость');
  }

  function rememberField(event: FocusEvent) {
    const field = event.target;
    if (field instanceof HTMLButtonElement) return;
    lastField = field instanceof HTMLTextAreaElement || field instanceof HTMLInputElement ? field : null;
  }

  function finishLookup() {
    reference = null;
    consulting = false;
    if (lastField?.isConnected) lastField.focus({preventScroll:true});
    window.scrollTo({top:returnScroll,behavior:'instant'});
  }

  async function fold() {
    if (zoom) {zoom = false; folded = false;}
    else folded = !folded;
    await tick();
    if (folded) document.querySelector<HTMLElement>('[data-wiki-toggle]')?.focus();
    else document.querySelector<HTMLInputElement>('[data-wiki-rail] input')?.focus();
  }

  async function consult(page: WikiPage | null) {
    if (!consulting) returnScroll = window.scrollY;
    consulting = true;
    reference = page;
    await tick();
    if (!lookup) return;
    if (!lookup.open) lookup.showModal();
    lookup.scrollTop = 0;
    lookup.querySelector<HTMLElement>(page ? '[data-reference-title]' : 'input')?.focus();
  }

  function currentVisit() {
    const state = route.state;
    const key = 'visit' in state ? state.visit : undefined;
    return visits.find(entry => entry.key === key);
  }

  onMount(() => {
    if (!manager) return;
    const visit = currentVisit();
    if (!visit) {
      // Back to the original catalog entry. The filter stays in campaign memory.
      const last = visits.at(-1);
      if (last) {
        ({query,category} = last);
        searchInput?.focus();
      }
      return;
    }
    const item = pages.find(p => p.slug === visit.slug);
    if (!item) return;
    catalogFilter = {query:visit.query, category:visit.category};
    void show(item);
  });

  async function read(page: WikiPage) {
    if (saving || draft || !manager) return;
    catalog?.close();
    if (page.slug === reading?.slug) return;
    if (!reading) {
      catalogFilter = {query,category};
      query = category = '';
    }
    const visit = crypto.getRandomValues(new Uint32Array(4)).join('-');
    await goto(resolve(`campaigns/${campaign.id}${route.url.search}${route.url.hash}`), {state:{visit}});
    if (signal.aborted || !('visit' in route.state) || route.state.visit !== visit) return;
    visits.push({key:visit, slug:page.slug, fromCatalog:!reading, ...catalogFilter});
    if (visits.length > 100) visits.shift();
    await show(page);
  }

  async function show(page: WikiPage) {
    reading = page;
    watching = null;
    watchError = false;
    problem = '';
    await tick();
    document.querySelector<HTMLElement>('[data-reading] .head h1')?.focus({preventScroll:true});
    await watch('GET');
  }

  async function watch(method: string) {
    const item = reading;
    if (!item || saving) return;
    const token = ++watchRequest;
    watchError = false;
    if (method !== 'GET') saving = true;
    try {
      const response = await fetch(api+'/pages/'+encodeURIComponent(item.slug)+'/watch',{
        method, signal, cache:'no-store', redirect:'error',
        ...(method === 'GET' ? {} : {headers:{'Content-Type':'application/json'},body:'{}'})
      });
      if (item !== reading || token !== watchRequest || signal.aborted) return;
      if ([401,403,404].includes(response.status)) return denied();
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (item === reading && token === watchRequest && !signal.aborted) watching = data.watching;
    } catch {
      if (item === reading && token === watchRequest && !signal.aborted) watchError = true;
    } finally {if (method !== 'GET') saving = false;}
  }

  async function remove() {
    const item = reading;
    if (saving || !manager || !item?.sha || !confirm(t('Delete this page?', 'Удалить страницу?')+' «'+item.frontmatter.name+'»')) return;
    saving = true;
    problem = '';
    try {
      const res = await fetch(api+'/pages/'+encodeURIComponent(item.slug),{
        method:'DELETE', signal, redirect:'error', headers:{'Content-Type':'application/json','If-Match':'"'+item.sha+'"'},body:JSON.stringify({sha:item.sha})
      });
      if (signal.aborted) return;
      if ([401,403,404].includes(res.status)) return denied();
      if (!res.ok || !(await res.json()).ok) throw Error();
      const fresh = await fetch(api+'/wiki',{signal,cache:'no-store',redirect:'error'});
      if (signal.aborted) return;
      if ([401,403,404].includes(fresh.status)) return denied();
      if (!fresh.ok) throw Error();
      snapshot = await fresh.json();
      stale = false;
      reading = null;
      saved = '';
      await close();
    } catch {
      stale = true;
      problem = 'delete';
    } finally {saving = false;}
  }

  async function open(page: WikiPage | null, create = true, editTemplate = false, visibility = false) {
    if (!manager || saving || draft || (!create && !page)) return;
    const template = create && page?.path && page.sha ? {path:page.path,sha:page.sha} : null;
    if (create && page && !template) return;
    saved = problem = '';
    if (!reading) catalogFilter = {query,category};
    reading = null;
    preview = false;
    const fields = page?.frontmatter ?? {name:'', category:'npc', tags:[], aliases:[], keyLinks:[], summary:''};
    draft = {
      template,
      originalBody:page?.body,
      editTemplate, previous:create ? {} : fields,
      create, slug:create ? '' : page?.slug ?? '', sha:create ? null : page?.sha ?? null,
      frontmatter:create ? {...fields, name:'', visibility:'gm', approvalStatus:'approved', knownToPlayers:false} : {...fields},
      body:page?.body ?? ''
    };
    query = category = '';
    fieldsOpen = visibility || create || editTemplate;
    base = page && !create ? page : {slug:'',body:'',frontmatter:{...draft.frontmatter, name:editTemplate?t('New template','Новый шаблон'):t('New page','Новая страница')}};
    editing = true;
    await tick();
    (visibility ? audience : fieldsOpen ? nameInput : editor)?.focus();
  }

  async function close() {
    const visit = currentVisit();
    if (visit) visits.splice(visits.indexOf(visit),1);
    zoom = folded = false;
    base = undefined;
    lastField = null;
    consulting = false;
    reference = null;
    ({query,category} = catalogFilter);
    draft = null;
    editing = false;
    problem = '';
    await tick();
    searchInput?.focus();
  }

  function guard(event: BeforeUnloadEvent) {
    if (editing) {
      event.preventDefault();
      event.returnValue = true;
    }
  }

  async function save(event: SubmitEvent) {
    event.preventDefault();
    if (!manager || !draft || unchanged || saving || signal.aborted || ['refresh','uncertain'].includes(problem)) return;
    const {create, slug, sha, frontmatter, body} = draft;
    const key = create ? slug.trim() || slugify(frontmatter.name) : slug;
    if (!key || !frontmatter.name.trim() || !frontmatter.category.trim() || (!create && !sha)) {
      problem = 'invalid';
      return;
    }
    // On edits the server merges these fields under the expected revision.
    // Avoid a JSON number round trip for unrelated, potentially large metadata.
    const fields: Fields = {
      name:frontmatter.name.trim(), category:frontmatter.category.trim(), summary:frontmatter.summary
    };
    if (!create && !draft.editTemplate) {
      const prev = draft.previous;
      const reveal = prev.playerName?.trim() && !frontmatter.playerName?.trim();
      const publish = prev.visibility !== 'players' && frontmatter.visibility === 'players';
      if (frontmatter.visibility === 'players' && (publish || reveal) &&
          !confirm(frontmatter.playerName?.trim()
            ? t('Share the player alias and description?', 'Открыть игрокам псевдоним и описание?')
            : t('Share the real name and player-visible text?', 'Открыть игрокам настоящее имя и доступный им текст?'))) return;
      fields.playerName = frontmatter.playerName;
      for (const key of ['playerDescription','hidePortraitFromPlayers','visibility'] as const) {
        if (frontmatter[key] !== prev[key]) Object.assign(fields, {[key]: frontmatter[key]});
      }
    }
    const content = draft.template && body === draft.originalBody ? body.replace(/^# .*/m, () => '# ' + fields.name) : body;
    saving = true;
    problem = '';
    let committed = false;
    try {
      const response = await fetch(api + (draft.editTemplate ? '/templates' : '/pages') + (create ? '' : '/' + encodeURIComponent(key)), {
        method:create ? 'POST' : 'PUT', signal, redirect:'error', cache:'no-store',
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify(create && draft.editTemplate ? {...fields,gameType:wiki.gameType,content} : {...(create ? {slug:key,template:draft.template} : {sha}), frontmatter:fields, body:content})
      });
      if (signal.aborted) return;
      if ([401,403,404].includes(response.status)) return denied();
      if (!response.ok) {
        if (![400,413,422].includes(response.status)) stale = true;
        problem = response.status === 409 ? 'conflict' : [400,413,422].includes(response.status) ? 'invalid' : 'uncertain';
        return;
      }
      if ((await response.json()).ok !== true) throw Error();
      committed = true;
      const fresh = await fetch(api + '/wiki', {signal, cache:'no-store', redirect:'error'});
      if ([401,403,404].includes(fresh.status)) return denied();
      if (!fresh.ok) throw Error();
      const data = await fresh.json();
      if (signal.aborted) return;
      snapshot = data;
      stale = false;
      catalogFilter = {query:'',category:''};
      saved = frontmatter.name;
      await close();
    } catch {
      stale = true;
      if (!signal.aborted) problem = committed ? 'refresh' : 'uncertain';
    } finally {
      saving = false;
    }
  }
</script>

<svelte:window onbeforeunload={guard} bind:innerWidth={viewport} />

{#if !reading && !draft}
<div class="tools workspace">
  <div>
    <small>{campaign.gameType} · {manager ? t('GM workspace','Рабочая область мастера') : t('Player portal','Портал игрока')}</small>
    <h1>{campaign.name}</h1>
  </div>
  {#if !draft && !settings && !saving}
    <Palette {t} {pages} {manager} {campaign} {boardPath} {dossier} {read}/>
  {/if}
  {#if manager && !draft && !reading && !settings}
    <button data-settings onclick={()=>settings=true}>{t('Settings','Настройки')}</button>
    <button data-new-template onclick={() => open(null,true,true)}>{t('New template','Новый шаблон')}</button>
    <button class="btn" data-new-page onclick={() => open(null)}>＋ {t('New page','Новая страница')}</button>
  {/if}
</div>
{/if}

{#if manager && settings}
  <Settings {api} {t} {signal} {denied} bind:editing done={()=>settings=false}/>
{:else if manager && (reading || draft)}
  <div class={['workspace',{fold:folded,zoom}]}>
    {#if desktop && !folded && !zoom}
      <nav id="wiki-rail" data-wiki-rail aria-label={t('Catalog','Каталог')}>
        {@render rail()}
      </nav>
      <Divider {t} controls="wiki-rail" collapse={fold}/>
    {/if}
    {#if reading && !desktop}
      <dialog id="catalog" bind:this={catalog} aria-label={t('Catalog','Каталог')}>
        <Tip class="btn-icon btn-icon-sm" label={t('Close','Закрыть')} onclick={()=>catalog?.close()}><X size={18}/></Tip>
        {@render rail()}
      </dialog>
    {/if}
    {#if reading}
      <Palette bind:this={palette} {t} {pages} {manager} {campaign} {boardPath} {dossier} {read} shortcutOnly/>
      <div data-reading>
        {#key reading.slug}
          <Article {t} page={reading} {pages} {dossier} gm edition bind:zoom navigate={read}
            subtitle={reading.frontmatter.summary || reading.frontmatter.category} {toolbar} heading={readingHeading} intro={alias}/>
        {/key}
      </div>
    {:else if draft && base}

        <Article {t} page={base} {pages} {dossier} gm edition bind:zoom navigate={consult}
          subtitle={base.frontmatter.summary || base.frontmatter.category} {toolbar} heading={editingHeading} editor={writing}/>
  <dialog bind:this={lookup} aria-label={t('GM reference','Справка мастера')} onclose={finishLookup}>
    <div class="tools reference-actions">
      {#if reference}
        <button onclick={() => consult(null)}><ArrowLeft size={18}/>{t('Catalog','Каталог')}</button>
      {/if}
      <button onclick={() => lookup?.close()}><X size={18}/>{t('Back to draft','К черновику')}</button>
    </div>
    {#if reference}
      <h2 data-reference-title tabindex="-1">{reference.frontmatter.name}</h2>
      {#key reference.slug}
        <Article {t} page={reference} {pages} {dossier} gm navigate={consult}/>
      {/key}
    {:else if consulting}
      {@render rail()}
    {/if}
  </dialog>
    {/if}
  </div>
{:else}
  {#if saved}<p role="status">{t('Saved','Сохранено')} · {saved}</p>{/if}
  {#if templates.length}
    <details>
      <summary>{t('Create from template','Создать по шаблону')} · {templates.length}</summary>
      <div class="tags">
        {#each templates as template (template.path)}
          <button data-template={template.slug} onclick={() => open(template)}>{template.frontmatter.name || template.slug}</button>
          <button data-edit-template={template.slug} onclick={() => open(template,false,true)}>{t('Edit','Изменить')} · {template.frontmatter.name || template.slug}</button>
        {/each}
      </div>
    </details>
  {/if}
  <div class="setup filters">
    <h2 aria-live="polite">{t('Pages','Страницы')} · {matches.length}</h2>
    <label>{t('Search','Поиск')}
      <input type="search" data-wiki-search bind:this={searchInput} bind:value={query} maxlength="120">
    </label>
    <label>{t('Category','Категория')}
      <select data-category-filter bind:value={category}>
        <option value="">{t('All categories','Все категории')}</option>
        {#each categories as value (value)}<option {value}>{value}</option>{/each}
      </select>
    </label>
  </div>
  <div class="cards directory">
    {#each matches as page (page.slug)}
      {#if manager}
        <article class="campaign" data-page={page.slug}>
          <div>{@render heading(page)}</div>
          {@render publication(page)}
          {@render eye(page)}
          <Tip data-read label={t('Read','Открыть')} onclick={() => read(page)}><BookOpen size={18}/><span class="touch-label">{t('Read','Открыть')}</span></Tip>
          <Tip data-edit label={t('Edit','Изменить')} onclick={() => open(page,false)}><Pencil size={18}/><span class="touch-label">{t('Edit','Изменить')}</span></Tip>
        </article>
      {:else}
        <a class="campaign" data-page={page.slug} href={resolve(dossier(page.slug))}><div>{@render heading(page)}</div></a>
      {/if}
    {:else}
      <p>{t('No matching pages.','Страницы не найдены.')}</p>
    {/each}
  </div>
{/if}

{#snippet toolbar()}
  {#if reading}
    <Tip type="button" data-prev data-wiki-back class="btn-icon btn-icon-sm" disabled={saving}
      label={currentVisit()?.fromCatalog ? t('All pages','Все страницы') : t('Back','Назад')}
      onclick={() => history.back()}><ArrowLeft size={18}/></Tip>
  {/if}
  {#if desktop}
    <Tip type="button" class="btn btn-sm tool" data-menu data-wiki-toggle aria-expanded={!folded && !zoom}
      label={folded || zoom ? t('Open catalog','Развернуть каталог') : t('Collapse catalog','Свернуть каталог')}
      onclick={fold}><PanelLeft size={18}/></Tip>
  {:else if reading}
    <Tip type="button" class="btn btn-sm tool" data-menu aria-controls="catalog" aria-haspopup="dialog"
      label={t('Catalog','Каталог')} onclick={()=>catalog?.showModal()}><PanelLeft size={18}/><span class="touch">{t('Catalog','Каталог')}</span></Tip>
  {:else if draft}
    <Tip type="button" class="btn btn-sm tool" data-menu data-wiki-reference label={t('Reference','Справка')} onclick={()=>consult(null)}><PanelLeft size={18}/></Tip>

  {/if}
{/snippet}

{#snippet statusLabel(f:Fields)}
  <div class="desk-status">{t('GM','Мастер')} <span> / &nbsp; {unconfirmed(f) ? t('Unconfirmed','Не подтверждено') : hasPlayerView(f) ? t('Published','Открыто') : t('Hidden','Скрыто')}</span></div>
{/snippet}

{#snippet readingHeading()}
  {#if reading}
    {@render statusLabel(reading.frontmatter)}
    <Tip class="btn btn-sm tool" data-edit disabled={saving} label={t('Edit document','Править документ')} onclick={()=>open(reading,false)}><Pencil size={18}/><span class="touch">{t('Edit','Править')}</span></Tip>
    <Tip class="btn btn-sm tool" label={t('Page actions','Действия со страницей')} data-actions popovertarget="page-actions"><SlidersHorizontal size={18}/></Tip>
    <div id="page-actions" class="preferences" popover="auto" bind:this={actions}>
      <button class="btn" data-watch disabled={saving || watching===null} onclick={()=>watch(watching?'DELETE':'POST')}>{watching?t('Unwatch','Отписаться'):t('Watch','Подписаться')}</button>
      <button class="btn" disabled={saving} onclick={()=>open(reading,false,false,true)}>{t('Page properties','Свойства страницы')}</button>
      <button class="btn" disabled={saving || problem==='delete'} data-delete onclick={()=>{actions?.hidePopover();remove()}}>{t('Delete','Удалить')}</button>
      <button class="btn" onclick={()=>{actions?.hidePopover();palette?.open()}}>{t('Jump to','Перейти')} · Ctrl K</button>
    </div>
    {#if !desktop}<div class="tools">{@render utilities()}</div>{/if}
  {/if}
{/snippet}

{#snippet alias()}
  {#if watchError}<p role="alert">{t('Watch unavailable.','Подписка недоступна.')}</p>{/if}
  {#if problem==='delete'}<p role="alert">{t('Check the current revision before retrying deletion.','Проверьте актуальную версию страницы перед повторным удалением.')}</p>{/if}
  {#if reading?.frontmatter.playerName}
    <div class="alias"><Eye size={16}/>{unconfirmed(reading.frontmatter)?t('Unconfirmed','Не подтверждено'):hasPlayerView(reading.frontmatter)?t('For players','Для игроков'):t('On publication','При публикации')} · {reading.frontmatter.playerName}</div>
    {#if reading.frontmatter.playerDescription}<p>{reading.frontmatter.playerDescription}</p>{/if}
    <h3>{t('GM records','Записи мастера')}</h3>
  {/if}
{/snippet}

{#snippet editingHeading()}
  {#if draft}
    {@render statusLabel(draft.previous.name ? draft.previous as Fields : draft.frontmatter)}
    <Tip type="button" data-fields class="btn btn-sm tool" label={t('Page properties and audience','Свойства и видимость')} aria-expanded={fieldsOpen} onclick={()=>fieldsOpen=!fieldsOpen}><SlidersHorizontal size={18}/></Tip>
    <button type="button" class="btn btn-sm" data-cancel disabled={saving} onclick={()=>{
      if(confirm(t('Discard this draft?', 'Удалить этот черновик?')))close();
    }}>{t('Cancel','Отмена')}</button>
    <button type="submit" form="wiki-editor" class="btn btn-sm mainbtn" data-save aria-busy={saving} disabled={unchanged || saving || ['refresh','uncertain'].includes(problem)}>{saving?t('Saving…','Сохранение…'):t('Save','Сохранить')}</button>
    {#if !desktop}<div class="tools">{@render utilities()}</div>{/if}
  {/if}
{/snippet}

{#snippet writing()}
  {#if draft}
    <form id="wiki-editor" class="editing" method="post" onsubmit={save} onfocusin={rememberField}>
      {#if problem}
        <p role="alert">
          {#if problem === 'conflict'}
            {t('This ID exists or the page changed. Copy your draft before reloading.', 'Идентификатор занят или страница изменилась. Скопируйте черновик перед обновлением.')}
          {:else if problem === 'invalid'}
            {t('Check the page ID, fields and content size.', 'Проверьте идентификатор, поля и размер страницы.')}
          {:else if problem === 'refresh'}
            {t('Saved. Reload to see the latest version.', 'Сохранено. Обновите страницу, чтобы увидеть новую версию.')}
          {:else}
            {t('Save not confirmed. Copy the draft and check the latest revision before retrying.', 'Сохранение не подтверждено. Скопируйте черновик и проверьте последнюю версию перед повтором.')}
          {/if}
        </p>
      {/if}
      <div class="metadata" hidden={!fieldsOpen}>
    <div class="wide revision">
      {#if (stale && !draft.create) || ['refresh','uncertain','conflict'].includes(problem)}
        {t('Current visibility unconfirmed','Текущая видимость не подтверждена')}
      {:else}
        {draft.frontmatter.visibility === 'players' && draft.frontmatter.approvalStatus === 'approved' ? t('Visible to players after saving','После сохранения видно игрокам') : t('GM only after saving','После сохранения только для мастера')}
      {/if}
      {#if draft.sha}<footer>{t('Revision','Версия')} · {draft.sha}</footer>{/if}
    </div>
    <label>{t('Name','Название')}
      <input required oninvalid={()=>fieldsOpen=true} name="name" bind:this={nameInput} bind:value={draft.frontmatter.name} disabled={saving}>
    </label>
    {#if !draft.editTemplate}
    <label>{t('Page ID','Идентификатор страницы')}
      <input name="slug" placeholder={slugify(draft.frontmatter.name || '') || t('From name','Из названия')} bind:value={draft.slug} readonly={!draft.create} disabled={saving}>
    </label>
    {/if}
    <label>{t('Category','Категория')}
      <input name="category" oninvalid={()=>fieldsOpen=true} required list="categories" bind:value={draft.frontmatter.category} disabled={saving}>
      <datalist id="categories">
        {#each new Set(['npc','character','location','faction','item','lore','event',...categories]) as option (option)}
          <option value={option}></option>
        {/each}
      </datalist>
    </label>
    <label class="wide">{t('Summary','Краткое описание')}
      <input name="summary" bind:value={draft.frontmatter.summary} disabled={saving}>
    </label>
    {#if !draft.create && !draft.editTemplate}
      <label>{t('Audience','Видимость')}
        <select bind:this={audience} name="visibility" bind:value={draft.frontmatter.visibility} disabled={saving}>
          <option value="gm">{t('GM only','Только мастер')}</option>
          <option value="players">{t('Players after approval','Игроки после одобрения')}</option>
        </select>
      </label>
      <label>{t('Player alias','Псевдоним для игроков')}
        <input name="playerName" maxlength="180" bind:value={draft.frontmatter.playerName} disabled={saving}>
      </label>
      {#if draft.frontmatter.playerName?.trim()}
        <label class="wide">{t('Description for players','Описание для игроков')}
          <textarea name="playerDescription" rows="3" maxlength="2000" bind:value={draft.frontmatter.playerDescription} disabled={saving}></textarea>
        </label>
      {/if}
      <label><input type="checkbox" name="hidePortrait" bind:checked={draft.frontmatter.hidePortraitFromPlayers} disabled={saving}>
        {t('Hide portrait from players','Скрыть портрет от игроков')}
      </label>
    {/if}
      </div>
      <strong data-audience-status>
        {#if !draft.create && unconfirmed(draft.previous)}
          <FileText size={16}/> {t('Visibility unconfirmed','Видимость не подтверждена')}
        {:else if draft.previous.visibility === 'players' && draft.frontmatter.visibility === 'gm'}
          <Eye size={16}/> {draft.previous.approvalStatus === 'approved'
            ? t('Published · hidden only after saving','Опубликовано · скроется после сохранения')
            : t('GM only after saving','Только мастер после сохранения')}
        {:else if draft.frontmatter.visibility === 'gm'}
          <LockKeyhole size={16}/> {t('GM only','Только мастер')}
        {:else}
          <FileText size={16}/> {t('Source · check audience','Текст · проверьте видимость')}
        {/if}
        <span class="length">{draft.body.length} {t('chars','зн.')}</span>
      </strong>
      <textarea aria-label="Markdown" name="body" bind:this={editor} readonly={saving} bind:value={draft.body} hidden={preview}></textarea>
      {#if preview}<div class="preview"><Article {t} page={draft as ArticleData} {pages} {dossier} gm navigate={consult}/></div>{/if}
      <button class="btn btn-sm draft-preview" type="button" data-preview aria-expanded={preview} onclick={()=>preview=!preview}>{preview?t('Return to draft','К черновику'):t('Draft · GM preview','Черновик · Предпросмотр мастера')}</button>
    </form>
  {/if}
{/snippet}

{#snippet eye(page: WikiPage)}
  <!-- Only the server can project a proposed publication. Review in the revision-bound editor. -->
  {#if !unconfirmed(page.frontmatter)}
  <Tip class={reading ? "btn-icon btn-icon-sm eye" : ""} data-muted={!hasPlayerView(page.frontmatter)} data-visibility label={visibilityLabel(page.frontmatter)+' · '+page.frontmatter.name} description={visibilityLabel(page.frontmatter)}
    disabled={saving || !page.sha} onclick={() => open(page,false,false,true)}>
    {#if hasPlayerView(page.frontmatter)}<Eye size={18}/>{:else}<EyeOff size={18}/>{/if}
    {#if !reading}<span class="touch-label">{t('Visibility','Видимость')}</span>{/if}
  </Tip>
  {/if}
{/snippet}

{#snippet rail()}
  <div class="line"><span class="catalog-title">{t('Catalog','Каталог')}</span><span>{matches.length}</span></div>
  <input data-rail-search type="search" bind:value={query} aria-label={t('Search catalog','Поиск в каталоге')}
    placeholder={t('Search by name or role','Поиск по имени или роли')} maxlength="120">
  <div class="results">
    {#each matches as page (page.slug)}
      <div class="entry rail-row">
        <button type="button" data-id={page.slug} disabled={saving} aria-current={page.slug === (reading?.slug ?? draft?.slug)}
          onclick={() => draft ? consult(page) : read(page)}>
          <span class="identity">{page.frontmatter.name}<small>{page.frontmatter.summary || page.frontmatter.category}</small></span>
        </button>
        {#if !draft}
          {@render eye(page)}
        {:else if !unconfirmed(page.frontmatter)}
          <span class="eye saved-eye" data-muted={!hasPlayerView(page.frontmatter)}>
            {#if hasPlayerView(page.frontmatter)}<Eye size={18}/>{:else}<EyeOff size={18}/>{/if}
            <span class="sr-only">{hasPlayerView(page.frontmatter) ? t('Published','Опубликовано') : t('Unpublished','Не опубликовано')} · {page.frontmatter.name}</span>
          </span>
        {/if}
      </div>
    {:else}
      <p>{t('No matching pages.','Страницы не найдены.')}</p>
    {/each}
  </div>
{/snippet}

{#snippet publication({frontmatter: f, slug}: WikiPage)}
  {#if unconfirmed(f)}
    <small>{t('Visibility unconfirmed','Видимость не подтверждена')}</small>
  {:else if hasPlayerView(f)}
    <a data-player-view class="btn preset-tonal" href={resolve(dossier(f.playerId || slug))}
      aria-label={t('Player view','Вид игрока')+' · '+f.name}>{t('Player view','Вид игрока')}</a>
  {:else}
    <small>{t('Unpublished','Не опубликовано')}</small>
  {/if}
{/snippet}

{#snippet heading(page: WikiPage)}
  <small>{page.frontmatter.category}</small>
  <h3>{page.frontmatter.name}</h3>
  {#if page.frontmatter.summary}<p>{page.frontmatter.summary}</p>{/if}
  {#if page.frontmatter.tags?.length}
    <div class="tags">{#each page.frontmatter.tags as tag,i (i)}<span>#{tag}</span>{/each}</div>
  {/if}
{/snippet}

<style>
  .touch-label {display:none}
  @media(pointer:coarse), (max-width:640px) {
    .directory .touch-label {display:inline;margin-left:.3rem;font-size:.875rem}
  }

  [data-reading] {min-width:0;min-height:0;display:flex;flex:1}
  #wiki-editor {align-items:stretch;min-width:0;min-height:0;flex:1;flex-direction:column}
  .editing .metadata:not([hidden]) {display:flex;flex-wrap:wrap;gap:.5rem .85rem;flex:0 1 auto;max-height:48dvh;overflow:auto;padding:.35rem}
  .metadata label {flex:1 1 15rem}
  .metadata .wide {flex-basis:100%}
  .metadata textarea {border:1px solid var(--rule);padding:.45rem;min-height:5rem;font:inherit}
  .editing textarea[name=body] {min-height:5rem;width:100%}
  .editing {overflow:auto}
  .editing .preview {overflow:auto;flex:1;min-height:6rem}
  .editing .draft-preview {align-self:flex-start;font-size:.85rem;color:var(--a)}
  .editing [role=alert] {color:var(--warn);font-size:14px}
  dialog h2 {margin:0 0 .5rem}
  .results .identity small {overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  .results .identity {min-width:0}
  dialog {
    width:min(calc(100% - 1.5rem),calc(var(--measure) + 2rem));max-height:85dvh;
    background:var(--card);color:var(--ink);border:1px solid var(--line);
    border-radius:var(--radius-container);overscroll-behavior:contain
  }
  dialog::backdrop {background:rgb(0 0 0 / .45)}
  .reference-actions {position:sticky;top:-1rem;background:var(--card);z-index:2;padding-block:.4rem}
  .reference-actions button {display:inline-flex;align-items:center;gap:.3rem}
  .reference-actions button:last-child {margin-left:auto}
  .directory :global([data-edit]),
  .directory :global([data-read]), .directory :global(button[data-visibility]) {
    border:0;display:inline-flex;justify-content:center;align-items:center;
    padding:.45rem;background:transparent;color:inherit
  }
  .directory :global(button:hover:not(:disabled)) {
    background:var(--wash);color:var(--accent)
  }
  [data-player-view] {min-height:44px;color:var(--accent);background:var(--wash)}
  .wide {flex:1 1 100%;min-width:0}
  summary {padding:.75rem 0;cursor:pointer;color:var(--accent)}
  [data-new-page] {background:var(--accent);color:var(--paper)}
  @media(min-width:70rem) {
    .directory .campaign > div:first-child {display:grid;grid-template-columns:8.5rem minmax(0,1fr) minmax(0,1.5fr) minmax(0,.65fr)}
    .directory .tags {grid-column:4;justify-content:end}
    .directory .campaign > :is(small,[data-player-view]) {width:10rem;text-align:center}
  }
  @media(max-width:640px) {
    .directory .campaign [data-player-view] {padding-inline:.375rem;font-size:.8125rem}
    .directory .campaign > small {max-width:6rem;font-size:.75rem;line-height:1.3;letter-spacing:0;text-transform:none}
    .directory .campaign :global(button[data-visibility]),
    .directory .campaign :global(button[data-read]),
    .directory .campaign :global(button[data-edit]) {
      flex:1 0 auto;flex-direction:column;gap:.2rem;padding:.25rem;line-height:1.2
    }
    .directory .campaign .touch-label {margin:0;font-size:.8125rem}
  }
  .tools.workspace > div {margin-right:auto}
  .tools.workspace h1, .filters h2 {margin:0}
  .filters {padding:.5rem .75rem;align-items:center}
  .filters label {grid-template-columns:auto minmax(0,1fr);align-items:center}
  .filters label:first-of-type {flex-grow:3}
  .directory {grid-template-columns:1fr;gap:0}
  .directory .campaign {display:flex;align-items:center;gap:.5rem;flex-wrap:wrap;padding:.5rem .75rem;border-radius:0;border-top:0;box-shadow:none}
  .directory .campaign:first-child {border-top:1px solid var(--line)}
  .directory .campaign > div {flex:1 1 12rem;min-width:0;display:flex;align-items:center;gap:.3rem 1rem;flex-wrap:wrap}
  .directory h3 {flex:1 1 12rem}
  .directory > .campaign > div small {flex:0 1 8.5rem}
  .directory p {flex:2 1 16rem;margin:0;color:var(--muted);font-size:.9rem}
  .directory .tags {margin:0}
  .directory .campaign:focus-within, .directory .campaign:hover {border-inline-start-color:var(--accent);background:var(--paper)}
  .revision {display:flex;gap:.25rem 1rem;flex-wrap:wrap;align-items:center;font-size:.9rem}
  .revision footer {margin:0;min-width:0}
  #wiki-editor label {gap:.25rem}
  @media(max-width:640px) {
    .directory .campaign {gap:.375rem;padding:.45rem}
    .directory .campaign > div {flex-basis:100%}
    .directory > .campaign > div small {flex-basis:auto}
    .filters h2 {width:100%}
  }
</style>
