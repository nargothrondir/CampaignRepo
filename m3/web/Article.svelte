<script lang="ts" generics="T extends ArticleData">
  import { tick, type Snippet } from 'svelte';
  import Heading from './Heading.svelte';
  import Context from './Context.svelte';
  import { Link2, X, ChevronRight, LockKeyhole } from '@lucide/svelte';
  import Divider from './Divider.svelte';
  import Tip from './Tip.svelte';
  import { resolve } from '$app/paths';
  import type { Translate, ArticleData, DossierPath } from './src/models';
  import { MediaQuery, SvelteMap } from 'svelte/reactivity';
  import DOMPurify from 'dompurify';
  import {renderMarkdown,parseWikiLinks} from '../../lib/markdown.ts';
  import {rollFromElement} from '../../lib/dice.ts';

  // Never fetch by title. The server supplies only the current audience's pages.
  let {page, edition = false, toolbar, heading, subtitle, intro, editor, zoom = $bindable(false), after, pages = [], t, dossier, gm = false, navigate = undefined}: {
    page: T; heading?: Snippet; after?: Snippet; pages?: T[]; t: Translate; dossier: (slug: string) => DossierPath;
    edition?: boolean; toolbar?: Snippet; subtitle?: string; intro?: Snippet; editor?: Snippet; zoom?: boolean;
    gm?: boolean; navigate?: (page: T) => void;
  } = $props();
  let roll = $state<ReturnType<typeof rollFromElement> | null>(null);
  let result = $derived.by(() => {
    const routes = new SvelteMap<string, T>();
    const index = new SvelteMap<string, T | null>();
    const all = [...pages.filter(p => p.slug !== page.slug), page];
    for (const item of all) {
      const f = item.frontmatter;
      for (const key of [item.slug, f.name, ...(Array.isArray(f.aliases) ? f.aliases : [])]) {
        if (typeof key !== 'string' || !key.trim()) continue;
        const normalized = key.trim().toLowerCase();
        if (index.has(normalized) && index.get(normalized) !== item) index.set(normalized, null);
        else index.set(normalized, item);
      }
      routes.set(resolve(dossier(item.slug)), item);
    }
    const lookup = (key: string) => index.get(key.trim().toLowerCase());
    const resolveLink = (key: string) => {
      const linked = lookup(key);
      return {href:linked ? resolve(dossier(linked.slug)) : '', missing:!linked};
    };
    // Only managers receive relationship metadata. Resolve it against this
    // snapshot, skipping ambiguous aliases and absent targets.
    const labels = new SvelteMap<string,string>();
    if (gm && Array.isArray(page.frontmatter.relationships)) {
      for (const edge of page.frontmatter.relationships) {
        if (typeof edge?.target !== 'string') continue;
        const target = lookup(edge.target);
        const label = edge.label || edge.type;
        if (target && target !== page && typeof label === 'string' && !labels.has(target.slug)) {
          labels.set(target.slug, label);
        }
      }
    }
    let budget = 512 * 1024;
    const include = (key: string) => {
      const item = lookup(key);
      if (!item || item === page || (budget -= item.body.length) < 0) return null;
      return item.body;
    };
    const backlinks = pages.filter(p => p.slug !== page.slug &&
      parseWikiLinks(p.body).some(link => lookup(link.target.split('#')[0]) === page));
    try {
      const rendered = renderMarkdown(page.body, gm ? 'gm' : 'player', resolveLink, undefined, include);
      const fragment = DOMPurify.sanitize(rendered, {
        RETURN_DOM_FRAGMENT:true,
        ALLOWED_TAGS:['a','strong','b','em','i','u','s','del','hr','br','small','sub','sup','p','span','div','article','section','h1','h2','h3','h4','h5','h6','pre','code','blockquote','table','thead','tbody','tfoot','tr','td','th','ol','ul','li','details','summary','dl','dt','dd','img','figure','figcaption'],
        ALLOWED_ATTR:['class','href','src','alt','title','colspan','rowspan'],
        ADD_ATTR:['data-roll','data-mod','data-label'], ALLOW_DATA_ATTR:false, ALLOW_ARIA_ATTR:false
      });
      if (!fragment) return {backlinks,routes,labels};
      const campaign = /^\/campaigns\/(\d+)\//.exec(resolve(dossier(page.slug)))?.[1];
      for (const img of fragment.querySelectorAll('img')) {
        const name = /^\/?wiki\/media\/([\p{L}\p{N}_.-]+\.png)$/u.exec(img.getAttribute('src') || '')?.[1];
        if (!campaign || !name || name.startsWith('.')) img.remove();
        else img.src = '/campaign-media/' + campaign + '/' + encodeURIComponent(name);
      }
      for (const link of fragment.querySelectorAll('a')) {
        const href = link.getAttribute('href') || '';
        if (/^https?:\/\//i.test(href)) {
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        } else if (!href.startsWith('#') && !routes.has(href.split('#')[0])) link.removeAttribute('href');
      }
      for (const el of fragment.querySelectorAll('[data-roll]')) {
        el.setAttribute('tabindex','0');
        el.setAttribute('role','button');
      }
      // Keep Markdown parsing and sanitization in one place. Only a leading
      // renderer-owned block receives the prominent Edition disclosure layout.
      let lead: DocumentFragment | undefined;
      const first = fragment.firstElementChild;
      if (edition && gm && first?.matches('section.gm-block') &&
          first.firstElementChild?.matches('strong') && first.firstElementChild.textContent === 'GM') {
        first.firstElementChild.remove();
        first.remove();
        const preview = first.firstElementChild;
        if (preview?.matches('p') && preview.nextElementSibling) {
          const rest = document.createElement('details');
          const summary = document.createElement('summary');
          summary.textContent = t('Full notes','Полный текст заметок');
          rest.append(summary);
          while (preview.nextSibling) rest.append(preview.nextSibling);
          first.append(rest);
        }
        lead = document.createDocumentFragment();
        while (first.firstChild) lead.append(first.firstChild);
      }
      return {fragment,lead,backlinks,routes,labels};
    } catch {
      return {backlinks,routes,labels};
    }
  });

  function mount(node: HTMLElement, lead = false) {
    const source = lead ? result.lead : result.fragment;
    if (!source) return;
    node.replaceChildren(source.cloneNode(true));
    function activate(e: Event) {
      if (!(e.target instanceof Element)) return;
      const dice = e.target.closest<HTMLElement>('[data-roll]');
      if (dice && (e.type === 'click' || e instanceof KeyboardEvent && ['Enter',' '].includes(e.key))) {
        e.preventDefault();
        roll = rollFromElement(dice);
        return;
      }
      const href = e.target.closest('a')?.getAttribute('href');
      if (!navigate || !href || e.type !== 'click') return;
      const item = result.routes.get(href.split('#')[0]);
      if (item) {
        e.preventDefault();
        navigate(item);
      }
    }
    node.addEventListener('click',activate);
    node.addEventListener('keydown',activate);
    return () => {
      node.removeEventListener('click',activate);
      node.removeEventListener('keydown',activate);
    };
  }
  const related = $derived.by(() => {
    const links = new SvelteMap<string,T>();
    const keys = page.frontmatter.keyLinks;
    if (Array.isArray(keys) && keys.length) {
      const bySlug = new SvelteMap(pages.map(item => [item.slug,item] as const));
      for (const slug of keys) {
        const item = bySlug.get(slug);
        if (item && item.slug !== page.slug) links.set(item.slug,item);
      }
    }
    for (const item of pages) {
      if (result.labels.has(item.slug)) links.set(item.slug,item);
    }
    for (const fragment of [result.lead,result.fragment]) {
      for (const link of fragment?.querySelectorAll('a[href]') ?? []) {
        const item = result.routes.get((link.getAttribute('href') ?? '').split('#')[0]);
        if (item && item.slug !== page.slug) links.set(item.slug,item);
      }
    }
    for (const item of result.backlinks) links.set(item.slug,item);
    return [...links.values()];
  });
  const items = $derived(related.map(({slug,frontmatter:f}) => ({
    slug, name:f.name, summary:result.labels.get(slug) || f.summary || f.category
  })));
  const wide = new MediaQuery('(min-width: 1100px)');
  let selected = $state(-1);
  let sourceButton: HTMLElement | undefined;

  function openPanel(index: number, button: HTMLElement) {
    sourceButton = button;
    selected = index;
    expanded = true;
  }

  const id = $props.id();
  let width = $state(0);
  const side = $derived(width >= 800);
  let expanded = $state(false);
  let panel = $state<HTMLDialogElement>();
  let trigger = $state<HTMLButtonElement>();
  async function closePanel() {
    panel?.close();
    expanded = false;
    await tick();
    (edition ? sourceButton : trigger)?.focus({preventScroll:true});
  }
  $effect(() => {
    if (!panel) return;
    if (side) {
      if (panel.matches(':modal')) panel.close();
      if (!panel.open) panel.show();
    } else if (!panel.matches(':modal')) {
      if (panel.open) panel.close();
      panel.showModal();
    }
  });
