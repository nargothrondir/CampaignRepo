<script lang="ts">
  import { Switch } from '@skeletonlabs/skeleton-svelte';
  import { t, ui, persist } from '$lib/demo.svelte';
  let saved = $state(false);
  const options = $derived([
    { key:'ru', data:'data-language', label:t('Language','Язык'), value:t('English','Русский') },
    { key:'dark', data:'data-theme-toggle', label:t('Theme','Тема'), value:ui.dark?t('Dark','Тёмная'):t('Light','Светлая') },
    { key:'compact', data:'data-density', label:t('Directory density','Плотность картотеки'), value:ui.compact?t('Compact','Компактная'):t('Comfortable','Обычная') }
  ] as const);
</script>

<section class="mx-auto max-w-2xl">
  <h1 class="mb-6 font-serif text-4xl">{t('Settings','Настройки')}</h1>
  <div class="card divide-y divide-current/10 bg-white shadow-sm dark:bg-surface-900">
    {#each options as option (option.key)}
      <div class="flex items-center justify-between gap-2 p-5 sm:p-7">
        <Switch checked={ui[option.key]} onCheckedChange={d=>{saved=false;ui[option.key]=d.checked}}>
          <Switch.Control><Switch.Thumb/></Switch.Control>
          <Switch.Label {...{[option.data]:''}}>{option.label}</Switch.Label>
          <Switch.HiddenInput/>
        </Switch>
        <span class="badge preset-tonal">{option.value}</span>
      </div>
    {/each}
    <div class="flex flex-wrap items-center gap-4 p-5 sm:p-7">
      <button type="button" data-save class="btn bg-primary-900 text-white dark:bg-primary-200 dark:text-black" onclick={()=>{persist();saved=true}}>
        {t('Save preferences','Сохранить')}
      </button>
      <span role="status">{saved?t('Settings saved','Настройки сохранены'):''}</span>
    </div>
  </div>
</section>
