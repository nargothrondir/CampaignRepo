<script>
  import { onMount, tick } from 'svelte';

  const match = /^\/campaigns\/([1-9]\d*)\/(?:investigation|graph|pages\/([^/]+))\/?$/.exec(location.pathname);
  const id = match?.[1];
  const slug = match?.[2];
  const api = '/api/campaigns/' + id;
  const boardPath = '/campaigns/' + id + '/investigation';
  const dossier = key => '/campaigns/' + id + '/pages/' + encodeURIComponent(key);

  function setting(key, fallback) {
    try { return localStorage.getItem('m3.' + key) || fallback; }
    catch { return fallback; }
  }
  let ru = $state(setting('language', navigator.language.split('-')[0]) === 'ru');
  let dark = $state(setting('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') === 'dark');
  const t = (en, russian) => ru ? russian : en;
  $effect(() => {
    const html = document.documentElement;
    html.lang = ru ? 'ru' : 'en';
    html.dataset.theme = dark ? 'dark' : 'light';
    try {
      localStorage.setItem('m3.language', html.lang);
      localStorage.setItem('m3.theme', html.dataset.theme);
    } catch { /* Preferences still work without browser storage. */ }
  });

  let campaigns = $state.raw([]);
  let board = $state.raw(null);
  let page = $state.raw(null);
  let results = $state.raw(null);
  let query = $state('');
  let status = $state('loading');
  const nodes = $derived(new Map(board?.nodes.map(n => [n.slug, n])));
  const entries = $derived(board?.entries.filter(e => !page || e.source === page.slug || e.target === page.slug));
  const campaign = $derived(campaigns.find(c => String(c.id) === id));
  const fm = $derived(page?.frontmatter);

  async function get(url, signal) {
    const response = await fetch(url, { cache: 'no-store', redirect: 'error', signal });
    if (!response.ok) throw new Error('Unavailable');
    return response.json();
  }

  // Only preferences persist. Discard the previous projection before revalidation,
  // even when returning from the browser's back/forward cache.
  let active;
  function clear() {
    active?.abort();
    campaigns = [];
    board = page = results = null;
    status = 'loading';
  }
  async function load(search = false) {
    clear();
    active = new AbortController();
    const { signal } = active;
    try {
      const found = search && query.trim()
        ? await get('/api/search?' + new URLSearchParams({ q: query.trim(), campaignId: id, mode: 'player' }), signal)
        : null;
      const list = await get('/api/campaigns', signal);
      if (id && !list.campaigns.some(c => String(c.id) === id)) throw new Error('Unavailable');
      const detail = slug ? await get(api + '/pages/' + slug + '?mode=player', signal) : null;
      const investigation = id ? await get(api + '/investigation', signal) : null;
      if (signal.aborted) return;
      campaigns = list.campaigns;
      page = detail?.page;
      board = investigation;
      results = found?.results ?? null;
      status = 'ready';
      if (!search && !slug && board) {
        const focus = new URLSearchParams(location.search).get('focus');
        if (focus && board.nodes.some(n => n.slug === focus)) {
          await tick();
          if (!signal.aborted) document.querySelector('.pin[href="' + dossier(focus) + '"]')?.focus();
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
    return () => active?.abort();
  });

  // Portrait URLs are server projections. Never turn user content into HTML.
  function portrait(node) {
    const path = node?.image;
    if (!path?.startsWith('/campaign-media/' + id + '/')) return;
    const url = new URL(path, location.origin);
    if (url.origin === location.origin && url.pathname === path) return path;
  }
</script>

<svelte:window onpagehide={clear} onpageshow={event => { if (event.persisted) load(); }} />

{#snippet avatar(node)}
  <div class="portrait">
    {#if portrait(node)}
      <img alt="" src={portrait(node)} loading="lazy">
    {:else}
      <span aria-hidden="true">{node?.name?.slice(0,1)}</span>
    {/if}
  </div>
{/snippet}

{#snippet tags(values)}
  {#if values?.length}
    <div class="tags">{#each values as tag}<span>#{tag}</span>{/each}</div>
  {/if}
{/snippet}

{#snippet person(key)}
  {#if nodes.has(key)}<a href={dossier(key)}>{nodes.get(key).name}</a>{/if}
{/snippet}

<header>
  <a class="brand" href="/dashboard"><span aria-hidden="true">✧</span> CampaignRepo</a>
  <nav>
    <button data-language aria-label={t('Switch to Russian', 'Перейти на английский')} onclick={() => ru = !ru}>{t('RU','EN')}</button>
    <button data-theme-toggle aria-label={dark ? t('Light theme','Светлая тема') : t('Dark theme','Тёмная тема')} onclick={() => dark = !dark}>{dark ? '☀' : '☾'}</button>
  </nav>
</header>
<main>
  <div class="trail">
    {#if id}
      <a class="back" href={slug ? boardPath : '/dashboard'}>← {slug ? t('Investigation','Расследование') : t('Campaigns','Кампании')}</a>
    {/if}
    <small>{t('Read only','Только чтение')}</small>
  </div>
  {#if status === 'error'}
    <p role="alert">{t('Unavailable. Check your session and access.', 'Недоступно. Проверьте сеанс и права доступа.')}</p>
    <button onclick={() => load()}>{t('Retry','Повторить')}</button>
  {:else if status === 'loading'}
    <p role="status">{t('Loading…','Загрузка…')}</p>
  {:else if !id}
    <h1>{t('Campaigns','Кампании')}</h1>
    <div class="cards">
      {#each campaigns as c}
        <a class="campaign" href={'/campaigns/' + c.id + '/investigation'}>
          <small>{c.gameType}</small><h2>{c.name} ↗</h2>
          {c.role === 'player' ? t('Player','Игрок') : c.role === 'gm' ? t('GM','Мастер') : t('Owner','Владелец')}
        </a>
      {:else}
        <p>{t('No campaigns available.','Нет доступных кампаний.')}</p>
      {/each}
    </div>
  {:else}
    <div class="tools">
      <strong>{campaign.name}</strong>
      <form role="search" onsubmit={e => { e.preventDefault(); load(true); }}>
        <input type="search" bind:value={query} maxlength="120" placeholder={t('Search the campaign','Поиск по кампании')} aria-label={t('Search the campaign','Поиск по кампании')}/>
        <button>{t('Search','Найти')}</button>
      </form>
    </div>
    {#if results}
      <section class="results" aria-live="polite">
        <h2>{t('Results','Результаты')} · {results.length}</h2>
        {#each results as hit}
          <a href={dossier(hit.slug)}>{hit.title}</a>
        {/each}
      </section>
    {/if}
    {#if page}
      <article class="dossier">
        {@render avatar(nodes.get(page.slug))}
        <div>
          <small>{t('Dossier','Досье')} · {fm.category}</small>
          <h1>{fm.name}</h1>
          {#if fm.summary}<p>{fm.summary}</p>{/if}
          {@render tags(fm.tags)}
          {#if page.content}<p class="text">{page.content}</p>{/if}
          {#each page.outgoingLinks ?? [] as link}
            {#if nodes.has(link.target)}<p>{@render person(link.target)}</p>{/if}
          {/each}
          {#each fm.relationships ?? [] as link}
            {#if nodes.has(link.target)}<p>{link.label || link.type} → {@render person(link.target)}</p>{/if}
          {/each}
        </div>
      </article>
    {:else}
      <h1>{t('Investigation','Расследование')}</h1>
      <h2>{t('Dossiers','Досье')} · {board.nodes.length}</h2>
      <div class="cards">
        {#each board.nodes as node}
          <a class="pin" href={dossier(node.slug)}>
            {@render avatar(node)}
            <div><small>{node.category}</small><h3>{node.name}</h3>{@render tags(node.tags)}</div>
          </a>
        {/each}
      </div>
    {/if}
    <h2>{t('Notes and connections','Заметки и связи')} · {entries.length}</h2>
    <div class="cards">
      {#each entries as entry}
        <article class="entry" data-color={entry.color}>
          <strong>{@render person(entry.source)}{#if entry.target} → {@render person(entry.target)}{/if}</strong>
          <p class="text">{entry.text}</p>
          {@render tags(entry.tags)}
          <footer>{entry.updatedBy} · {new Date(entry.updatedAt).toLocaleString(ru ? 'ru' : 'en')}</footer>
        </article>
      {/each}
    </div>
  {/if}
</main>
