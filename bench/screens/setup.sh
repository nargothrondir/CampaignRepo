set -eu
test "$GITHUB_ACTIONS" = true
cd m3/web
mkdir -p src/lib
sed -i 's|sveltekit({|sveltekit({ alias: { "$lib":"src/lib" },|' vite.config.js
mv ./*.svelte "$RUNNER_TEMP/"
mv src/routes "$RUNNER_TEMP/original"
cp -R "../../bench/screens/$UI" src/routes
cp "$RUNNER_TEMP/original/+layout.js" src/routes/
cp ../../bench/screens/demo.svelte.ts src/lib/
sed -n '/^#svelte-announcer {/,/^}/p' style.css > src/lib/announce.css
sed -i '0,/<script[^>]*>/s||&\n  import "$lib/announce.css";\n  import {ui as trialPrefs} from "$lib/demo.svelte.js";\n  $effect(() => {document.documentElement.lang = trialPrefs.ru ? "ru":"en";document.documentElement.classList.toggle("dark", trialPrefs.dark)});|' src/routes/+layout.svelte
sed -i "s|demo.svelte'|demo.svelte.js'|g" $(find src/routes -name '*.svelte')
node -e "let c=require('./jsconfig.json');c.compilerOptions.paths['\$lib/*']=['./src/lib/*'];require('fs').writeFileSync('jsconfig.json',JSON.stringify(c))"
export npm_config_ignore_scripts=true
if [ "$UI" != native ]; then
  sed -i '1i import tailwind from "@tailwindcss/vite";' vite.config.js
  sed -i 's/plugins: \[/plugins: [tailwind(),/' vite.config.js
  npm install -DE --no-audit tailwindcss@4.3.5 @tailwindcss/vite@4.3.5
fi
if [ "$UI" = skeleton ]; then
  sed -i 's/<html lang="en">/<html lang="en" data-theme="cerberus">/' src/app.html
  npm install -DE --no-audit @skeletonlabs/skeleton@5.0.7 @skeletonlabs/skeleton-svelte@5.0.7
elif [ "$UI" = shadcn ]; then
  touch src/lib/theme.css
  cp jsconfig.json tsconfig.json
  timeout -k 5s 110s node ../../bench/screens/init.mjs --yes shadcn-svelte@1.8.2 init --preset a2r6bw --skip-preflight --base-color zinc --css src/lib/theme.css --lib-alias '$lib' --utils-alias '$lib/utils' --components-alias '$lib/components' --ui-alias '$lib/components/ui' --hooks-alias '$lib/hooks' --no-deps-install
  test -s components.json
  grep -q -- "--background" src/lib/theme.css
  grep -q 'import .*tailwindcss' src/lib/theme.css || sed -i '1i @import "tailwindcss" source("../");' src/lib/theme.css
  npx --yes shadcn-svelte@1.8.2 add -y card button badge input label separator --no-deps-install
  npm install --no-audit
fi
wc -l src/lib/*.*
git diff --stat -- package.json
