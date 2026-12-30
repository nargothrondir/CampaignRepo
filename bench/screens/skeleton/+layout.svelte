<script lang="ts">
  import './style.css';
  import { AppBar } from '@skeletonlabs/skeleton-svelte';
  import { resolve } from '$app/paths';
  import { page } from '$app/state';
  import { t } from '$lib/demo.svelte';
  let { children } = $props();
  const settings = $derived(page.url.pathname === '/settings');
  const favorites = $derived(page.url.pathname === '/favorites');
</script>

<svelte:head><title>{settings?t('Settings','Настройки'):favorites?t('Favorites','Избранное'):page.url.pathname==='/dossier'?t('Dossier','Досье'):t('Overview','Обзор')} · CampaignRepo</title></svelte:head>
<div data-theme="cerberus" class="min-h-screen bg-surface-100 text-surface-950 dark:bg-surface-950 dark:text-surface-50">
  <AppBar class="border-b border-current/15 bg-surface-50 dark:bg-surface-900">
    <AppBar.Toolbar class="mx-auto w-full max-w-6xl grid-cols-1 gap-y-3 py-3 sm:grid-cols-[1fr_auto]">
      <AppBar.Headline class="flex items-center gap-3">
        <svg aria-hidden="true" width="36" height="36" viewBox="0 0 36 36" fill="none" stroke="currentColor" class="text-primary-800 dark:text-primary-300">
          <circle cx="18" cy="18" r="16"/>
          <path d="M18 2 5 23h26L18 2Zm0 32V2M5 13h26L18 34 5 13Z"/>
        </svg>
        <span class="font-serif text-2xl font-semibold">{t('Nightfall','Сумерки')}</span>
        <span class="badge preset-tonal">CampaignRepo</span>
      </AppBar.Headline>
      <AppBar.Trail>
        <nav class="flex flex-wrap gap-1">
          <a data-home href={resolve('/')} aria-current={page.url.pathname==='/'?'page':undefined}
            class="btn {!settings && !favorites?'bg-primary-900 text-white dark:bg-primary-200 dark:text-black':'hover:preset-tonal'}">{t('Overview','Обзор')}</a>
          <a data-favorites href={resolve('/favorites')} aria-current={favorites?'page':undefined}
            class="btn {favorites?'bg-primary-900 text-white dark:bg-primary-200 dark:text-black':'hover:preset-tonal'}">{t('Favorites','Избранное')}</a>
          <a data-settings href={resolve('/settings')} aria-current={settings?'page':undefined}
            class="btn {settings?'bg-primary-900 text-white dark:bg-primary-200 dark:text-black':'hover:preset-tonal'}">{t('Settings','Настройки')}</a>
        </nav>
      </AppBar.Trail>
    </AppBar.Toolbar>
  </AppBar>
  <main class="mx-auto max-w-6xl px-4 py-7 sm:px-7 sm:py-12">
    {@render children()}
  </main>
</div>
