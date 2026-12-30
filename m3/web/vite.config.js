import { readFileSync } from 'node:fs';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { sveltekit } from '@sveltejs/kit/vite';
import adapter from '@sveltejs/adapter-static';
import { fileURLToPath } from 'node:url';

// The Rust CSP permits same-origin files only. Move Kit's accessibility
// announcement style to the application stylesheet before compilation.
/** @type {import("vite").Plugin} */
const announcer = {
  name: 'campaignrepo-external-announcer',
  enforce: 'pre',
  transform(source, id) {
    if (!id.endsWith('/@sveltejs/kit/src/runtime/components/root.svelte')) return;
    return {code: source.replace(/(id="svelte-announcer"[^>]*?)\s+style="[^"]+"/, '$1'), map:null};
  }
};

// Rust serves immutable JS and CSS. Bundle the two local subsets in the
// layout chunk so the browser needs neither a font endpoint nor a data: URL.
const fonts = ['Inter','Literata'].flatMap(family => {
  const name = family.toLowerCase();
  return ['latin','cyrillic'].map(part => ({
    family,
    unicodeRange: part === 'latin'
      ? 'U+0000-00FF,U+2000-206F,U+20AC,U+2122,U+2190-2199,U+2212,U+FEFF,U+FFFD'
      : 'U+0400-045F,U+0490-0491,U+04B0-04B1,U+20BD,U+2116',
    data: readFileSync(new URL(`./node_modules/@fontsource-variable/${name}/files/${name}-${part}-wght-normal.woff2`,import.meta.url)).toString('base64')
  }));
});

export default defineConfig({
  define: { __EDITION_FONTS__: JSON.stringify(fonts) },
  plugins: [
    tailwindcss(),
    announcer,
    sveltekit({
      adapter: adapter({ pages:'dist', fallback:'index.html' }),
      paths: { relative:false },
      files: { params:'src/params.js' }
    })
  ],
  resolve: {alias: {
    '$ui':fileURLToPath(new URL('.', import.meta.url)),
    '@/lib':fileURLToPath(new URL('../../lib', import.meta.url)),
    'isomorphic-dompurify':'dompurify'
  }}
});
