import {build} from 'vite';
import {svelte} from '@sveltejs/vite-plugin-svelte';
import tailwind from '@tailwindcss/vite';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {initial,project} from './src/routes/people.ts';
// A separate entry imports only the reader and the projected fixture.
fs.writeFileSync('world.js',`import {mount} from 'svelte';
import Player from './src/routes/Player.svelte';
mount(Player,{target:document.querySelector('#app'),props:{pages:${JSON.stringify(project(initial))}}});`);
for(const player of [false,true]){
await build({configFile:false,plugins:[tailwind(),svelte()],define:{'process.env.NODE_ENV':'"production"'},
  build:{outDir:'portable',lib:{entry:player?'world.js':'entry.js',name:'Lab',formats:['iife'],fileName:()=> 'demo.js',cssFileName:'demo'}}});
const js=fs.readFileSync('embedded.js','utf8')+fs.readFileSync('portable/demo.js','utf8').replace(/<\/script/gi,'<\\/script');
const css=fs.readFileSync('portable/demo.css','utf8');
const hash=x=>"'sha256-"+createHash('sha256').update(x).digest('base64')+"'";
const csp="default-src 'none'; base-uri 'none'; form-action 'none'; style-src "+hash(css)+"; script-src "+hash(js);
if(player&&/Дождь заглушал|Мира Вейл|Скрывает второй маршрут|Тея Брин-Вега|Кай Велл|Арден Торн|Глазами игрока|К мастеру|Работает на совет/.test(js))throw Error('Private fixture in standalone player');
fs.writeFileSync(player?'../results/player.html':'../results/prototypes.html','<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="'+csp+'"><title>CampaignRepo · Северный прилив</title><style>'+css+'</style><body><div id="app"></div><script>'+js+'</script><template id="licenses">'+fs.readFileSync('../results/LICENSES.txt','utf8').replaceAll('&','&amp;').replaceAll('<','&lt;')+'</template></body></html>');
}
