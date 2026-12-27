<script lang="ts">
  import { resolve } from '$app/paths';
  import type { Translate, ArticleData, WikiPage, Fields, Snapshot, Campaign, BoardPath, DossierPath } from './src/models';
  import Palette from "./Palette.svelte";
  import Settings from './Settings.svelte';
  let settings=$state(false);
  import Article from './Article.svelte';
  import {tick} from 'svelte';
  import {slugify} from '../../lib/slug.ts';

  let {t, campaign, wiki, api, boardPath, dossier, signal, denied, editing = $bindable()}: {
    t: Translate; campaign: Campaign; wiki: Snapshot; api: string; boardPath: BoardPath;
    dossier: (slug: string) => DossierPath; signal: AbortSignal; denied: () => void; editing?: boolean;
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
  let saving = $state(false);
  let problem = $state('');
  let saved = $state('');
  let nameInput = $state<HTMLInputElement>(), searchInput = $state<HTMLInputElement>();

  let reading = $state.raw<WikiPage | null>(null);
  let watching = $state<boolean | null>(null);
  let preview = $state(false);
  let watchError = $state(false);
  let watchRequest = 0;

  async function read(page: WikiPage) {
    if (saving || !manager) return;
    reading = page;
    watching = null;
    watchError = false;
    problem = '';
    await tick();
    const article = document.querySelector('[data-reading]');
    if (article instanceof HTMLElement) article.focus();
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
      reading = null;
      saved = '';
      await close();
    } catch {
      problem = 'delete';
    } finally {saving = false;}
  }

  async function open(page: WikiPage | null, create = true, editTemplate = false) {
    if (!manager || saving || (!create && !page)) return;
    const template = create && page?.path && page.sha ? {path:page.path,sha:page.sha} : null;
    if (create && page && !template) return;
    saved = problem = '';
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
    editing = true;
    await tick();
    nameInput?.focus();
  }

  async function close() {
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
    if (!manager || !draft || saving || signal.aborted) return;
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
      query = category = '';
      saved = frontmatter.name;
      await close();
    } catch {
      if (!signal.aborted) problem = committed ? 'refresh' : 'uncertain';
    } finally {
      saving = false;
    }
  }
</script>

<svelte:window onbeforeunload={guard} />

