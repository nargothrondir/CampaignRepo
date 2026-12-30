<script lang="ts">
  import '$lib/theme.css';
  import { page } from '$app/state';
  import { t } from '$lib/demo.svelte';
  import { Button } from '$lib/components/ui/button/index.js';
  let { children } = $props();
</script>

<div class="min-h-screen bg-stone-100 text-foreground dark:bg-zinc-950">
  <header class="border-b bg-background">
    <div class="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div class="flex items-center gap-3 font-serif text-2xl font-semibold">
        <svg aria-hidden="true" class="size-9 text-rose-800 dark:text-rose-400" viewBox="0 0 36 36" fill="currentColor">
          <path d="M18 1 34 18 18 35 2 18Z"/>
          <path fill="white" d="M21 8a10 10 0 1 0 7 14A10 10 0 0 1 21 8"/>
        </svg>
        {t('Nightfall','Сумерки')}
      </div>
      <nav class="flex flex-wrap gap-1">
        <Button href="/" aria-current={page.url.pathname==='/'?'page':undefined} data-home variant={page.url.pathname === '/' ? 'secondary' : 'ghost'}>{t('Directory','Картотека')}</Button>
        <Button href="/favorites" aria-current={page.url.pathname==='/favorites'?'page':undefined} data-favorites variant={page.url.pathname === "/favorites" ? "secondary" : "ghost"}>{t("Favorites","Избранное")}</Button>
        <Button href="/settings" aria-current={page.url.pathname==='/settings'?'page':undefined} data-settings variant={page.url.pathname === '/settings' ? 'secondary' : 'ghost'}>{t('Settings','Настройки')}</Button>
      </nav>
    </div>
  </header>
  <main class="mx-auto max-w-6xl px-5 py-7 sm:py-12">
    {@render children()}
  </main>
</div>
