import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

// Only transform adapter-static's generated fallback, never campaign content.
// A classic external script preserves Kit's document.currentScript semantics.
const path = 'dist/index.html';
const html = readFileSync(path, 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
assert.equal(scripts.length, 1, 'Review the static adapter bootstrap after upgrading Kit');
const [inline, boot] = scripts[0];
assert.ok(boot.includes('document.currentScript') && boot.includes('/_app/immutable/'));
const output = html.replace(inline, '<script src="/_app/boot.js"></script>');
assert.doesNotMatch(output, /<script(?! src=)|<style|\sstyle=/i);
writeFileSync('dist/_app/boot.js', boot);
writeFileSync(path, output);

// Fail closed when an upgrade changes the compiler input or Kit's live region.
const chunks = 'dist/_app/immutable/chunks';
const markers = readdirSync(chunks).flatMap(file =>
  readFileSync(chunks + '/' + file, 'utf8').match(/<div id="svelte-announcer"[^>]*>/g) ?? []
);
assert.equal(markers.length, 1);
assert.doesNotMatch(markers[0], /\sstyle=/);

// Ship the redistribution terms with the static bundle, including local fonts.
const notices = ['@fontsource-variable/inter','@fontsource-variable/literata','@lucide/svelte','split-grid'].map(pkg => {
  const directory = new URL('./node_modules/' + pkg + '/', import.meta.url);
  const license = readdirSync(directory).find(filename => /^licen[sc]e(\..*)?$/i.test(filename));
  assert.ok(license, 'Missing license for ' + pkg);
  return pkg + '\n' + readFileSync(new URL(license,directory),'utf8');
});
writeFileSync('dist/EDITION-NOTICES.txt', notices.join('\n\n'));