</script>

{#snippet content()}
  <div data-article class="prose">
    {#if roll}<output data-roll-result>{roll.label} · {roll.detail}</output>{/if}
    {#if result.lead}
      <section class="gm-block">
        <strong><LockKeyhole size={16}/> {t('GM only','Только мастер')}</strong>
        <div {@attach node => mount(node,true)}></div>
      </section>
    {/if}
    {@render intro?.()}
    {#if result.fragment}<div {@attach mount}></div>
    {:else}<pre>{page.body}</pre>{/if}
  </div>
{@render after?.()}
{#if result.backlinks.length}
  <div class="references" data-backlinks>
    <small>{t('Linked from','Обратные ссылки')}</small>
    {#each result.backlinks as source (source.slug)}
      {#if navigate}<button type="button" onclick={() => navigate(source)}>{source.frontmatter.name}</button>
      {:else}<a href={resolve(dossier(source.slug))}>{source.frontmatter.name}</a>{/if}
    {/each}
  </div>
{/if}
{/snippet}

{#if edition}
  <div class={['desk',{side:wide.current && expanded && related.length>0}]}>
    <div class="document-main">
      <Heading {t} {toolbar} name={page.frontmatter.name} {subtitle} {items}
        active={expanded} open={openPanel} close={closePanel} bind:zoom>
        {@render heading?.()}
      </Heading>
      {#if editor}
        {@render editor()}
      {:else}
        <div class="reader" role="region" aria-label={t('Dossier text','Текст досье')}>
          <article>{@render content()}</article>
        </div>
      {/if}
    </div>
    {#if expanded && related.length}
      <Context {t} {items} bind:selected side={wide.current} close={closePanel}>
        {#snippet children(index:number)}
          {#if related[index]}
            <small>{items[index].summary}</small>
            <h2>{items[index].name}</h2>
            {#if navigate}
              <button type="button" class="btn btn-sm" data-visit onclick={() => {
                void closePanel();
                navigate?.(related[index]);
              }}>{t('Open','Открыть')} <ChevronRight size={16}/></button>
            {:else if !editor}
              <a class="btn btn-sm" data-visit href={resolve(dossier(items[index].slug))}>{t('Open','Открыть')} <ChevronRight size={16}/></a>
            {/if}
          {/if}
        {/snippet}
      </Context>
    {/if}
  </div>
{:else}
<div class="edition-split" bind:clientWidth={width}>
<div class="column">
{@render heading?.()}
{#if related.length}
  <button data-connections class="links" type="button" bind:this={trigger} aria-expanded={expanded}
    onclick={() => expanded ? closePanel() : expanded = true}>
    <Link2 size={18}/> {t('Connections','Связи')} · {related.length}
  </button>
{/if}

{@render content()}

</div>
{#if expanded && related.length}
  {#if side}<Divider {t} right controls={id} collapse={closePanel}/>{/if}
  <dialog data-connections-panel {id} bind:this={panel} aria-label={t('Connections','Связи')} oncancel={e=>{e.preventDefault();closePanel()}}>
    <div class="tools">
      <strong>{t('Connections','Связи')} · {related.length}</strong>
      <Tip type="button" label={t('Close','Закрыть')} onclick={closePanel}><X size={18}/></Tip>
    </div>
    {#each related as item (item.slug)}
      <details>
        <summary>{item.frontmatter.name}</summary>
        {#if item.frontmatter.summary}<p>{item.frontmatter.summary}</p>{/if}
        {#if navigate}
          <button type="button" onclick={()=>{closePanel();navigate?.(item)}}>{t('Open','Открыть')} <ChevronRight size={16}/></button>
        {:else}
          <a href={resolve(dossier(item.slug))}>{t('Open','Открыть')} · {item.frontmatter.name}</a>
        {/if}
      </details>
    {/each}
  </dialog>
{/if}
</div>
{/if}
<style>
  .column {width:min(100%,var(--measure));min-width:0;margin-inline:auto;padding-inline:clamp(.25rem,1vw,1rem)}
  .links, details button {display:inline-flex;align-items:center;gap:.5rem;background:transparent;color:var(--accent);border:none;padding:.4rem}
  dialog {background:var(--card);color:var(--ink);width:100%;min-width:0;position:sticky;top:4rem;align-self:start;margin:0;max-height:calc(100dvh - 5rem);overflow:auto}
  dialog:modal {position:fixed;inset:auto 0 0;margin:auto;max-height:72dvh;height:fit-content;border-radius:.8rem .8rem 0 0}
  dialog::backdrop {background:#0006}
  summary {cursor:pointer;min-height:44px;padding:.6rem 0;border-top:1px solid var(--line)}
  details p {font-size:.9rem;color:var(--muted)}
  .references {display:flex;flex-wrap:wrap;gap:.75rem;align-items:center;margin-top:2rem;border-top:1px solid var(--line);padding-top:1rem}
  .prose {min-width:0;overflow-wrap:anywhere;line-height:1.65}
  .prose :global(h1) {font-size:2rem}
  .prose :global(img) {max-width:100%;height:auto}
  .prose :global(table) {display:block;overflow:auto;border-collapse:collapse}
  .prose :global(:is(td,th)) {padding:.5rem;border-bottom:1px solid var(--line)}
  .prose :global(pre) {max-width:100%;white-space:pre-wrap}
  .column .prose :global(:is(.gm-block,.secret-block,blockquote)), .reader .prose :global(blockquote) {margin:1rem 0;padding:.75rem 1rem;border-left:3px solid var(--accent);background:var(--wash)}
  .prose :global(:is([data-roll],summary)) {cursor:pointer}
  .prose :global([data-roll]) {padding:.45rem;border:1px solid var(--line);border-radius:5px;background:var(--wash)}
  .prose :global([data-roll] span) {margin-inline-end:.5rem}
  output {display:block;position:sticky;top:1rem;z-index:1;padding:.8rem;background:var(--accent);color:var(--paper);border-radius:6px}
</style>
