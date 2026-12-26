import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { fileURLToPath } from 'node:url';

// Reuse the pinned game-sheet and Markdown renderer with the browser DOM.
export default defineConfig({
  plugins: [svelte()],
  resolve: {alias: {
    '@/lib':fileURLToPath(new URL('../../lib', import.meta.url)),
    'isomorphic-dompurify':'dompurify'
  }}
});
