<script lang="ts">
  import { ui, t, persist } from '$lib/demo.svelte';
  let saved = $state(false);
  function flip(key:'ru'|'dark'|'compact') {
    ui[key] = !ui[key];
    saved = false;
  }
</script>

<svelte:head><title>{t('Settings','Настройки')}</title></svelte:head>
<section class="sheet paper">
  <div class="kicker">{t('Personal preferences','Личные предпочтения')}</div>
  <h1>{t('Settings','Настройки')}</h1>
  <p>{t('These preferences apply to this browser.','Настройки действуют в этом браузере.')}</p>
  <div class="line row">
    {t('Interface language','Язык интерфейса')}
    <button data-language aria-pressed={ui.ru} onclick={()=>flip('ru')}>{t('Русский','English')}</button>
  </div>
  <div class="line row">
    {t('Appearance','Оформление')}
    <button data-theme-toggle aria-pressed={ui.dark} onclick={()=>flip('dark')}>{t('Dark mode','Тёмная тема')}</button>
  </div>
  <div class="line row">
    {t('Directory cards','Карточки')}
    <button data-density aria-pressed={ui.compact} onclick={()=>flip('compact')}>{t('Compact','Компактные')}</button>
  </div>
  <div class="line row">
    <button class="save" data-save onclick={()=>{persist();saved=true}}>{t('Save preferences','Сохранить настройки')}</button>
    <span role="status">{saved?t('Saved','Сохранено'):''}</span>
  </div>
</section>

<style>
  .row:not(:last-child) button::before { content:'○ '; }
  .row button[aria-pressed="true"]::before { content:'● '; }
</style>
