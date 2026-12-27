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

export default defineConfig({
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
