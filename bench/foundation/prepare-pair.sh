#!/usr/bin/env bash
# The approved source is a read-only reference. Keep it out of product builds.
set -euo pipefail
cd .edition-source
test "$(git rev-parse HEAD)" = 1a7c822cb9fb263e0bbad2e2ffa1a5c332826cac
mkdir -p lab/src/routes/world results
cp m3/web/{package*.json,jsconfig.json,vite.config.js,static-csp.mjs,eslint.config.js} lab/
cp -r m3/web/tests lab/
cp m3/web/src/{app.html,params.js} lab/src/
sed -i 's/lang="en"/lang="ru"/' lab/src/app.html
cp m3/web/src/routes/+layout.js lab/src/routes/
cp bench/patterns/+page.svelte bench/patterns/workspace/{Lab.svelte,Player.svelte,Type.svelte,Tip.svelte,Divider.svelte,Heading.svelte,Context.svelte,people.ts,lab.css} lab/src/routes/
cp bench/patterns/workspace/people.ts people.mts
# Mount the original player component with only the synthetic public projection.
# This avoids comparing GM preview controls with an actual player's workspace.
node --input-type=module <<'JS'
import {initial,project} from './people.mts';
import {writeFileSync} from 'node:fs';
writeFileSync('lab/src/routes/world/+page.svelte',
  '<script lang="ts">import Player from "../Player.svelte";</script>\n<Player pages={'+JSON.stringify(project(initial))+'}/>\n');
JS
npm --prefix bench/patterns/workspace/fonts ci --ignore-scripts --no-audit
node bench/patterns/workspace/fonts/stage.mjs
patch -d lab -p1 < bench/patterns/workspace/lab-deps.patch
npm --prefix lab ci --ignore-scripts --no-audit
cd lab
npm run lint
npm run typecheck
npm test
npm run build
