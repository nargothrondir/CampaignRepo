import {build} from 'vite';
import {svelte} from '@sveltejs/vite-plugin-svelte';
import tailwind from '@tailwindcss/vite';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
await build({configFile:false,plugins:[tailwind(),svelte()],define:{'process.env.NODE_ENV':'"production"'},
  build:{outDir:'portable',lib:{entry:'entry.js',name:'Lab',formats:['iife'],fileName:()=> 'demo.js',cssFileName:'demo'}}});
const js=fs.readFileSync('embedded.js','utf8')+fs.readFileSync('portable/demo.js','utf8').replace(/<\/script/gi,'<\\/script');
const css=fs.readFileSync('portable/demo.css','utf8');
const hash=x=>"'sha256-"+createHash('sha256').update(x).digest('base64')+"'";
const csp="default-src 'none'; base-uri 'none'; form-action 'none'; style-src "+hash(css)+"; script-src "+hash(js);
fs.writeFileSync('../results/prototypes.html','<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>CampaignRepo · Бумага · Типографика</title><style>'+css+'</style><body><div id="app"></div><script>'+js+'</script><template id="licenses">'+fs.readFileSync('../results/LICENSES.txt','utf8').replaceAll('&','&amp;').replaceAll('<','&lt;')+'</template></body></html>');
