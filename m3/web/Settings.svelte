<script>
  import {onMount} from 'svelte';
  import {themeFontNames} from '../../lib/theme.ts';
  import {themePresetNames} from '../../lib/game-pack-branding.ts';

  let {t,api,signal,denied,done,editing=$bindable()}=$props();
  const sections=$derived({
    categories:t('Categories','Категории'),
    'category-properties':t('Properties','Свойства'),
    'muted-tags':t('Muted tags','Скрытые теги'),
    theme:t('Appearance','Оформление')
  });
  const types=['text','textarea','number','select','choice','checkbox','date','counter','link','formula'];
  let section=$state('categories');
  let data=$state(null);
  let categories=$state([]);
  let category=$state('');
  let busy=$state(false);
  let status=$state('');
  let persisted=$state.raw([]);
  const discard=()=>!editing || confirm(t('Discard unsaved changes?', 'Отменить несохранённые изменения?'));

  async function request(key,body) {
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

  async function change(key,save=false) {
    if (busy || signal.aborted || (!save && !discard())) return;
    busy=true;
    status='';
    try {
      const payload=save && (key==='muted-tags'?{sha:data.sha,tags:data.mutedTags}:{...data});
      if(save && key==='theme') {
        payload.theme=Object.fromEntries(Object.entries(payload.theme).filter(([,v])=>v!==''));
      }
      const value=await request(key,payload);
      if (key==='category-properties' && !save) {
        const catalog=await request('categories');
        if (catalog.sha!==value.sha) throw Error('conflict');
        categories=[...new Set([...catalog.categories.map(row=>row.id),...Object.keys(value.categoryProperties)])];
        category=categories[0] ?? '';
      }
      if (signal.aborted) return;
      section=key;
      data=value;
      if (key==='categories') persisted=data.categories.slice();
      status=save?'saved':'';
      editing=false;
    } catch (e) {
      if (!signal.aborted) status=e.message==='conflict'?'conflict':'failed';
    } finally { busy=false; }
  }
  function dirty() {
    editing=true;
    status='';
  }
  function remove(list,index) {
    if (!confirm(t('Remove this setting?', 'Удалить эту настройку?'))) return;
    list.splice(index,1);
    dirty();
  }
  function addProperty() {
    const props=data.categoryProperties;
    if (!Object.hasOwn(props,category)) props[category]=[];
    props[category].push({name:'',type:'text'});
    dirty();
  }
  onMount(()=>{change('categories');});
</script>

<div class="tools">
  {#each Object.entries(sections) as [key,label]}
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
        {#each data.categories as row,i}
          <div class="row">
            <label>ID<input required maxlength="40" readonly={persisted.includes(row)} bind:value={row.id} oninput={dirty}></label>
            <label>{t('Label','Название')}<input required maxlength="60" bind:value={row.label} oninput={dirty}></label>
            <button type="button" onclick={()=>remove(data.categories,i)}>{t('Remove','Удалить')}</button>
          </div>
        {/each}
        <button type="button" onclick={()=>{data.categories.push({id:'',label:''});dirty();}}>＋ {t('Category','Категория')}</button>
      {:else if section==='category-properties'}
        <label>{t('Category','Категория')}
          <select bind:value={category}>{#each categories as id}<option>{id}</option>{/each}</select>
        </label>
        {#if category}
          {#each (Object.hasOwn(data.categoryProperties,category)?data.categoryProperties[category]:[]) as prop,i}
            <div class="row">
              <label>{t('Property','Свойство')}<input required maxlength="60" bind:value={prop.name} oninput={dirty}></label>
              <label>{t('Type','Тип')}<select bind:value={prop.type} onchange={dirty}>{#each types as kind}<option>{kind}</option>{/each}</select></label>
              {#if ['select','choice'].includes(prop.type)}
                <label>{t('Options, comma separated','Варианты через запятую')}<input value={(prop.options??[]).join(', ')} onchange={e=>{prop.options=e.currentTarget.value.split(',').map(v=>v.trim()).filter(Boolean);dirty();}}></label>
              {/if}
              <button type="button" onclick={()=>remove(data.categoryProperties[category],i)}>{t('Remove','Удалить')}</button>
            </div>
          {/each}
          <button type="button" onclick={addProperty}>＋ {t('Property','Свойство')}</button>
        {/if}
      {:else if section==='muted-tags'}
        {#each data.mutedTags as tag,i}
          <div class="row">
            <label>{t('Tag','Тег')}<input required bind:value={data.mutedTags[i]} oninput={dirty}></label>
            <button type="button" onclick={()=>remove(data.mutedTags,i)}>{t('Remove','Удалить')}</button>
          </div>
        {/each}
        <button type="button" onclick={()=>{data.mutedTags.push('');dirty();}}>＋ {t('Tag','Тег')}</button>
      {:else}
        <div class="row">
          <label>{t('Preset','Стиль')}
            <select bind:value={data.theme.preset} onchange={dirty}>
              {#each themePresetNames as key}<option value={key}>{key||t('Default','По умолчанию')}</option>{/each}
            </select>
          </label>
          <label>{t('Heading font','Шрифт заголовков')}
            <select bind:value={data.theme.displayFont} onchange={dirty}>
              <option value="">{t('Default','По умолчанию')}</option>
              {#each themeFontNames as font}<option>{font}</option>{/each}
            </select>
          </label>
        </div>
        {#each [['accent',t('Accent','Акцент')],['accent2',t('Second accent','Второй акцент')],['logo',t('Logo','Логотип')],['banner',t('Banner','Баннер')]] as [key,label]}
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
