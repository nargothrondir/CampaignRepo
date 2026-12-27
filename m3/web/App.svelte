<script lang="ts">
  import { AppBar } from '@skeletonlabs/skeleton-svelte';
  import { resolve } from '$app/paths';
  import type { ArticleData, Campaign, Person, Invite, Snapshot, DossierPath, BoardPath } from './src/models';
  import { sessionChanges } from './src/session.js';
  import { onMount, tick } from 'svelte';

  import { beforeNavigate } from '$app/navigation';
  import { untrack } from 'svelte';
  import Access from './Access.svelte';

  // The campaign layout remounts this view on each path or query change.
  let { screen, params = {}, Wiki = undefined, Article = undefined }: {
    screen: string; params?: {id?: string; slug?: string; token?: string};
    Wiki?: typeof import('./Wiki.svelte').default; Article?: typeof import('./Article.svelte').default;
  } = $props();
  const { id, slug, token } = untrack(() => params);
  const api = '/api/campaigns/' + id;
  const boardPath: BoardPath = `campaigns/${id}/investigation`;
  const dossier = (key: string): DossierPath => `campaigns/${id}/pages/${encodeURIComponent(key)}`;

  function setting(key: string, fallback: string) {
    const cookie = key==='language'?'cr-locale':'cr-appearance';
    const selected = document.cookie.split('; ').find(v=>v.startsWith(cookie+'='))?.split('=')[1];
    if (selected && (key==='language'?['ru','en']:['light','dark']).includes(selected)) return selected;
    if (selected==='system') return fallback;
    try { return localStorage.getItem('m3.' + key) || fallback; }
    catch { return fallback; }
  }
  let ru = $state(setting('language', navigator.language.split('-')[0]) === 'ru');
  let dark = $state(setting('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') === 'dark');
  const t = (en: string, russian: string) => ru ? russian : en;
  $effect(() => {
    const html = document.documentElement;
    html.lang = ru ? 'ru' : 'en';
    html.dataset.theme = dark ? 'dark' : 'light';
    try {
      localStorage.setItem('m3.language', html.lang);
      localStorage.setItem('m3.theme', html.dataset.theme);
    } catch { /* Preferences still work without browser storage. */ }
  });

  function preference(name: string,value: string){
    document.cookie=name+'='+value+'; Path=/; SameSite=Lax; Max-Age=31536000'+(location.protocol==='https:'?'; Secure':'');
  }
  const writable = !!document.querySelector('meta[name="campaignrepo-mode"][content="m5"]');
  let invitation = $state.raw<{campaignName:string; role:string} | null>(null);
  let invites = $state.raw<Invite[]>([]);
  const portal = $derived(writable && screen === 'portal');
  let wiki = $state.raw<Snapshot | null>(null);
  let editing = $state(false);
  const discard = () => !editing || confirm(t('Discard your unsaved changes?', 'Отменить несохранённые изменения?'));
  const manage = $derived(screen === 'members');

  beforeNavigate(navigation => {
    // Full document exits are handled by the editor's beforeunload guard.
    if (!navigation.willUnload && !discard()) navigation.cancel();
  });
  let user = $state.raw<{id: number, isAdmin: boolean, mustChangePassword: boolean} | null>(null);
  let people = $state.raw<Person[]>([]);
  let gameTypes = $state.raw<string[]>([]);
  let sessionError = $state(false);

  function denied() {
    clear();
    query = '';
    status = 'error';
  }

  async function logout() {
    if (!discard()) return;
    sessionError = false;
    try {
      const response = await fetch('/api/auth/logout', {
        method:'POST', body:'{}', cache:'no-store', redirect:'error',
        headers:{'Content-Type':'application/json'}
      });
      if (!response.ok || !(await response.json()).ok) throw new Error();
      sessionChanges?.postMessage(null);
      clear();
      location.replace('/login');
    } catch { sessionError = true; }
  }

  let campaigns = $state.raw<Campaign[]>([]);
  let board = $state.raw<{nodes: {image?: string, slug: string, name: string, category: string, tags: string[]}[], entries: {source: string, target?: string, text: string, color: string, tags: string[], updatedBy: string, updatedAt: string}[]} | null>(null);
  let page = $state.raw<{slug: string, frontmatter: {name: string, category: string, summary?: string, tags?: string[], relationships?: {target: string, label?: string, type: string}[]}, content: string, outgoingLinks?: {target: string}[]} | null>(null);
  let results = $state.raw<{slug: string, title: string}[] | null>(null);
  let query = $state('');
  let status = $state('loading');
  const nodes = $derived.by(() => new Map(board?.nodes.map(n => [n.slug, n])));
  const entries = $derived.by(() => board?.entries.filter(e => !page || e.source === page.slug || e.target === page.slug) ?? []);
  const campaign = $derived(campaigns.find(c => String(c.id) === id));

  async function get(url: string, signal: AbortSignal) {
    const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal });
    if (!response.ok) throw new Error('Unavailable');
    return response.json();
  }

  // Only preferences persist. Discard the previous projection before revalidation,
  // even when returning from the browser's back/forward cache.
  let active = $state.raw<AbortController | null>(null);
  function clear() {
    active?.abort();
    invitation = null;
    invites = [];
    user = null;
    people = [];
    sessionError = false;
    campaigns = [];
    editing = false;
    wiki = board = page = results = null;
    status = 'loading';
  }
  async function load(search = false) {
    clear();
    active = new AbortController();
    const { signal } = active;
    try {
      if (writable) {
        const session = await fetch('/api/m5/session', { cache:'no-store', redirect:'error', signal });
        if (signal.aborted) return;
        if (session.status === 401) {
          if (screen === 'login' || token) status = 'login';
          else location.replace('/login');
          return;
        }
        if (!session.ok) throw new Error('Unavailable');
        const info = await session.json();
        if (signal.aborted) return;
        if (!info.user?.id) throw new Error('Invalid user');
        user = info.user;
        gameTypes = info.gameTypes ?? ['Custom'];
        if (info.user.mustChangePassword && screen !== 'change-password' && !token) {
          location.replace('/change-password');
          return;
        }
        if (screen === 'change-password' || info.user.mustChangePassword) {
          status = 'rotation';
          return;
        }
        if (screen === 'login') {
          location.replace('/dashboard');
          return;
        }
        if (token) {
          const data = await get('/api/invites/' + token, signal);
          if (signal.aborted) return;
          if (!['player','gm'].includes(data.invite?.role)) throw new Error('Unavailable');
          invitation = data.invite;
          status = 'invite';
          return;
        }
        if (screen === 'admin') {
          if (!info.user.isAdmin) throw new Error('Unavailable');
          const data = await get('/api/admin/users', signal);
          if (signal.aborted) return;
          people = data.users;
          status = 'accounts';
          return;
        }
      } else if (token || manage || ['login','change-password','admin','portal'].includes(screen)) {
        throw new Error('Unavailable');
      }
      const found = search && query.trim()
        ? await get('/api/search?' + new URLSearchParams({ q: query.trim(), campaignId: String(id), mode: 'player' }), signal)
        : null;
      const list: {campaigns: Campaign[]} = await get('/api/campaigns', signal);
      if (id && !list.campaigns.some(c => String(c.id) === id)) throw new Error('Unavailable');
      if (portal) {
        const snapshot = await get(api + '/wiki', signal);
        if (signal.aborted) return;
        campaigns = list.campaigns;
        wiki = snapshot;
        status = 'portal';
        return;
      }
      if (manage) {
        const selected = list.campaigns.find(c => String(c.id) === id);
        if (!selected || !['owner','gm'].includes(selected.role)) throw new Error('Unavailable');
        const [data, links] = await Promise.all([
          get(api + '/admin/members', signal),
          get(api + '/admin/invites', signal)
        ]);
        if (signal.aborted) return;
        campaigns = list.campaigns;
        people = data.members;
        invites = links.invites;
        status = 'members';
        return;
      }
      const detail = slug ? await get(api + '/pages/' + encodeURIComponent(slug) + '?mode=player', signal) : null;
      const projected = writable && slug ? await get(api + '/wiki?mode=player', signal) : null;
      const investigation = id ? await get(api + '/investigation', signal) : null;
      if (signal.aborted) return;
      campaigns = list.campaigns;
      wiki = projected;
      page = detail?.page;
      board = investigation;
      results = found?.results ?? null;
      status = 'ready';
      if (!search && !slug && board) {
        const focus = new URLSearchParams(location.search).get('focus');
        if (focus && board.nodes.some(n => n.slug === focus)) {
          await tick();
          const pin = document.querySelector('.pin[href="' + resolve(dossier(focus)) + '"]');
          if (!signal.aborted && pin instanceof HTMLElement) pin.focus();
        }
      }
    } catch {
      if (!signal.aborted) {
        clear();
        query = '';
        status = 'error';
      }
    }
  }
  onMount(() => {
    load();
    function revalidate() {
      query = '';
      load();
    }
    sessionChanges?.addEventListener('message', revalidate);
    return () => {
      sessionChanges?.removeEventListener('message', revalidate);
      active?.abort();
    };
  });

  // Portrait URLs are server projections. Never turn user content into HTML.
  function portrait(node?: {image?: string}) {
    const path = node?.image;
    if (!path?.startsWith('/campaign-media/' + id + '/')) return;
    const url = new URL(path, location.origin);
    if (url.origin === location.origin && url.pathname === path) return path;
  }
