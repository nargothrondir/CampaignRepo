<script lang="ts">
  import { page } from '$app/state';
  import { resolve } from '$app/paths';
  import { t } from '$lib/demo.svelte';
  import './folio.css';
  let { children } = $props();
</script>

<header>
  <div class="wrap bar">
    <strong class="brand">
      <svg aria-hidden="true" width="30" height="34" viewBox="0 0 32 36" fill="none" stroke="currentColor">
        <path d="M16 1 31 18 16 35 1 18Z M16 6V30 M6 18H26"/>
        <circle cx="16" cy="18" r="8"/>
        <path d="M16 10Q5 18 16 26Q27 18 16 10" fill="currentColor"/>
      </svg>
      {t('Nightfall','Сумерки')}
    </strong>
    <nav>
      <a data-home href={resolve('/')} aria-current={page.url.pathname==='/'?'page':undefined}>{t('Directory','Картотека')}</a>
      <a data-favorites href={resolve('/favorites')} aria-current={page.url.pathname==='/favorites'?'page':undefined}>{t('Starred','Избранное')}</a>
      <a data-settings href={resolve('/settings')} aria-current={page.url.pathname==='/settings'?'page':undefined}>{t('Settings','Настройки')}</a>
    </nav>
  </div>
</header>
<main class="wrap">{@render children()}</main>
