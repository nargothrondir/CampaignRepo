<script lang="ts">
  import { AppBar } from '@skeletonlabs/skeleton-svelte';
  import { resolve } from '$app/paths';
  import type { ArticleData, WikiVisit, Campaign, Person, Invite, Snapshot, DossierPath, BoardPath } from './src/models';
  import { sessionChanges } from './src/session.js';
  import { onMount, tick } from 'svelte';

  import { afterNavigate, beforeNavigate, goto } from '$app/navigation';
  import { untrack } from 'svelte';
  import { MediaQuery } from 'svelte/reactivity';
  import { ArrowLeft, Box, Check, ChevronRight, Ellipsis, LoaderCircle, LogOut, Monitor, Moon, PanelLeft, ScanEye, Search, Sun, X } from '@lucide/svelte';
  import Access from './Access.svelte';
  import Divider from './Divider.svelte';
  import Tip from './Tip.svelte';
  import './shell.css';

  // The campaign layout remounts this view on each path or query change.
  let { screen, params = {}, Wiki = undefined, Article = undefined }: {
    screen: string; params?: {id?: string; slug?: string; token?: string};
    Wiki?: typeof import('./Wiki.svelte').default; Article?: typeof import('./Article.svelte').default;
  } = $props();
  const { id, slug, token } = untrack(() => params);
  const api = '/api/campaigns/' + id;
  const boardPath: BoardPath = `campaigns/${id}/investigation`;
  const dossier = (key: string): DossierPath => `campaigns/${id}/pages/${encodeURIComponent(key)}`;

  function setting(key: string, values: string[], fallback: string, cookie?: string) {
    try {
      if (cookie) {
        const selected = document.cookie.split('; ').find(v => v.startsWith(cookie + '='))?.split('=')[1];
        if (selected && values.includes(selected)) return selected;
      }
    } catch { /* Cookies may be disabled independently of local storage. */ }
    try {
      const stored = localStorage.getItem('m3.' + key);
      if (stored && values.includes(stored)) return stored;
    } catch { /* Storage may be disabled. */ }
    return fallback;
  }
  let ru = $state(setting('language', ['ru','en'], navigator.language.split('-')[0], 'cr-locale') === 'ru');
  const t = (en: string, russian: string) => ru ? russian : en;
  const system = new MediaQuery('(prefers-color-scheme: dark)');
  const mobile = new MediaQuery('(max-width: 900px)');
  let mode = $state(setting('theme', ['system','light','dark'], 'system', 'cr-appearance'));
  const modes = $derived([
    {id:'system', name:t('System','Как в системе'), icon:Monitor},
    {id:'light', name:t('Light','Светлая'), icon:Sun},
    {id:'dark', name:t('Dark','Тёмная'), icon:Moon}
  ]);
  const index = $derived(modes.findIndex(item => item.id === mode));
  const current = $derived(modes[index]);
  const next = $derived(modes[(index + 1) % modes.length]);
  const dark = $derived(mode === 'system' ? system.current : mode === 'dark');
  let scale = $state(Number(setting('scale', ['16','18','20'], '16')));
  let reading: HTMLDivElement;
  $effect(() => {
    const html = document.documentElement;
    html.lang = ru ? 'ru' : 'en';
    html.dataset.theme = dark ? 'dark' : 'light';
    html.dataset.scale = String(scale);
    try {
      localStorage.setItem('m3.language', html.lang);
      localStorage.setItem('m3.theme', mode);
      localStorage.setItem('m3.scale', String(scale));
    } catch { /* Preferences still work without browser storage. */ }
  });

  function preference(name: string,value: string){
    try {
      document.cookie=name+'='+value+'; Path=/; SameSite=Lax; Max-Age=31536000'+(location.protocol==='https:'?'; Secure':'');
    } catch { /* Keep the in-memory choice when cookies are blocked. */ }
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

  // Per mounted campaign only. Kit stores an opaque key, never a slug or filter.
  const visits: WikiVisit[] = [];
  let visitOwner: number | undefined;
  afterNavigate(({type,from,to}) => {
    if (portal && type === 'popstate' && from?.url.pathname === to?.url.pathname && from?.url.search === to?.url.search) {
      // Recheck session, membership and snapshot before resolving a history entry.
      void load(false, true);
    }
  });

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
  const entries = $derived.by(() => board?.entries.filter(e =>
    nodes.has(e.source) && (!e.target || nodes.has(e.target)) &&
    (!page || e.source === page.slug || e.target === page.slug)
  ) ?? []);
  const campaign = $derived(campaigns.find(c => String(c.id) === id));

  let workspace = $state(false);
  let viewHref = $state('');
  let fold = $state(false);
  let zoom = $state(false);
  let filter = $state('');
  let catalog = $state<HTMLDialogElement>();
  const playerDesk = $derived(Boolean(writable && page && wiki && Article && board && campaign && status === 'ready'));
  const edition = $derived(playerDesk || (status === 'portal' && workspace));
  const manager = $derived(campaign?.role === 'gm' || campaign?.role === 'owner');
  // Only the server-projected player snapshot may feed this rail.
  const rows = $derived.by(() => {
    const term = filter.trim().toLowerCase();
    return playerDesk ? wiki?.pages.filter(({frontmatter:f,body}) =>
      [f.name,f.summary,f.tags,body].some(value=>String(value ?? '').toLowerCase().includes(term))) ?? [] : [];
  });
  async function collapse() {
    fold = true;
    await tick();
    document.querySelector<HTMLButtonElement>('[data-menu]')?.focus();
  }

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
    editing = workspace = zoom = fold = false;
    viewHref = filter = '';
    wiki = board = page = results = null;
    status = 'loading';
  }
  async function load(search = false, restoring = false) {
    if (!restoring) visits.length = 0;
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
        const role = list.campaigns.find(c => String(c.id) === id)?.role;
        if (user?.id !== visitOwner || (role !== 'owner' && role !== 'gm')) visits.length = 0;
        visitOwner = user?.id;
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

{#snippet observations()}
  <h2>{t('Notes and connections','Заметки и связи')} · {entries.length}</h2>
  <div class="cards observations">
    {#each entries as entry,i (i)}
      <article class="card entry" data-color={entry.color}>
        <strong>{@render person(entry.source)}{#if entry.target} → {@render person(entry.target)}{/if}</strong>
        <p class="text">{entry.text}</p>
        {@render tags(entry.tags)}
        <footer>{entry.updatedBy} · {new Date(entry.updatedAt).toLocaleString(ru ? 'ru' : 'en')}</footer>
      </article>
    {/each}
  </div>
{/snippet}

{#snippet searchHits()}
  {#if results}
    <section class="card results" aria-live="polite">
      <h2>{t('Results','Результаты')} · {results.length}</h2>
      {#each results as hit,i (i)}
        <a href={resolve(dossier(hit.slug))}>{hit.title}</a>
      {/each}
    </section>
  {/if}
{/snippet}

{#snippet relationships()}
  {#if page}
  {#each page.outgoingLinks ?? [] as link,i (i)}
    {#if nodes.has(link.target)}<p>{@render person(link.target)}</p>{/if}
  {/each}
  {#each page.frontmatter.relationships ?? [] as link,i (i)}
    {#if nodes.has(link.target)}<p>{link.label || link.type} → {@render person(link.target)}</p>{/if}
  {/each}
  {/if}
{/snippet}

{#snippet appearance()}
  <Tip class={edition?'btn-icon btn-icon-sm':'btn btn-icon'} data-theme-toggle data-theme-mode={current.id}
    label={t(`Theme · ${current.name}. Switch to ${next.name}`, `Тема · ${current.name}. Переключить на «${next.name}»`)}
    onclick={() => {mode = next.id;if(writable)preference('cr-appearance',mode)}}>
    <current.icon size={18} aria-hidden="true" />
  </Tip>
  <Tip class={edition?'btn-icon btn-icon-sm':'btn btn-icon'} data-more label={t('Reading settings','Настройки чтения')} popovertarget="reading">
    <Ellipsis size={18} aria-hidden="true" />
  </Tip>
{/snippet}

{#snippet account()}
  <Tip class="btn" data-language label={t('RU — Switch to Russian', 'EN — Перейти на английский')}
    onclick={() => {ru = !ru;if(writable)preference('cr-locale',ru?'ru':'en')}}>{t('RU','EN')}</Tip>
  {#if user}<Tip class="btn btn-icon" data-logout label={t('Sign out','Выйти')} onclick={logout}><LogOut size={18}/></Tip>{/if}
{/snippet}

{#snippet utilities()}
  {#if manager && playerDesk}
    <Tip data-leave data-portal class="btn btn-sm tool" label={t('Return to GM catalog','Вернуться в каталог мастера')}
      onclick={()=>goto(resolve(`campaigns/${id}`))}><ScanEye size={18}/></Tip>
  {:else if manager && viewHref}
    <Tip data-view data-player-view class="btn btn-sm tool" disabled={editing} label={t('Player view','Глазами игрока')}
      onclick={()=>goto(resolve(viewHref as DossierPath))}><ScanEye size={18}/></Tip>
  {/if}
  {@render appearance()}
{/snippet}

<div class={{edition,paper:edition,detail:edition,dark:edition && dark,world:playerDesk}} data-scale={scale}>
{#if edition}
  {#if !mobile.current}
    <AppBar class="banner"><AppBar.Toolbar class="bar">
      <AppBar.Headline>
        <a class="brand" href={resolve('/dashboard')}><Box size={20}/> CampaignRepo <span>/ &nbsp; {campaign?.name}</span></a>
      </AppBar.Headline>
      <AppBar.Trail class="tools">{@render utilities()}</AppBar.Trail>
    </AppBar.Toolbar></AppBar>
  {/if}
{:else}
<AppBar class="masthead">
  <AppBar.Toolbar class="shell-bar">
    <AppBar.Headline>
      <a aria-label="CampaignRepo" class="brand" href={resolve('/dashboard')}>
        <svg aria-hidden="true" width="30" height="34" viewBox="0 0 32 36" fill="none" stroke="currentColor">
          <path d="M16 1 31 18 16 35 1 18Z M16 6V30 M6 18H26"/>
          <circle cx="16" cy="18" r="8"/>
          <path d="M16 10Q5 18 16 26Q27 18 16 10" fill="currentColor"/>
        </svg>
        <span>CampaignRepo</span>
      </a>
    </AppBar.Headline>
    <AppBar.Trail>
      <nav aria-label={t('Application','Приложение')}>
        {@render account()}
        {@render appearance()}
      </nav>
    </AppBar.Trail>
  </AppBar.Toolbar>
</AppBar>
{/if}
<div id="reading" class={{preferences:edition}} bind:this={reading} popover="auto" role="group" aria-label={t('Reading settings','Настройки чтения')}>
  <strong>{t('Document text size','Размер текста документа')}</strong>
  {#each [16,18,20] as n (n)}
    <button class="btn" data-size={n} aria-pressed={scale === n} onclick={() => {scale=n;reading.hidePopover()}}>
      {n} px{#if scale === n}<Check size={18} aria-hidden="true" />{/if}
    </button>
  {/each}
  {#if edition && id}
    <nav class="sections" aria-label={t('Sections','Разделы')}>
      <a class="btn" href={resolve('/dashboard')}>{t('Campaigns','Кампании')}</a>
      <a class="btn" href={resolve(boardPath)}>{t('Investigation','Расследование')}</a>
      {#if manager}
        <a class="btn" data-members href={resolve(`campaigns/${id}/admin`)}>{t('Members','Участники')}</a>
      {/if}
    </nav>
    {#if playerDesk}
      <form role="search" onsubmit={event=>{event.preventDefault();reading.hidePopover();load(true)}}>
        <input type="search" bind:value={query} maxlength="120" aria-label={t('Search campaign','Поиск по кампании')} placeholder={t('Campaign','Кампания')}/>
        <button class="btn" aria-label={t('Search','Найти')}><Search size={18}/></button>
      </form>
    {/if}
    {@render account()}
  {/if}
</div>
<span role="status" class="sr-only" data-loading-status>{status === 'loading' || !active ? t('Loading…','Загрузка…') : ''}</span>
<main aria-busy={status === 'loading' || !active} class={{'edition-main':edition}}>
  {#if sessionError}<p role="alert">{t('Sign out failed.','Не удалось выйти.')}</p>{/if}
  {#if !edition && (id || screen === 'dashboard' || status === 'accounts')}
    <nav class="trail" aria-label={t('Sections','Разделы')}>
      <a class={{back: !slug}} href={resolve('/dashboard')} aria-current={screen==='dashboard'?'page':undefined}>{t('Campaigns','Кампании')}</a>
      {#if id}
        {#if user && campaign?.storageBackend === 'local'}
          {#if portal}
            <span aria-current="page">{t('Catalog','Каталог')}</span>
          {:else}
            <a data-portal href={resolve(`campaigns/${id}`)}>
              {page && ['gm','owner'].includes(campaign.role) ? t('GM catalog','Каталог мастера') : t('Catalog','Каталог')}
            </a>
          {/if}
        {/if}
        <a class={{back: !!slug}} href={resolve(boardPath)} aria-current={screen==='board'||slug?'page':undefined}>{#if slug}<ArrowLeft size={16} aria-hidden="true" />{/if}{t('Investigation','Расследование')}</a>
        {#if user && campaign && ['owner','gm'].includes(campaign.role)}
          <a data-members href={resolve(`campaigns/${id}/admin`)} aria-current={manage?'page':undefined}>{t('Members','Участники')}</a>
        {/if}
      {:else if user}
        <a href={resolve('/change-password')}>{t('Change password','Сменить пароль')}</a>
        {#if user.isAdmin}<a data-accounts href={resolve('/admin')} aria-current={screen==='admin'?'page':undefined}>{t('Accounts','Аккаунты')}</a>{/if}
      {/if}
    </nav>
  {/if}
  {#if !edition && status === 'ready' && (id || !user)}<small class="badge preset-tonal">{t('Read only','Только чтение')}</small>{/if}
  {#if status === 'error'}
    <p role="alert">{t('Unavailable. Check your session and access.', 'Недоступно. Проверьте сеанс и права доступа.')}</p>
    <button class="btn preset-outlined" onclick={() => load()}>{t('Retry','Повторить')}</button>
  {:else if status === 'loading' || !active}
    <div data-loading class="flex justify-center py-8">
      <LoaderCircle aria-hidden="true" class="motion-safe:animate-spin" size={24}/>
    </div>
  {:else if status === 'portal' && Wiki && campaign && wiki}
    <Wiki {t} {visits} {campaign} {wiki} {api} {boardPath} {dossier} signal={active.signal} {denied} bind:editing bind:workspace bind:viewHref {utilities} />
  {:else if status !== 'ready'}
    <Access {t} {user} view={status} {campaign} list={people} {invites} {token} {invitation} signal={active.signal} {denied} />
  {:else if !id}
    <h1>{t('Campaigns','Кампании')}</h1>
    <div class="cards library">
      {#each campaigns as c (c.id)}
        <div>
        <a class="card campaign" href={resolve(`campaigns/${c.id}/investigation`)}>
          <small>{c.gameType}</small><h2>{c.name} <ChevronRight size={18} aria-hidden="true" /></h2>
          <span class="badge preset-tonal">{c.role === 'player' ? t('Player','Игрок') : c.role === 'gm' ? t('GM','Мастер') : t('Owner','Владелец')}</span>
        </a>
        {#if user && c.storageBackend === 'local'}
          <a class="manage" data-portal href={resolve(`campaigns/${c.id}`)}>{t('Catalog','Каталог')} <ChevronRight size={16} aria-hidden="true" /></a>
        {/if}
        {#if user && ['owner','gm'].includes(c.role)}
          <a class="manage" data-members href={resolve(`campaigns/${c.id}/admin`)}>{t('Members','Участники')} <ChevronRight size={16} aria-hidden="true" /></a>
        {/if}
        </div>
      {:else}
        <p>{t('No campaigns available.','Нет доступных кампаний.')}</p>
      {/each}
    </div>
    {#if user}<Access {t} view="create" {gameTypes} signal={active.signal} {denied} />{/if}
  {:else if playerDesk && page && wiki && Article}
    <div class={['workspace','dossier',{fold,zoom}]}>
      {#snippet catalogContents()}
        <div class="line">
          <strong>{t('Catalog','Каталог')}</strong>
          {#if mobile.current}
            <Tip class="btn-icon btn-icon-sm" label={t('Close','Закрыть')} onclick={()=>catalog?.close()}><X size={18}/></Tip>
          {/if}
        </div>
        <input type="search" aria-label={t('Search catalog','Поиск в каталоге')} placeholder={t('Search the world','Поиск по миру')} bind:value={filter} maxlength="120"/>
        <div class="results">
          {#each rows as item (item.slug)}
            <button aria-current={item.slug===page?.slug} onclick={()=>{catalog?.close();if(item.slug!==page?.slug)void goto(resolve(dossier(item.slug)))}}>
              <span class="identity">{item.frontmatter.name}<small>{item.frontmatter.summary}</small></span>
            </button>
          {:else}
            {#if filter}<p>{t('Nothing found','Ничего не найдено')}</p>{/if}
          {/each}
        </div>
      {/snippet}
      {#if mobile.current}
        <dialog id="catalog" bind:this={catalog} aria-label={t('Catalog','Каталог')}>{@render catalogContents()}</dialog>
      {:else if !fold && !zoom}
        <nav id="catalog" aria-label={t('Catalog','Каталог')}>{@render catalogContents()}</nav>
        <Divider {t} controls="catalog" {collapse}/>
      {/if}
      {#snippet toolbar()}
        <Tip data-prev data-portal={manager ? undefined : true} class="btn-icon btn-icon-sm"
          label={manager?t('Investigation','Расследование'):t('Back to catalog','Назад в каталог')}
          onclick={()=>manager?goto(resolve(boardPath)):goto(resolve(`campaigns/${id}`))}><ArrowLeft size={18}/></Tip>
        <Tip class="btn btn-sm tool" data-menu aria-controls={mobile.current||(!fold && !zoom)?'catalog':undefined}
          label={t('Catalog','Каталог')} aria-expanded={mobile.current?undefined:!fold && !zoom}
          aria-haspopup={mobile.current?'dialog':undefined}
          onclick={()=>{
            if(mobile.current) catalog?.showModal();
            else if(zoom){zoom=false;fold=false}
            else fold=!fold;
          }}><PanelLeft size={18}/><span class="touch">{t('Catalog','Каталог')}</span></Tip>
      {/snippet}
      {#snippet heading()}
        {#if mobile.current}<div class="tools">{@render utilities()}</div>{/if}
      {/snippet}
      {#snippet intro()}
        {#if manager}
          <p data-projection>{t('Player view · Saved version using your groups. Other groups may see different text. Board notes use your own access.','Вид игрока · Сохранённая версия для ваших групп. В других группах текст может отличаться. Заметки доски показаны с вашими правами.')}</p>
        {/if}
        {@render searchHits()}
        {#if page}
          {#if portrait(nodes.get(page.slug))}{@render avatar(nodes.get(page.slug))}{/if}
          {#if page.frontmatter.summary && page.frontmatter.summary!==page.content}<p>{page.frontmatter.summary}</p>{/if}
          {@render tags(page.frontmatter.tags)}
        {/if}
      {/snippet}
      {#snippet after()}
        {@render relationships()}
        {#if entries.length}{@render observations()}{/if}
      {/snippet}
      <Article edition {toolbar} {heading} {intro} {after} bind:zoom {t} {dossier}
        page={{...page,body:page.content} as ArticleData} pages={wiki.pages as ArticleData[]} />
    </div>
  {:else if board && campaign}
    <div class="tools investigation-tools">
      <strong>{campaign.name}</strong>
      <form role="search" onsubmit={e => { e.preventDefault(); load(true); }}>
        <input class="input" type="search" bind:value={query} maxlength="120" placeholder={t('Search the campaign','Поиск по кампании')} aria-label={t('Search the campaign','Поиск по кампании')}/>
        <button class="btn"><Search size={18} aria-hidden="true" />{t('Search','Найти')}</button>
      </form>
    </div>
    {@render searchHits()}
    {#if page}
      {#if writable && manager}
        <p data-projection>{t('Player view · Saved version using your groups. Other groups may see different text. Board notes use your own access.','Вид игрока · Сохранённая версия для ваших групп. В других группах текст может отличаться. Заметки доски показаны с вашими правами.')}</p>
      {/if}
      <article class="dossier">
        <div class="plain">
            <header class="identity">
              <div>
                <small>{t('Dossier','Досье')} · {page.frontmatter.category}</small>
                <h1>{page.frontmatter.name}</h1>
                {#if page.frontmatter.summary}<p>{page.frontmatter.summary}</p>{/if}
                {@render tags(page.frontmatter.tags)}
              </div>
              {@render avatar(nodes.get(page.slug))}
            </header>
            {#if page.content}<p class="text">{page.content}</p>{/if}
            {@render relationships()}
          </div>
      </article>
    {:else}
      <h1>{t('Investigation','Расследование')}</h1>
      <h2>{t('Dossiers','Досье')} · {board.nodes.length}</h2>
      <div class="cards pins">
        {#each board.nodes as node (node.slug)}
          <a class="card pin" href={resolve(dossier(node.slug))}>
            {@render avatar(node)}
            <div><small>{node.category}</small><h3>{node.name}</h3>{@render tags(node.tags)}</div>
          </a>
        {/each}
      </div>
    {/if}
    {@render observations()}
  {/if}
</main>
</div>

<style>
  main.edition-main {display:flex;flex:1;flex-direction:column;min-height:0;min-width:0;width:100%;padding:0}
  .edition .brand span {overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:50vw}
  .edition #reading {inset:48px 12px auto auto;padding:6px;background:var(--bg);color:var(--ink);border:1px solid var(--rule);border-radius:10px}
  .edition #reading .sections {display:grid;gap:0;border-block:1px solid var(--rule)}
  .edition #reading .sections a {justify-content:flex-start;text-decoration:none;min-height:44px}
  .edition #reading .sections a:hover {background:var(--tone)}
  .edition #reading form {gap:4px;margin:.5rem 0}
  .edition #reading form input {margin:0;flex:1}
  .edition #reading form button {width:44px}
  .edition .dossier #catalog .identity {display:block;margin:0;min-width:0}
  .edition .dossier #catalog small {white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .edition .dossier dialog#catalog {padding:0;gap:0}
  .edition .dossier dialog#catalog .results {flex:0 1 auto;padding-bottom:8px}
  .edition .dossier dialog#catalog .line {flex:none}
  .edition .dossier :global(.portrait) {width:clamp(48px,10vw,100px);float:right;margin:0 0 .75rem .75rem}
</style>
