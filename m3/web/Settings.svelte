<script lang="ts">
  import type { Translate } from './src/models';
  import {onMount} from 'svelte';
  import {themeFontNames} from '../../lib/theme.ts';
  import {themePresetNames} from '../../lib/game-pack-branding.ts';

  let {t,api,signal,denied,done,editing=$bindable()}: {
    t: Translate; api: string; signal: AbortSignal; denied: () => void; done: () => void; editing?: boolean;
  } = $props();
  const sections: Record<string,string> =$derived({
    categories:t('Categories','Категории'),
    'category-properties':t('Properties','Свойства'),
    'muted-tags':t('Muted tags','Скрытые теги'),
    theme:t('Appearance','Оформление'),
    dashboard:t('Overview','Обзор')
  });
  const widgets: Record<string,string> =$derived({
    calendar:t('Current date','Текущая дата'), counts:t('Page counts','Количество страниц'),
    timeline:t('Timeline','Хронология'),quicklinks:t('Quick links','Быстрые ссылки'),
    sessions:t('Next session','Следующая сессия'),quests:t('Active quests','Активные задания'),
    review:t('Review queue','Проверка'),health:t('Campaign health','Состояние кампании'),
    activity:t('Recent activity','Последние действия')
  });
  function move(i:number,delta:number) {
    if (!data) return;
    const list=data.dashboard.widgets;
    [list[i],list[i+delta]]=[list[i+delta],list[i]];
    dirty();
  }
  const types=['text','textarea','number','select','choice','checkbox','date','counter','link','formula'];
  let section=$state('categories');
  let data = $state<{sha: string, categories: {id: string, label: string}[], dashboard: {widgets: string[]}, categoryProperties: Record<string, {name: string, type: string, options?: string[]}[]>, mutedTags: string[], theme: Record<string,string>} | null>(null);
  let categories=$state<string[]>([]);
  let category=$state('');
  let busy=$state(false);
  let status=$state('');
  let persisted=$state.raw<{id:string;label:string}[]>([]);
  const discard=()=>!editing || confirm(t('Discard unsaved changes?', 'Отменить несохранённые изменения?'));

  async function request(key:string,body?:object | false | null) {
    const res=await fetch(api+'/'+key,{
      method:body?'PUT':'GET',redirect:'error',signal,cache:'no-store',
      ...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})
    });
    if ([401,403,404].includes(res.status)) denied();
    if (res.status===409) throw Error('conflict');
    if (!res.ok) throw Error('failed');
    const value=await res.json();
    if (!Object.hasOwn(value,'sha')) throw Error('failed');
    return value;
  }

  async function change(key:string,save=false) {
    if ((save && !data) || busy || signal.aborted || (!save && !discard())) return;
    busy=true;
    status='';
    try {
      const payload=save && data && (key==='muted-tags'?{sha:data.sha,tags:data.mutedTags}:{...data});

      const value=await request(key,payload);
      if (key==='category-properties' && !save) {
        const catalog=await request('categories');
        if (catalog.sha!==value.sha) throw Error('conflict');
        categories=[...new Set([...catalog.categories.map((row:{id:string})=>row.id),...Object.keys(value.categoryProperties)])];
        category=categories[0] ?? '';
      }
      if (signal.aborted) return;
      section=key;
      data=value;
      // Keep the same reactive row identities used by the readonly check.
      if (key==='categories' && data) persisted=data.categories.slice();
      status=save?'saved':'';
      editing=false;
    } catch (e) {
      if (!signal.aborted) status=e instanceof Error && e.message==='conflict'?'conflict':'failed';
    } finally { busy=false; }
  }
  function dirty() {
    editing=true;
    status='';
  }
  function remove(list:unknown[],index:number) {
    if (!confirm(t('Remove this setting?', 'Удалить эту настройку?'))) return;
    list.splice(index,1);
    dirty();
  }
  function addProperty() {
    if (!data) return;
    const props=data.categoryProperties;
    if (!Object.hasOwn(props,category)) props[category]=[];
    props[category].push({name:'',type:'text'});
    dirty();
  }
  onMount(()=>{change('categories');});
</script>

