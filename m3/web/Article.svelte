<script>
  import DOMPurify from 'dompurify';
  import {renderMarkdown,parseWikiLinks} from '../../lib/markdown.ts';
  import {rollFromElement} from '../../lib/dice.ts';

  // Never fetch by title. The server supplies only the current audience's pages.
  let {page, pages = [], t, dossier, gm = false, navigate} = $props();
  let roll = $state(null);
  let result = $derived.by(() => {
    const routes = new Map();
    const index = new Map();
    const all = [...pages.filter(p => p.slug !== page.slug), page];
    for (const item of all) {
      const f = item.frontmatter;
      for (const key of [item.slug, f.name, ...(Array.isArray(f.aliases) ? f.aliases : [])]) {
        if (typeof key !== 'string' || !key.trim()) continue;
        const normalized = key.trim().toLowerCase();
        if (index.has(normalized) && index.get(normalized) !== item) index.set(normalized, null);
        else index.set(normalized, item);
      }
      routes.set(dossier(item.slug), item);
    }
    const lookup = key => index.get(key.trim().toLowerCase());
    const resolve = key => {
      const linked = lookup(key);
      return {href:linked ? dossier(linked.slug) : '', missing:!linked};
    };
    let budget = 512 * 1024;
    const include = key => {
      const item = lookup(key);
      if (!item || item === page || (budget -= item.body.length) < 0) return null;
      return item.body;
    };
    const backlinks = pages.filter(p => p.slug !== page.slug &&
      parseWikiLinks(p.body).some(link => lookup(link.target.split('#')[0]) === page));
    try {
      const rendered = renderMarkdown(page.body, gm ? 'gm' : 'player', resolve, undefined, include);
      const fragment = DOMPurify.sanitize(rendered, {
        RETURN_DOM_FRAGMENT:true,
        ALLOWED_TAGS:['a','strong','b','em','i','u','s','del','hr','br','small','sub','sup','p','span','div','article','section','h1','h2','h3','h4','h5','h6','pre','code','blockquote','table','thead','tbody','tfoot','tr','td','th','ol','ul','li','details','summary','dl','dt','dd','img','figure','figcaption'],
        ALLOWED_ATTR:['class','href','src','alt','title','colspan','rowspan'],
        ADD_ATTR:['data-roll','data-mod','data-label'], ALLOW_DATA_ATTR:false, ALLOW_ARIA_ATTR:false
      });
      const campaign = /^\/campaigns\/(\d+)\//.exec(dossier(page.slug))?.[1];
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
        el.tabIndex = 0;
        el.setAttribute('role','button');
      }
      return {fragment,backlinks,routes};
    } catch {
      return {backlinks,routes};
    }
  });

  function mount(node) {
    node.replaceChildren(result.fragment.cloneNode(true));
    function activate(e) {
      const dice = e.target.closest('[data-roll]');
      if (dice && (e.type === 'click' || ['Enter',' '].includes(e.key))) {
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
</script>

<section data-article class="prose">
  {#if roll}<output data-roll-result>{roll.label} · {roll.detail}</output>{/if}
  {#if result.fragment}<div {@attach mount}></div>
  {:else}<pre>{page.body}</pre>{/if}
</section>
{#if result.backlinks.length}
  <div class="references" data-backlinks>
    <small>{t('Linked from','Обратные ссылки')}</small>
    {#each result.backlinks as source}
      {#if navigate}<button type="button" onclick={() => navigate(source)}>{source.frontmatter.name}</button>
      {:else}<a href={dossier(source.slug)}>{source.frontmatter.name}</a>{/if}
    {/each}
  </div>
{/if}

<style>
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
