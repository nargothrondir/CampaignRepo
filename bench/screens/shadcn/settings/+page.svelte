<script lang="ts">
  import { ui, t, persist } from '$lib/demo.svelte';
  import * as Card from '$lib/components/ui/card/index.js';
  import { Button } from '$lib/components/ui/button/index.js';
  import { Separator } from '$lib/components/ui/separator/index.js';
  let saved = $state(false);
</script>

<svelte:head><title>{t('Settings','Настройки')}</title></svelte:head>
<div class="mx-auto max-w-2xl">
  <h1 class="mb-7 font-serif text-4xl">{t('Settings','Настройки')}</h1>
  <Card.Root>
    <Card.Header>
      <Card.Title class="text-lg">{t('Display preferences','Внешний вид')}</Card.Title>
      <Card.Description>{t('Saved on this device','Сохраняются на этом устройстве')}</Card.Description>
    </Card.Header>
    <Separator/>
    <Card.Content class="grid gap-5">
      <div class="flex items-center justify-between gap-3">
        {t('Language','Язык')}
        <Button data-language variant="outline" aria-pressed={ui.ru} onclick={() => {ui.ru = !ui.ru; saved = false}}>
          {ui.ru ? 'Русский → EN' : 'English → RU'}
        </Button>
      </div>
      <div class="flex items-center justify-between gap-3">
        {t('Theme','Тема')}
        <Button data-theme-toggle variant={ui.dark ? 'default' : 'outline'} aria-pressed={ui.dark} onclick={() => {ui.dark = !ui.dark; saved = false}}>
          {t('Dark mode','Тёмная тема')}
        </Button>
      </div>
      <div class="flex items-center justify-between gap-3">
        {t('Cards','Карточки')}
        <Button data-density variant={ui.compact ? 'default' : 'outline'} aria-pressed={ui.compact} onclick={() => {ui.compact = !ui.compact; saved = false}}>
          {t('Compact','Компактные')}
        </Button>
      </div>
    </Card.Content>
    <Separator/>
    <Card.Footer class="flex-wrap justify-end gap-4">
      <span role="status">{saved ? t('Saved','Сохранено') : ''}</span>
      <Button data-save onclick={() => {persist(); saved = true}}>{t('Save','Сохранить')}</Button>
    </Card.Footer>
  </Card.Root>
</div>