<div class="tools">
  {#each Object.entries(sections) as [key,label] (key)}
    <button data-section={key} disabled={busy} aria-pressed={section===key} onclick={()=>change(key)}>{label}</button>
  {/each}
  <button disabled={busy} onclick={()=>{if(discard()){editing=false;done();}}}>{t('Back to pages','К страницам')}</button>
</div>
{#if status==='conflict'}
  <p role="alert">{t('Settings changed. Copy your draft before reopening this section.', 'Настройки изменились. Скопируйте правки перед повторным открытием раздела.')}</p>
{:else if status==='failed'}
  <p role="alert">{t('Check the fields and reload to verify the current revision.', 'Проверьте поля и обновите страницу для проверки текущей версии.')}</p>
{:else if status==='saved'}
  <p role="status">{t('Saved','Сохранено')}</p>
{/if}
{#if data}
  <form class="setup" method="post" onsubmit={e=>{e.preventDefault();change(section,true);}}>
    <fieldset disabled={busy}>
      <legend>{sections[section]}</legend>
      {#if section==='categories'}
        {#each data.categories as row,i (row)}
          <div class="row">
            <label>ID<input required maxlength="40" readonly={persisted.includes(row)} bind:value={row.id} oninput={dirty}></label>
            <label>{t('Label','Название')}<input required maxlength="60" bind:value={row.label} oninput={dirty}></label>
            <button type="button" onclick={()=>data && remove(data.categories,i)}>{t('Remove','Удалить')}</button>
          </div>
        {/each}
        <button type="button" onclick={()=>{if (!data) return; data.categories.push({id:'',label:''});dirty();}}>＋ {t('Category','Категория')}</button>
      {:else if section==='category-properties'}
        <label>{t('Category','Категория')}
          <select bind:value={category}>{#each categories as id (id)}<option>{id}</option>{/each}</select>
        </label>
        {#if category}
          {#each (Object.hasOwn(data.categoryProperties,category)?data.categoryProperties[category]:[]) as prop,i (prop)}
            <div class="row">
              <label>{t('Property','Свойство')}<input required maxlength="60" bind:value={prop.name} oninput={dirty}></label>
              <label>{t('Type','Тип')}<select bind:value={prop.type} onchange={dirty}>{#each types as kind (kind)}<option>{kind}</option>{/each}</select></label>
              {#if ['select','choice'].includes(prop.type)}
                <label>{t('Options, comma separated','Варианты через запятую')}<input value={(prop.options??[]).join(', ')} onchange={e=>{prop.options=e.currentTarget.value.split(',').map(v=>v.trim()).filter(Boolean);dirty();}}></label>
              {/if}
              <button type="button" onclick={()=>data && remove(data.categoryProperties[category],i)}>{t('Remove','Удалить')}</button>
            </div>
          {/each}
          <button type="button" onclick={addProperty}>＋ {t('Property','Свойство')}</button>
        {/if}
      {:else if section==='muted-tags'}
        {#each data.mutedTags.keys() as i (i)}
          <div class="row">
            <label>{t('Tag','Тег')}<input required bind:value={data.mutedTags[i]} oninput={dirty}></label>
            <button type="button" onclick={()=>data && remove(data.mutedTags,i)}>{t('Remove','Удалить')}</button>
          </div>
        {/each}
        <button type="button" onclick={()=>{if (!data) return; data.mutedTags.push('');dirty();}}>＋ {t('Tag','Тег')}</button>
      {:else if section==='dashboard'}
        {#each data.dashboard.widgets as widget,i (i)}
          <div class="row">
            <strong>{widgets[widget]}</strong>
            <button type="button" aria-label={t('Move up','Вверх')+' '+widgets[widget]} disabled={i===0} onclick={()=>move(i,-1)}>↑</button>
            <button type="button" aria-label={t('Move down','Вниз')+' '+widgets[widget]} disabled={i===data.dashboard.widgets.length-1} onclick={()=>move(i,1)}>↓</button>
            <button type="button" disabled={data.dashboard.widgets.length===1} onclick={()=>data && remove(data.dashboard.widgets,i)}>{t('Hide','Скрыть')}</button>
          </div>
        {/each}
        {#each Object.keys(widgets).filter(w=>!data?.dashboard.widgets.includes(w)) as w (w)}
          <button type="button" onclick={()=>{if (!data) return; data.dashboard.widgets.push(w);dirty();}}>＋ {widgets[w]}</button>
        {/each}
      {:else}
        <div class="row">
          <label>{t('Preset','Стиль')}
            <select bind:value={data.theme.preset} onchange={dirty}>
              {#each themePresetNames as key (key)}<option value={key}>{key||t('Default','По умолчанию')}</option>{/each}
            </select>
          </label>
          <label>{t('Heading font','Шрифт заголовков')}
            <select bind:value={data.theme.displayFont} onchange={dirty}>
              <option value="">{t('Default','По умолчанию')}</option>
              {#each themeFontNames as font (font)}<option>{font}</option>{/each}
            </select>
          </label>
        </div>
        {#each [['accent',t('Accent','Акцент')],['accent2',t('Second accent','Второй акцент')],['logo',t('Logo','Логотип')],['banner',t('Banner','Баннер')]] as [key,label] (key)}
          <label>{label}<input bind:value={data.theme[key]} placeholder={key.startsWith('accent')?'#8e2d39':'wiki/media/file.png'} oninput={dirty}></label>
        {/each}
      {/if}
    </fieldset>
    <button data-settings-save disabled={busy||!editing}>{t('Save settings','Сохранить настройки')}</button>
  </form>
{/if}
<style>
  fieldset {display:grid;gap:.9rem;min-width:0;width:100%;border:0;padding:0}
  legend {font:1.6rem Georgia,serif;margin-bottom:1rem}
  .row {display:flex;gap:.7rem;flex-wrap:wrap;align-items:end}
  label {display:grid;min-width:0;gap:.2rem}
  select,input {min-width:0;width:100%}
  button[aria-pressed=true] {border-color:var(--accent);color:var(--accent)}
</style>
