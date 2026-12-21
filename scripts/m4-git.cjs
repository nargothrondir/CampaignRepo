// Node 24. Build --features m4 --bin m4_git first. Only disposable local repositories.
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { spawn, execFileSync } = require('node:child_process');
const fs = require('node:fs');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { createInterface } = require('node:readline');
const { once } = require('node:events');
const Database = require('better-sqlite3');
const ts = require('typescript');

const pin = '253e3e465148e5fdc6500ef1ce312f216674a36b';
const root = resolve(__dirname, '..');
const rust = resolve(process.env.CARGO_TARGET_DIR || join(root, 'm3/server/target'), 'debug/m4_git');
const raw = '---\nname: Фигура\nvisibility: gm\nunknownField: preserve\n---\n\nOnly copy\n';
const env = { PATH:process.env.PATH, NODE_PATH:join(root,'node_modules'),
  GIT_CONFIG_NOSYSTEM:'1', GIT_CONFIG_GLOBAL:'/dev/null', GIT_ALLOW_PROTOCOL:'file',
  GIT_TERMINAL_PROMPT:'0', GIT_AUTHOR_NAME:'Test', GIT_COMMITTER_NAME:'Test',
  GIT_AUTHOR_EMAIL:'fixture@example.test', GIT_COMMITTER_EMAIL:'fixture@example.test' };

// Retain the pinned queue, migration, membership and parser code. Only the
// transport and unrelated cache refresh and search scheduling are substituted.
function compile(dir) {
  for (const name of ['migrations','permissions','slug','db','templates','game-pack-branding','markdown','sync-queue','pending-jobs']) {
    const source = execFileSync('git',['show',pin+':lib/'+name+'.ts'],{cwd:root,encoding:'utf8',env});
    const {outputText} = ts.transpileModule(source.replaceAll('@/lib/','./'),{
      compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}
    });
    fs.writeFileSync(join(dir,name+'.js'),outputText);
  }
  fs.writeFileSync(join(dir,'storage.js'),'exports.isNotFoundError=()=>false');
  fs.writeFileSync(join(dir,'page-cache.js'),'exports.refreshPageCacheInBackground=()=>{}');
  fs.writeFileSync(join(dir,'search.js'),'exports.scheduleSearchIndexRebuild=()=>{}');
}

async function worker() {
  const input = createInterface({input:process.stdin})[Symbol.asyncIterator]();
  const receive = async () => JSON.parse((await input.next()).value);
  const rpc = async msg => { console.log(JSON.stringify(msg)); return receive(); };
  const {nonce,stage,page} = await receive();
  const dir = process.cwd();
  assert.equal(fs.readFileSync(join(dir,'fixture'),'utf8'),nonce);
  const {getDb} = require(join(dir,'db.js'));
  const {markPageDirty,flushCampaignSync} = require(join(dir,'sync-queue.js'));
  const {persistPendingJob,executePendingJob} = require(join(dir,'pending-jobs.js'));
  const db=getDb();
  assert.equal(db.prepare('SELECT name FROM campaigns WHERE id=1').get().name,nonce);
  const storage={
    async getTextFile(path) {
      assert.equal(path,'wiki/pages/npc.md');
      const remote=await rpc({get:true});
      if(remote.offline) throw Error('Unavailable');
      return remote;
    },
    async commitFiles(files) {
      assert.equal(files.length,1);
      assert.equal(files[0].path,'wiki/pages/npc.md');
      await rpc({put:files[0].content,base:files[0].expectedSha});
    }
  };
  if(stage==='new') {
    assert.ok(markPageDirty(1,page,page.sha));
    persistPendingJob(1,'sync',0);
  }
  const job=db.prepare("SELECT * FROM pending_jobs WHERE campaignId=1 AND kind='sync'").get();
  if(job) assert.ok(await executePendingJob(job,async()=>{
    const result=await flushCampaignSync(storage,{id:1});
    if(result.error) {
      assert.equal(stage,'new');
      await rpc({phase:'local'});
      throw Error('Expected interruption');
    }
    if(result.committed) await rpc({phase:'ack'});
  }));
  db.close();
}

