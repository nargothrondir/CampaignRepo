// The registry CLI can prompt even with all init flags. Only accept the
// expected CSS prompt for our empty, disposable file.
import {spawn} from 'node:child_process'
import {statSync} from 'node:fs'
import assert from 'node:assert/strict'
assert.equal(process.env.GITHUB_ACTIONS,'true')
assert.equal(statSync('src/lib/theme.css').size,0)
const cli = spawn('npx',process.argv.slice(2),{stdio:['pipe','pipe','inherit'],timeout:120000})
let log='',sent=false
cli.stdout.on('data',chunk=>{
  process.stdout.write(chunk)
  log+=chunk.toString()
  if(!sent && log.includes('src/lib/theme.css') && log.includes('Existing CSS variables') && log.includes('Continue?')){
    sent=true
    setTimeout(()=>cli.stdin.end('y\r'),250)
  }
})
cli.on('close',code=>{process.exitCode=code??1})