<small>{campaign.gameType} · {manager ? t('GM workspace','Рабочая область мастера') : t('Player portal','Портал игрока')}</small>
<h1>{campaign.name}</h1>
<div class="tools">
  <a href={resolve(boardPath)}>{t('Investigation','Расследование')} ↗</a>
  {#if !draft && !settings && !saving}
    <Palette {t} {pages} {manager} {campaign} {boardPath} {dossier} {read}/>
  {/if}
  {#if manager && !draft && !reading && !settings}
    <button data-settings onclick={()=>settings=true}>{t('Settings','Настройки')}</button>
    <button data-new-template onclick={() => open(null,true,true)}>{t('New template','Новый шаблон')}</button>
    <button data-new-page onclick={() => open(null)}>＋ {t('New page','Новая страница')}</button>
  {/if}
</div>

{#if manager && settings}
  <Settings {api} {t} {signal} {denied} bind:editing done={()=>settings=false}/>
{:else if manager && reading}
  <article class="campaign" data-reading tabindex="-1">
    <small>{reading.frontmatter.category}</small>
    <h2>{reading.frontmatter.name}</h2>
    <div class="tools">
      <button disabled={saving} onclick={() => {reading = null;close();}}>{t('All pages','Все страницы')}</button>
      <button disabled={saving} data-edit onclick={() => open(reading,false)}>{t('Edit','Изменить')}</button>
      <button data-watch disabled={saving || watching===null} onclick={() => watch(watching?'DELETE':'POST')}>{watching?t('Unwatch','Отписаться'):t('Watch','Подписаться')}</button>
      <button disabled={saving || problem==='delete'} data-delete onclick={remove}>{t('Delete','Удалить')}</button>
    </div>
    {#if watchError}<p role="alert">{t('Watch unavailable.','Подписка недоступна.')}</p>{/if}
    {#if problem==='delete'}<p role="alert">{t('Check the current revision before retrying deletion.','Проверьте актуальную версию страницы перед повторным удалением.')}</p>{/if}
    {#key reading.slug}
      <Article {t} page={reading} {pages} {dossier} gm navigate={read}/>
    {/key}
  </article>
{:else if manager && draft}
  <h2>{draft.editTemplate && draft.create ? t('New template','Новый шаблон') : draft.editTemplate ? t('Edit template','Изменить шаблон') : draft.create ? t('New page','Новая страница') : t('Edit page','Редактирование страницы')}</h2>
  <form id="wiki-editor" class="setup" method="post" onsubmit={save}>
    <label>{t('Name','Название')}
      <input required name="name" bind:this={nameInput} bind:value={draft.frontmatter.name} disabled={saving}>
    </label>
    {#if !draft.editTemplate}
    <label>{t('Page ID','Идентификатор страницы')}
      <input name="slug" placeholder={slugify(draft.frontmatter.name || '') || t('From name','Из названия')} bind:value={draft.slug} readonly={!draft.create} disabled={saving}>
    </label>
    {/if}
    <label>{t('Category','Категория')}
      <input name="category" required list="categories" bind:value={draft.frontmatter.category} disabled={saving}>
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
        <select name="visibility" bind:value={draft.frontmatter.visibility} disabled={saving}>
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
    <label class="wide">Markdown
      <textarea name="body" rows="14" bind:value={draft.body} disabled={saving}></textarea>
    </label>
    <div class="wide">
      {draft.frontmatter.visibility === 'players' && draft.frontmatter.approvalStatus === 'approved' ? t('Visible to players after saving','После сохранения видно игрокам') : t('GM only','Только для мастера')}
      {#if draft.sha}<footer>{t('Revision','Версия')} · {draft.sha}</footer>{/if}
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
    </div>
    <button type="button" data-preview aria-expanded={preview} onclick={() => preview=!preview}>{t('GM preview','Предпросмотр мастера')}</button>
    {#if preview}<div class="wide"><Article {t} page={draft as ArticleData} {pages} {dossier} gm /></div>{/if}
    <button data-save disabled={saving || ['refresh','uncertain'].includes(problem)}>{t('Save','Сохранить')}</button>
    <button type="button" data-cancel disabled={saving} onclick={() => {
      if (confirm(t('Discard this draft?', 'Удалить этот черновик?'))) close();
    }}>{t('Cancel','Отмена')}</button>
  </form>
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
  <h2>{t('Pages','Страницы')} · {matches.length}</h2>
  <div class="setup">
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
  <div class="cards">
    {#each matches as page (page.slug)}
      {#if manager}
        <article class="campaign" data-page={page.slug}>
          {@render heading(page)}
          <button data-read onclick={() => read(page)}>{t('Read','Открыть')}</button>
          <button data-edit onclick={() => open(page,false)}>{t('Edit','Изменить')}</button>
        </article>
      {:else}
        <a class="campaign" data-page={page.slug} href={resolve(dossier(page.slug))}>{@render heading(page)}</a>
      {/if}
    {:else}
      <p>{t('No matching pages.','Страницы не найдены.')}</p>
    {/each}
  </div>
{/if}

{#snippet heading(page: WikiPage)}
  <small>{page.frontmatter.category}</small>
  <h3>{page.frontmatter.name}</h3>
  {#if page.frontmatter.summary}<p>{page.frontmatter.summary}</p>{/if}
  {#if page.frontmatter.tags?.length}
    <div class="tags">{#each page.frontmatter.tags as tag,i (i)}<span>#{tag}</span>{/each}</div>
  {/if}
{/snippet}

<style>
  .wide {flex:1 1 100%;min-width:0}
  textarea {width:100%;min-width:0;resize:vertical;color:inherit;background:var(--paper);font:1rem/1.6 monospace;padding:.75rem;border:1px solid var(--line);border-radius:6px}
  input[type="checkbox"] {width:auto}
  summary {padding:.75rem 0;cursor:pointer;color:var(--accent)}
  article button {margin-top:1rem}
</style>