</script>

<svelte:window onpagehide={clear} onpageshow={event => { if (event.persisted) load(); }} />

{#snippet avatar(node: {image?: string; name: string} | undefined)}
  <div class="portrait">
    {#if portrait(node)}
      <img alt="" src={portrait(node)} loading="lazy">
    {:else}
      <span aria-hidden="true">{node?.name?.slice(0,1)}</span>
    {/if}
  </div>
{/snippet}

{#snippet tags(values: string[] | undefined)}
  {#if values?.length}
    <div class="tags">{#each values as tag,i (i)}<span class="badge preset-tonal">#{tag}</span>{/each}</div>
  {/if}
{/snippet}

{#snippet person(key: string)}
  {#if nodes.has(key)}<a href={resolve(dossier(key))}>{nodes.get(key)?.name}</a>{/if}
{/snippet}

<AppBar class="masthead">
  <AppBar.Toolbar class="shell-bar">
    <AppBar.Headline>
      <a class="brand" href={resolve('/dashboard')}>
        <svg aria-hidden="true" width="30" height="34" viewBox="0 0 32 36" fill="none" stroke="currentColor">
          <path d="M16 1 31 18 16 35 1 18Z M16 6V30 M6 18H26"/>
          <circle cx="16" cy="18" r="8"/>
          <path d="M16 10Q5 18 16 26Q27 18 16 10" fill="currentColor"/>
        </svg>
        CampaignRepo
      </a>
    </AppBar.Headline>
    <AppBar.Trail>
      <nav aria-label={t('Application','Приложение')}>
        <button class="btn" data-language aria-label={t('RU — Switch to Russian', 'EN — Перейти на английский')}
          onclick={() => {ru = !ru;if(writable)preference('cr-locale',ru?'ru':'en')}}>{t('RU','EN')}</button>
        <button class="btn" data-theme-toggle aria-label={dark ? t('Light theme','Светлая тема') : t('Dark theme','Тёмная тема')}
          onclick={() => {dark = !dark;if(writable)preference('cr-appearance',dark?'dark':'light')}}>
          <span aria-hidden="true">{dark ? '☀' : '☾'}</span>
        </button>
        {#if user}<button class="btn" data-logout onclick={logout}>{t('Sign out','Выйти')}</button>{/if}
      </nav>
    </AppBar.Trail>
  </AppBar.Toolbar>
</AppBar>
<main>
  {#if sessionError}<p role="alert">{t('Sign out failed.','Не удалось выйти.')}</p>{/if}
  {#if id || screen === 'dashboard' || status === 'accounts'}
    <nav class="trail" aria-label={t('Sections','Разделы')}>
      <a class={{back: !slug}} href={resolve('/dashboard')} aria-current={screen==='dashboard'?'page':undefined}>{t('Campaigns','Кампании')}</a>
      {#if id}
        {#if user && campaign?.storageBackend === 'local'}
          {#if portal}
            <span aria-current="page">{t('Catalog','Каталог')}</span>
          {:else}
            <a data-portal href={resolve(`campaigns/${id}`)}>{t('Catalog','Каталог')}</a>
          {/if}
        {/if}
        <a class={{back: !!slug}} href={resolve(boardPath)} aria-current={screen==='board'||slug?'page':undefined}>{t('Investigation','Расследование')}</a>
        {#if user && campaign && ['owner','gm'].includes(campaign.role)}
          <a data-members href={resolve(`campaigns/${id}/admin`)} aria-current={manage?'page':undefined}>{t('Members','Участники')}</a>
        {/if}
      {:else if user}
        <a href={resolve('/change-password')}>{t('Change password','Сменить пароль')}</a>
        {#if user.isAdmin}<a data-accounts href={resolve('/admin')} aria-current={screen==='admin'?'page':undefined}>{t('Accounts','Аккаунты')}</a>{/if}
      {/if}
    </nav>
  {/if}
  {#if status === 'ready' && (id || !user)}<small class="badge preset-tonal">{t('Read only','Только чтение')}</small>{/if}
  {#if status === 'error'}
    <p role="alert">{t('Unavailable. Check your session and access.', 'Недоступно. Проверьте сеанс и права доступа.')}</p>
    <button class="btn preset-outlined" onclick={() => load()}>{t('Retry','Повторить')}</button>
  {:else if status === 'loading' || !active}
    <p role="status">{t('Loading…','Загрузка…')}</p>
  {:else if status === 'portal' && Wiki && campaign && wiki}
    <Wiki {t} {campaign} {wiki} {api} {boardPath} {dossier} signal={active.signal} {denied} bind:editing />
  {:else if status !== 'ready'}
    <Access {t} {user} view={status} {campaign} list={people} {invites} {token} {invitation} signal={active.signal} {denied} />
  {:else if !id}
    <h1>{t('Campaigns','Кампании')}</h1>
    <div class="cards">
      {#each campaigns as c (c.id)}
        <div>
        <a class="card campaign" href={resolve(`campaigns/${c.id}/investigation`)}>
          <small>{c.gameType}</small><h2>{c.name} ↗</h2>
          <span class="badge preset-tonal">{c.role === 'player' ? t('Player','Игрок') : c.role === 'gm' ? t('GM','Мастер') : t('Owner','Владелец')}</span>
        </a>
        {#if user && c.storageBackend === 'local'}
          <a class="manage" data-portal href={resolve(`campaigns/${c.id}`)}>{t('Catalog','Каталог')} →</a>
        {/if}
        {#if user && ['owner','gm'].includes(c.role)}
          <a class="manage" data-members href={resolve(`campaigns/${c.id}/admin`)}>{t('Members','Участники')} →</a>
        {/if}
        </div>
      {:else}
        <p>{t('No campaigns available.','Нет доступных кампаний.')}</p>
      {/each}
    </div>
    {#if user}<Access {t} view="create" {gameTypes} signal={active.signal} {denied} />{/if}
  {:else if board && campaign}
    <div class="tools">
      <strong>{campaign.name}</strong>
      <form role="search" onsubmit={e => { e.preventDefault(); load(true); }}>
        <input class="input" type="search" bind:value={query} maxlength="120" placeholder={t('Search the campaign','Поиск по кампании')} aria-label={t('Search the campaign','Поиск по кампании')}/>
        <button class="btn">{t('Search','Найти')}</button>
      </form>
    </div>
    {#if results}
      <section class="card results" aria-live="polite">
        <h2>{t('Results','Результаты')} · {results.length}</h2>
        {#each results as hit,i (i)}
          <a href={resolve(dossier(hit.slug))}>{hit.title}</a>
        {/each}
      </section>
    {/if}
    {#if page}
      {#if writable && ['gm','owner'].includes(campaign.role)}
        <p data-projection>{t('Player view · Saved version using your groups. Other groups may see different text.','Вид игрока · Сохранённая версия для ваших групп. В других группах текст может отличаться.')}</p>
      {/if}
      <article class="card dossier">
        {@render avatar(nodes.get(page.slug))}
        <div>
          <small>{t('Dossier','Досье')} · {page.frontmatter.category}</small>
          <h1>{page.frontmatter.name}</h1>
          {#if page.frontmatter.summary}<p>{page.frontmatter.summary}</p>{/if}
          {@render tags(page.frontmatter.tags)}
          {#if writable && wiki && Article}
            <Article {t} {dossier} page={{...page,body:page.content} as ArticleData} pages={wiki.pages as ArticleData[]} />
          {:else if page.content}<p class="text">{page.content}</p>{/if}
          {#each page.outgoingLinks ?? [] as link,i (i)}
            {#if nodes.has(link.target)}<p>{@render person(link.target)}</p>{/if}
          {/each}
          {#each page.frontmatter.relationships ?? [] as link,i (i)}
            {#if nodes.has(link.target)}<p>{link.label || link.type} → {@render person(link.target)}</p>{/if}
          {/each}
        </div>
      </article>
    {:else}
      <h1>{t('Investigation','Расследование')}</h1>
      <h2>{t('Dossiers','Досье')} · {board.nodes.length}</h2>
      <div class="cards">
        {#each board.nodes as node (node.slug)}
          <a class="card pin" href={resolve(dossier(node.slug))}>
            {@render avatar(node)}
            <div><small>{node.category}</small><h3>{node.name}</h3>{@render tags(node.tags)}</div>
          </a>
        {/each}
      </div>
    {/if}
    <h2>{t('Notes and connections','Заметки и связи')} · {entries.length}</h2>
    <div class="cards">
      {#each entries as entry,i (i)}
        <article class="card entry" data-color={entry.color}>
          <strong>{@render person(entry.source)}{#if entry.target} → {@render person(entry.target)}{/if}</strong>
          <p class="text">{entry.text}</p>
          {@render tags(entry.tags)}
          <footer>{entry.updatedBy} · {new Date(entry.updatedAt).toLocaleString(ru ? 'ru' : 'en')}</footer>
        </article>
      {/each}
    </div>
  {/if}
</main>
