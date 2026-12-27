import { readFileSync as read, readdirSync as list, writeFileSync } from 'node:fs'
import {execFileSync} from 'node:child_process'
const files = dir=>list(dir,{recursive:true}).filter(p=>/\.(css|ts|svelte)$/.test(p))
const measure = paths=>{
 const parts=paths.map(p=>read(p,'utf8'))
 return {files:parts.length,lines:parts.flatMap(p=>p.split('\n')).filter(l=>l.trim()).length,bytes:Buffer.byteLength(parts.join(''))}
}
const root='bench/screens/'+process.argv[2]+'/'
const libs='m3/web/src/lib/'
const lock='m3/web/package-lock.json'
const entries=s=>Object.keys(JSON.parse(s).packages).length
const metrics={
  owned:measure(files(root).map(p=>root+p)),
  addedRoute:measure(files(root+'favorites').map(p=>root+'favorites/'+p)),
  generated:measure(files(libs).filter(p=>!['demo.svelte.ts','announce.css'].includes(p)).map(p=>libs+p)),
  delta:entries(read(lock))-entries(execFileSync('git',['show','HEAD:'+lock]))
}
console.log('EFFORT',JSON.stringify(metrics))
writeFileSync('bench/ui/metrics.json',JSON.stringify(metrics))
