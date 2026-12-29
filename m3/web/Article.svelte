<script lang="ts" generics="T extends ArticleData">
  import type { Snippet } from 'svelte';
  import { Link2, X, ChevronRight } from '@lucide/svelte';
  import Divider from './Divider.svelte';
  import Tip from './Tip.svelte';
  import { resolve } from '$app/paths';
  import type { Translate, ArticleData, DossierPath } from './src/models';
  import { SvelteMap } from 'svelte/reactivity';
  import DOMPurify from 'dompurify';
  import {renderMarkdown,parseWikiLinks} from '../../lib/markdown.ts';
  import {rollFromElement} from '../../lib/dice.ts';

  // Never fetch by title. The server supplies only the current audience's pages.
  let {page, heading, after, pages = [], t, dossier, gm = false, navigate = undefined}: {
    page: T; heading?: Snippet; after?: Snippet; pages?: T[]; t: Translate; dossier: (slug: string) => DossierPath;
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
      if (!fragment) return {backlinks,routes};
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
      return {fragment,backlinks,routes};
    } catch {
      return {backlinks,routes};
    }
  });

  function mount(node: HTMLElement) {
    if (!result.fragment) return;
    node.replaceChildren(result.fragment.cloneNode(true));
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
    const links = new SvelteMap(result.backlinks.map(item => [item.slug,item] as const));
    for (const link of result.fragment?.querySelectorAll('a[href]') ?? []) {
      const item = result.routes.get((link.getAttribute('href') ?? '').split('#')[0]);
      if (item && item.slug !== page.slug) links.set(item.slug,item);
    }
    return [...links.values()];
  });
  const id = $props.id();
  let width = $state(0);
  const side = $derived(width >= 800);
  let expanded = $state(false);
  let panel = $state<HTMLDialogElement>();
  let trigger = $state<HTMLButtonElement>();
  function closePanel() {
    panel?.close();
    expanded = false;
    trigger?.focus({preventScroll:true});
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

<div class="edition-split" bind:clientWidth={width}>
<div class="column">
{@render heading?.()}
{#if related.length}
  <button data-connections class="links" type="button" bind:this={trigger} aria-expanded={expanded}
    onclick={() => expanded ? closePanel() : expanded = true}>
    <Link2 size={18}/> {t('Connections','Связи')} · {related.length}
  </button>
{/if}

<section data-article class="prose">
  {#if roll}<output data-roll-result>{roll.label} · {roll.detail}</output>{/if}
  {#if result.fragment}<div {@attach mount}></div>
  {:else}<pre>{page.body}</pre>{/if}
</section>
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
  .prose :global(:is(.gm-block,.secret-block,blockquote)) {margin:1rem 0;padding:.75rem 1rem;border-left:3px solid var(--accent);background:var(--wash)}
  .prose :global(:is([data-roll],summary)) {cursor:pointer}
  .prose :global([data-roll]) {padding:.45rem;border:1px solid var(--line);border-radius:5px;background:var(--wash)}
  .prose :global([data-roll] span) {margin-inline-end:.5rem}
  output {display:block;position:sticky;top:1rem;z-index:1;padding:.8rem;background:var(--accent);color:var(--paper);border-radius:6px}
</style>
