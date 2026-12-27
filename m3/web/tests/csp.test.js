import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../static-csp.mjs', import.meta.url));
const boot = "document.currentScript.dataset.path = '/_app/immutable/'";
const html = '<script>' + boot + '</script>';

/** @param {import("node:test").TestContext} t @param {string} page */
function fixture(t, page, attributes = '') {
  const cwd = mkdtempSync(join(tmpdir(), 'kit-csp-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const chunks = join(cwd, 'dist/_app/immutable/chunks');
  mkdirSync(chunks, { recursive: true });
  writeFileSync(join(cwd, 'dist/index.html'), page);
  writeFileSync(join(chunks, 'kit.js'), '<div id="svelte-announcer"' + attributes + '>');
  const run = spawnSync(process.execPath, [script], { cwd, encoding: 'utf8' });
  assert.ifError(run.error);
  return { cwd, ...run };
}

test('bootstrap is external and unchanged', t => {
  const { cwd, status, stderr } = fixture(t, html);
  assert.equal(status, 0, stderr);
  assert.equal(readFileSync(join(cwd, 'dist/_app/boot.js'), 'utf8'), boot);
  assert.equal(readFileSync(join(cwd, 'dist/index.html'), 'utf8'), '<script src="/_app/boot.js"></script>');
});

test('build refuses unexpected inline code and announcer styles', t => {
  for (const run of [fixture(t, html + html), fixture(t, html + '<style></style>'),
    fixture(t, html, ' style="display:none"')]) {
    assert.equal(run.status, 1);
    assert.match(run.stderr, /AssertionError/);
  }
});
