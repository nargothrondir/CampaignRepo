import parser from '@typescript-eslint/parser';
import ts from '@typescript-eslint/eslint-plugin';
import js from '@eslint/js';
import svelte from 'eslint-plugin-svelte';
import globals from 'globals';

const recommended = ts.configs['flat/recommended'];

export default [
  { ignores: ['.svelte-kit/**', 'dist/**'] },
  js.configs.recommended,
  { files: ['src/routes/+layout.svelte'], languageOptions: { globals: { __EDITION_FONTS__: 'readonly' } } },
  ...[recommended].flat(),
  ...svelte.configs.recommended,
  { files: ['**/*.svelte'], languageOptions: { parserOptions: { parser: { ts: parser } } } },
  { files: ['**/*.svelte', 'src/**/*.js'], languageOptions: { globals: globals.browser } },
  { files: ['*.js', '*.mjs', 'tests/**/*.js'], languageOptions: { globals: globals.node } },
];