async function drill(creator,cut) {
  const other=creator==='rust'?'fallback':'rust';
  const dir=fs.mkdtempSync(join(tmpdir(),'m4-git-'));
  const nonce=randomUUID(), database=join(dir,'local.db');
  const file='wiki/pages/npc.md';
  const git=(args,input)=>execFileSync('git',['-c','core.hooksPath=/dev/null','--git-dir=remote.git',...args],
    {cwd:dir,encoding:'utf8',input,env:{...env,HOME:dir},timeout:10000});
  const head=()=>git(['rev-parse','HEAD']).trim();
  const blob=()=>git(['rev-parse','HEAD:'+file]).trim();
  function commit(text,base) {
    const old=base && head();
    if(base) assert.equal(blob(),base);
    const hash=git(['hash-object','-w','--stdin'],text).trim();
    const tree=(type,name,id)=>git(['mktree'],(type==='blob'?'100644':'040000')+' '+type+' '+id+'\t'+name+'\n').trim();
    const top=tree('tree','wiki',tree('tree','pages',tree('blob','npc.md',hash)));
    const next=git(['commit-tree',top,...(old?['-p',old]:[]),'-m','Edit']).trim();
    git(['update-ref','refs/heads/main',next,old||'0'.repeat(40)]);
  }
  try {
    fs.writeFileSync(join(dir,'fixture'),nonce);
    compile(dir);
    fs.symlinkSync(join(root,'node_modules'), join(dir,'node_modules'),'dir');
    const db=new Database(database);
    require(join(dir,'migrations.js')).migrate(db);
    db.exec("INSERT INTO users(id,name,email,passwordHash) VALUES(1,'Test','test@example.test','x')");
    db.prepare("INSERT INTO campaigns(id,userId,name,owner,repo,gameType) VALUES(1,1,?,'test','m4','Custom')").run(nonce);
    db.close();
    git(['init','--bare','-b','main']);
    commit('Original');
    const base=blob();
    const page=JSON.parse(JSON.stringify(require(join(dir,'markdown.js')).parsePage('npc',raw,base)));
    async function attempt(actor,stage,stop) {
      const proc=spawn(actor==='rust'?rust:process.execPath,actor==='rust'?[]:[__filename,'worker'],{
        cwd:dir,env:{...env,HOME:dir,CAMPAIGNREPO_DB:database},stdio:['pipe','pipe','inherit']});
      const exit=once(proc,'exit');
      const timer=setTimeout(()=>proc.kill('SIGKILL'),20000);
      const send=data=>proc.stdin.write(JSON.stringify(data)+'\n');
      let killed=false;
      try {
        send({stage,nonce,page});
        for await(const line of createInterface({input:proc.stdout})) {
          const msg=JSON.parse(line);
          if(msg.get) {
            send(stage==='new'?{offline:true}:{sha:blob(),text:git(['show','HEAD:'+file])});
            continue;
          }
          if(msg.put) {
            assert.equal(msg.put,raw);
            assert.equal(msg.base,base);
            commit(msg.put,msg.base);
            msg.phase='remote';
          }
          assert.ok(msg.phase);
          if(msg.phase===stop) {
            killed=proc.kill('SIGKILL');
            break;
          }
          send({});
        }
        const [status,signal]=await exit;
        assert.equal(killed,Boolean(stop));
        if(stop) assert.equal(signal,'SIGKILL');
        else assert.equal(status,0);
      } finally {
        clearTimeout(timer);
        if(proc.exitCode===null&&!proc.signalCode)proc.kill('SIGKILL');
        await exit;
      }
    }
    function check(dirty,count,conflict=false) {
      assert.equal(Number(git(['rev-list','--count','HEAD'])),count);
      assert.equal(git(['show','HEAD:'+file]),count===1?'Original':conflict?'External':raw);
      const db=new Database(database,{readonly:true});
      try {
        assert.equal(db.pragma('integrity_check',{simple:true}),'ok');
        assert.deepEqual(db.pragma('foreign_key_check'),[]);
        const rows=db.prepare('SELECT * FROM campaign_page_cache').all();
        assert.equal(rows.length,1);
        const row=rows[0];
        assert.equal(row.dirty,Number(dirty));
        assert.equal(row.editRevision,1);
        assert.equal(row.lastSyncedSha,dirty?base:blob());
        assert.equal(row.sha,row.lastSyncedSha);
        assert.deepEqual(JSON.parse(row.pageJson),{...page,sha:row.sha});
        const conflicts=db.prepare('SELECT baseSha,localRaw,remoteText,remoteSha,editRevision FROM page_conflicts').all();
        assert.deepEqual(conflicts,conflict?[{baseSha:base,localRaw:raw,remoteText:'External',remoteSha:blob(),editRevision:1}]:[]);
        return db.prepare("SELECT revision FROM pending_jobs WHERE kind='sync'").get()?.revision;
      } finally { db.close(); }
    }
    await attempt(creator,'new','local');
    assert.equal(check(true,1),1);
    if(cut==='conflict') {
      commit('External',base);
      await attempt(other,'resume');
      assert.equal(check(true,2,true),undefined);
    } else {
      if(cut!=='local') {
        await attempt(creator,'resume',cut);
        assert.equal(check(cut!=='ack',2),1);
      }
      await attempt(other,'resume');
      assert.equal(check(false,2),undefined);
      const expected=head();
      await attempt(creator,'resume');
      assert.equal(check(false,2),undefined);
      assert.equal(head(),expected);
    }
    git(['fsck','--strict','--full']);
    console.log(creator+' -> '+other+' / '+cut+' passed');
  } finally { fs.rmSync(dir,{recursive:true,force:true}); }
}

async function main() {
  if(process.argv[2]==='worker') { await worker(); process.stdin.destroy(); return; }
  for(const creator of ['rust','fallback']) for(const cut of ['local','remote','ack','conflict']) await drill(creator,cut);
}
main().catch(error=>{console.error(error);process.exitCode=1;});
