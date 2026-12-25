import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import {execute} from './team.mjs'

test('isolated requirements, approvals, scopes, merges and recovery',t=>{
 const tmp=fs.mkdtempSync(join(tmpdir(),'team12-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const repo=join(tmp,'sample'), root=join(tmp,'local')
 fs.mkdirSync(repo)
 const git=(dir,...args)=>execFileSync('git',['-C',dir,...args],{encoding:'utf8'}).trim()
 git(repo,'init','-q')
 git(repo,'config','user.name','Fixture')
 git(repo,'config','user.email','fixture@example.invalid')
 git(repo,'commit','--allow-empty','-qm','initial')
 const branch=git(repo,'branch','--show-current')
 const run=(...args)=>execute(root,args)
 const approve=(...args)=>execute(root,args,()=>true)
 run('init',repo)
 for(const id of ['R1','R2','R3'])run('new',id,branch,'sample')
 assert.equal(run('list').length,3)
 assert.throws(()=>run('new','R1',branch,'duplicate'))
 assert.throws(()=>run('start','R1','A'))
 const write=(id,file,data='Reviewed with supporting evidence')=>fs.writeFileSync(join(root,'requests',id,file),data)
 for(const id of ['R1','R2','R3']){
  for(const f of ['review.md','baseline.md','current-state.md','design-review.md'])write(id,f)
  write(id,'baseline.md','- R1 sample')
  assert.throws(()=>run('confirm',id))
  approve('confirm',id)
  for(const f of ['tech.md','cases.md','schedule.md','risks.md','INDEX.md'])write(id,f)
  write(id,'cases.md','|TC1|R1|expected|')
  const plan=[{id:'A',scope:['a/'],depends:[]},{id:'B',scope:['b/'],depends:['A']}]
  write(id,'tasks.json',JSON.stringify(id==='R3'?[{id:'C',scope:['c/'],depends:[]}]:plan))
  approve('develop',id)
 }
 assert.throws(()=>run('start','R1','B'))
 const dir=run('start','R1','A')
 assert.throws(()=>run('start','R2','A'))
 assert.throws(()=>run('start','R1','A'))
 assert.equal(run('status','R1').tasks[0].dir,dir)
 assert.throws(()=>run('submit','R1','A'))
 const other=run('start','R3','C')
 fs.writeFileSync(join(other,'wrong'),'x')
 git(other,'add','wrong');git(other,'commit','-qm','wrong')
 assert.throws(()=>run('submit','R3','C'),/out-of-scope/)
 const commit=f=>{
  fs.writeFileSync(join(dir,f),'sample')
  git(dir,'add',f);git(dir,'commit','-qm',f)
 }
 fs.mkdirSync(join(dir,'a'))
 commit('a/file')
 assert.throws(()=>approve('merge','R1','A'))
 const review=()=>{
  for(const f of ['review','qa','mentor'])write('R1','A-'+f+'.md',git(dir,'rev-parse','HEAD')+' PASS evidence')
  run('submit','R1','A')
 }
 review()
 assert.throws(()=>run('merge','R1','A'))
 commit('a/next')
 assert.throws(()=>approve('merge','R1','A'))
 review()
 approve('merge','R1','A')
 assert.ok(fs.existsSync(join(run('start','R1','B'),'a/file')))
 assert.equal(git(repo,'status','--porcelain'),'')
 assert.ok(!fs.existsSync(join(repo,'a')))
 write('R2','tech.md','changed plan')
 assert.throws(()=>run('start','R2','A'))
})

test('mode selection, evidence and approval gates',t=>{
 const tmp=fs.mkdtempSync(join(tmpdir(),'modes-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const repo=join(tmp,'src'),root=join(tmp,'team')
 fs.mkdirSync(repo)
 const git=(d,...a)=>execFileSync('git',['-C',d,...a],{encoding:'utf8'}).trim()
 git(repo,'init','-q')
 git(repo,'config','user.name','Fixture')
 git(repo,'config','user.email','fixture@example.invalid')
 git(repo,'commit','--allow-empty','-qm','start')
 const branch=git(repo,'branch','--show-current')
 const run=(...args)=>execute(root,args,()=>true)
 run('init',repo)
 const create=(id,mode,text='rename')=>run('new',id,branch,text,mode)
 assert.throws(()=>create('BAD','custom:unknown'))
 assert.throws(()=>create('RISK','quick','支付金额计算'))
 assert.equal(create('F','Full').mode,'full')
 assert.throws(()=>run('develop','F'))
 for(const [id,mode,extra,reports] of [
  ['Q','Quick',[],['fe']],
  ['S','standard',['current-state','tech','cases','risks'],['review','qa']],
  ['C','custom:reviewer',[],['fe','review']]
 ]){
  create(id,mode)
  const write=(f,data)=>fs.writeFileSync(join(root,'requests',id,f),data)
  write('summary.md','scope and verification')
  const task={id:'A',depends:[],scope:[id]}
  write('tasks.json',JSON.stringify([task]))
  if(extra.length)assert.throws(()=>run('develop',id))
  for(const f of extra)write(f+'.md','sample')
  assert.throws(()=>execute(root,['develop',id]),/Human approval/)
  run('develop',id)
  const dir=run('start',id,'A')
  fs.writeFileSync(join(dir,id),'test')
  git(dir,'add',id);git(dir,'commit','-qm','test')
  for(const role of reports){
   assert.throws(()=>run('submit',id,'A'))
   write('A-'+role+'.md',git(dir,'rev-parse','HEAD')+' PASS tested')
  }
  run('submit',id,'A')
  assert.throws(()=>execute(root,['merge',id,'A']),/Human approval/)
  run('merge',id,'A')
 }
})

test('lifecycle, scoped dispatch, upgrade, evidence, archive and changes',t=>{
 const tmp=fs.mkdtempSync(join(tmpdir(),'lifecycle-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const repo=join(tmp,'src'),root=join(tmp,'workspace')
 fs.mkdirSync(repo)
 const git=(d,...a)=>execFileSync('git',['-C',d,...a],{encoding:'utf8'}).trim()
 git(repo,'init','-q')
 git(repo,'config','user.name','Fixture')
 git(repo,'config','user.email','fixture@example.invalid')
 fs.writeFileSync(join(repo,'settings.gradle'),'')
 fs.writeFileSync(join(repo,'gradlew.bat'),'@exit /b 0')
 fs.writeFileSync(join(repo,'gradlew'),'#!/bin/sh\nexit 0\n',{mode:0o755})
 git(repo,'add','.');git(repo,'commit','-qm','start')
 const branch=git(repo,'branch','--show-current')
 const run=(...a)=>execute(root,a,()=>true)
 run('init',repo)
 const id=run('new','AUTO',branch,'small','quick').id
 assert.equal(id,'REQ-001')
 run('upgrade')
 const old=process.env.RD_SESSION
 try{
  process.env.RD_SESSION='first'
  run('bind',id)
  assert.throws(()=>run('status','OTHER'),/Different request/)
 }finally{if(old===undefined)delete process.env.RD_SESSION;else process.env.RD_SESSION=old}
 assert.equal(run('status',id).state,'PLANNING')
 run('pause',id)
 assert.throws(()=>run('develop',id))
 run('resume',id)
 const write=(file,data)=>fs.writeFileSync(join(root,'requests',id,file),data)
 write('summary.md','scope')
 write('tasks.json',JSON.stringify([{id:'A',scope:['x'],depends:[]},{id:'B',scope:['y'],depends:[]}]))
 assert.throws(()=>run('develop',id))
 write('tasks.json',JSON.stringify([{id:'A',scope:['x'],depends:[]}]))
 run('develop',id)
 run('dispatch',id)
 const d=run('status',id).tasks[0].dir
 assert.ok(d)
 fs.writeFileSync(join(d,'x'),'change');git(d,'add','x');git(d,'commit','-qm','fix')
 const proof=git(d,'rev-parse','HEAD')+' PASS evidence'
 write('A-fe.md',proof)
 assert.throws(()=>run('submit',id,'A'),/build/i)
 run('build',id,'A','assembleDebug')
 run('submit',id,'A')
 run('retry',id,'A')
 assert.throws(()=>run('merge',id,'A'))
 run('build',id,'A','assembleDebug')
 write('A-fe.md',proof)
 run('submit',id,'A')
 run('merge',id,'A')
 assert.throws(()=>run('finish',id))
 run('build',id,'integration','assembleDebug')
 write('release.md',run('status',id).tip+' PASS integrated')
 run('finish',id)
 fs.writeFileSync(join(d,'unsaved'),'work')
 assert.throws(()=>run('archive',id),/Preserve/)
 fs.unlinkSync(join(d,'unsaved'))
 run('archive',id)
 assert.equal(run('status',id).state,'ARCHIVED')
 assert.ok(!fs.existsSync(d))
 const next=run('new','AUTO',branch,'bug','bug')
 const revision=run('change',next.id,'changed')
 assert.equal(revision.previous,next.id)
 assert.equal(run('status',next.id).state,'SUPERSEDED')
 run('cancel',revision.id)
 assert.throws(()=>run('dispatch',revision.id))
})

test('coverage and shared resource locks',async t=>{
 const {coverage,lock}=await import('./runtime.mjs')
 const tmp=fs.mkdtempSync(join(tmpdir(),'locks-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 lock(tmp,'one',()=>assert.throws(()=>lock(tmp,'one',()=>{})))
 assert.throws(()=>coverage('- R1 a\n- R2 b','|TC1|R1|foo|'))
 assert.deepEqual(coverage('- R1 a','|TC1|R1|foo|'),{R1:['TC1']})
})

// Public CLI checks use independent processes and actual Git worktrees.
function reviewFixture(t,{gradle=false}={}){
 const tmp=fs.mkdtempSync(join(tmpdir(),'rd-review-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const repo=join(tmp,'repo'),root=join(tmp,'work')
 fs.mkdirSync(repo)
 const git=(d,...args)=>execFileSync('git',['-C',d,...args],{encoding:'utf8'}).trim()
 git(repo,'init','-q')
 git(repo,'config','user.name','Fixture')
 git(repo,'config','user.email','fixture@example.invalid')
 if(gradle){
  fs.writeFileSync(join(repo,'settings.gradle'),'')
  fs.writeFileSync(join(repo,'gradlew'),'#!/bin/sh\n[ "$1" != "broken" ]\n',{mode:0o755})
  fs.writeFileSync(join(repo,'gradlew.bat'),'@if "%1"=="broken" exit /b 1\n@exit /b 0')
  git(repo,'add','.')
 }
 git(repo,'commit','--allow-empty','-qm','base')
 const branch=git(repo,'branch','--show-current')
 const run=(...args)=>execute(root,args)
 const allow=(...args)=>execute(root,args,()=>true)
 run('init',repo)
 function create(id,scope){
  run('new',id,branch,'example','quick')
  const doc=join(root,'requests',id)
  fs.writeFileSync(join(doc,'summary.md'),'Limit the change to the approved file.')
  fs.writeFileSync(join(doc,'tasks.json'),JSON.stringify([{id:'A',scope:[scope],depends:[]}]))
  allow('develop',id)
 }
 function implement(id,file){
  const dir=run('start',id,'A')
  fs.writeFileSync(join(dir,file),id)
  git(dir,'add',file);git(dir,'commit','-qm','implementation')
  fs.writeFileSync(join(root,'requests',id,'A-fe.md'),git(dir,'rev-parse','HEAD')+' PASS fixture')
  return dir
 }
 return {repo,root,branch,git,run,allow,create,implement}
}

test('documented change CLI promotes Quick to Full and retires old approval',t=>{
 const f=reviewFixture(t)
 f.create('R1','x')
 const output=execFileSync(process.execPath,['team.mjs','change','R1','支付规则调整','full'],{cwd:f.root,encoding:'utf8'})
 const revision=JSON.parse(output)
 assert.equal(revision.mode,'full')
 assert.equal(revision.state,'REVIEW')
 assert.deepEqual(revision.approvals,[])
 assert.throws(()=>f.run('start','R1','A'),/Inactive/)
})

test('same prefix is not a collision between distinct authorized file paths',t=>{
 const f=reviewFixture(t)
 f.create('R1','src/a')
 f.create('R2','src/ab')
 f.run('start','R1','A')
 assert.ok(fs.existsSync(f.run('start','R2','A')))
})

test('every test case row is validated even when valid rows already cover all requirements',async()=>{
 const {coverage}=await import('./runtime.mjs')
 assert.throws(()=>coverage('- R01 rule','|TC01|R01|ok|\n| TC02 | typo | wrong |'),/Invalid case/)
})

test('a failed rebuild invalidates success, records failure and blocks a pending merge',t=>{
 const f=reviewFixture(t,{gradle:true})
 f.create('R1','x')
 f.implement('R1','x')
 f.run('build','R1','A','test')
 f.run('submit','R1','A')
 assert.throws(()=>f.run('build','R1','A','broken'))
 assert.throws(()=>f.allow('merge','R1','A'))
 const task=f.run('status','R1').tasks[0]
 assert.equal(task.build.state,'failed')
 assert.equal(task.submission,undefined)
 f.run('build','R1','A','test')
 assert.throws(()=>f.allow('merge','R1','A'),/Submit current revision/)
})

test('a dirty original checkout survives review, stale target and noninteractive approval',t=>{
 const f=reviewFixture(t)
 f.create('R1','x')
 const checkout=join(f.repo,'local-note')
 fs.writeFileSync(checkout,'keep my work')
 f.implement('R1','x')
 f.run('submit','R1','A')
 assert.throws(()=>execFileSync(process.execPath,['team.mjs','merge','R1','A'],{cwd:f.root,stdio:'pipe'}),/Human approval required/)
 f.git(f.repo,'commit','--allow-empty','-qm','target advanced')
 assert.throws(()=>f.allow('merge','R1','A'),/Target moved/)
 assert.equal(fs.readFileSync(checkout,'utf8'),'keep my work')
 assert.equal(fs.existsSync(join(f.repo,'x')),false)
})

test('parallel CLI processes allocate unique requests and dispatch a task once',async t=>{
 const {promisify}=await import('node:util')
 const {execFile}=await import('node:child_process')
 const exec=promisify(execFile)
 const f=reviewFixture(t)
 const cli=async args=>JSON.parse((await exec(process.execPath,['team.mjs',...args],{cwd:f.root})).stdout)
 const records=await Promise.all(Array.from({length:3},()=>cli(['new','AUTO',f.branch,'example','quick'])))
 assert.equal(new Set(records.map(r=>r.id)).size,3)
 f.create('R4','x')
 const assignments=await Promise.all(Array.from({length:3},()=>cli(['dispatch','R4'])))
 assert.equal(assignments.flat().length,1)
 assert.equal(f.git(f.repo,'worktree','list','--porcelain').split('branch refs/heads/rd/R4/task-A').length,2)
})

test('another task changes integration tip: reject old submission, accept fresh review',t=>{
 const f=reviewFixture(t)
 const id='MULTI'
 f.run('new',id,f.branch,'sample','standard')
 const doc=join(f.root,'requests',id)
 for(const file of ['summary','current-state','tech','risks','cases'])fs.writeFileSync(join(doc,file+'.md'),'sample')
 fs.writeFileSync(join(doc,'tasks.json'),JSON.stringify(['A','B'].map(task=>({id:task,scope:[task],depends:[]}))))
 f.allow('develop',id)
 for(const task of ['A','B']){
  const d=f.run('start',id,task)
  fs.writeFileSync(join(d,task),'change')
  f.git(d,'add',task);f.git(d,'commit','-qm','change')
  for(const role of ['review','qa'])fs.writeFileSync(join(doc,task+'-'+role+'.md'),f.git(d,'rev-parse','HEAD')+' PASS fixture')
  f.run('submit',id,task)
 }
 f.allow('merge',id,'A')
 assert.throws(()=>f.allow('merge',id,'B'),/Submit current revision/)
 f.run('submit',id,'B')
 f.allow('merge',id,'B')
 assert.equal(f.run('status',id).state,'WAIT_INTEGRATION_TEST')
})

test('scheduler isolates requests, defers approvals and resumes dependent tasks',t=>{
 const f=reviewFixture(t)
 f.run('new','R2',f.branch,'sample','quick')
 f.create('R1','x')
 const tick=()=>JSON.parse(execFileSync(process.execPath,['team.mjs','tick'],{cwd:f.root,encoding:'utf8'}))
 tick()
 const dir=f.run('status','R1').tasks[0].dir
 assert.ok(dir)
 assert.equal(f.run('status','R2').state,'PLANNING')
 assert.equal(fs.existsSync(join(f.root,'trees','R2')),false)
 fs.writeFileSync(join(dir,'x'),'work')
 tick()
 assert.equal(fs.readFileSync(join(dir,'x'),'utf8'),'work')
 f.git(dir,'add','x');f.git(dir,'commit','-qm','implementation')
 const sha=f.git(dir,'rev-parse','HEAD')
 tick()
 assert.ok(!f.run('status','R1').tasks[0].submission)
 fs.writeFileSync(join(f.root,'requests/R1/A-fe.md'),sha+' PASS reviewed')
 tick()
 assert.equal(f.run('status','R1').tasks[0].submission.sha,sha)
 tick()
 assert.equal(f.run('status','R1').tasks[0].merged,undefined)
 f.allow('merge','R1','A')
 tick()
 assert.equal(f.run('status','R1').state,'WAIT_INTEGRATION_TEST')
})

test('crash recovery reconciles worktree creation and the exact approved merge', {skip:process.platform==='win32'},t=>{
 const f=reviewFixture(t)
 const shim=join(f.root,'test-bin');fs.mkdirSync(shim)
 const realGit=execFileSync('which',['git'],{encoding:'utf8'}).trim()
 fs.writeFileSync(join(shim,'git'),`#!/bin/sh
"$REAL_GIT" "$@"
result=$?
if [ "$result" = 0 ]; then
 case "$*" in
   *" worktree add "*|*" merge --no-ff "*) kill -KILL "$PPID";;
 esac
fi
exit "$result"
`,{mode:0o755})
 const crash=(...args)=>{
  const env={...process.env,PATH:shim+':'+process.env.PATH,REAL_GIT:realGit}
  assert.throws(()=>execFileSync(process.execPath,['--input-type=module','-e',
   "import {execute} from './team.mjs'; execute(process.cwd(),process.argv.slice(1),()=>true)",...args],
   {cwd:f.root,env,stdio:'pipe'}),e=>e.signal==='SIGKILL')
 }
 f.create('R1','x')
 crash('start','R1','A')
 assert.equal(f.run('status','R1').pending,'create')
 const dir=join(f.root,'trees','R1','task-A')
 fs.writeFileSync(join(dir,'x'),'keep after restart')
 f.run('recover','R1')
 assert.equal(fs.realpathSync(f.run('status','R1').tasks[0].dir),fs.realpathSync(dir))
 assert.equal(fs.readFileSync(join(dir,'x'),'utf8'),'keep after restart')
 f.git(dir,'add','x');f.git(dir,'commit','-qm','implementation')
 const sha=f.git(dir,'rev-parse','HEAD')
 fs.writeFileSync(join(f.root,'requests/R1/A-fe.md'),sha+' PASS fixture')
 f.run('submit','R1','A')
 crash('merge','R1','A')
 assert.equal(f.run('status','R1').pending,'merge')
 const tip=f.git(f.repo,'rev-parse','rd/R1/integration')
 f.run('recover','R1')
 const recovered=f.run('status','R1')
 assert.equal(recovered.tip,tip)
 assert.equal(recovered.tasks[0].merged,sha)
 assert.equal(recovered.state,'WAIT_INTEGRATION_TEST')
 assert.equal(f.run('recover','R1'),'consistent')
 assert.equal(f.git(f.repo,'rev-parse','rd/R1/integration'),tip)
})

test('watch loops across idle periods, launches a real local worker and resumes after approval',async t=>{
 const {spawn}=await import('node:child_process')
 const {setTimeout:sleep}=await import('node:timers/promises')
 const f=reviewFixture(t)
 const worker=join(f.root,'worker.mjs')
 fs.writeFileSync(worker,`
 import fs from 'node:fs'
 import {join} from 'node:path'
 import {execFileSync} from 'node:child_process'
 let input=''
 for await(const chunk of process.stdin)input+=chunk
 const job=JSON.parse(input)
 fs.appendFileSync(join(job.documents,'executed.log'),job.stage+'\\n')
 if(job.stage==='PLANNING'){
  fs.writeFileSync(join(job.documents,'summary.md'),'fixture scope')
  fs.writeFileSync(join(job.documents,'tasks.json'),JSON.stringify([{id:'A',scope:['x'],depends:[]}]))
 }else if(job.stage==='implement'){
  fs.writeFileSync('x','fixture')
  execFileSync('git',['add','x']);execFileSync('git',['commit','-qm','implementation'])
 }else if(job.stage==='verification'){
  fs.writeFileSync(join(job.documents,job.outputs[0]),job.sha+' PASS fixture')
 }else if(job.stage==='WAIT_INTEGRATION_TEST'){
  fs.writeFileSync(join(job.documents,'release.md'),job.sha+' PASS integration fixture')
 }`)
 let diagnostics=''
 const watchers=[1,2].map(()=>{
  const child=spawn(process.execPath,['team.mjs','watch','--worker',worker,'--interval','1'],{cwd:f.root,stdio:['ignore','pipe','pipe']})
  for(const stream of [child.stdout,child.stderr])stream.on('data',s=>{diagnostics=(diagnostics+s).slice(-5000)})
  return child
 })
 t.after(()=>watchers.forEach(child=>child.kill()))
 const waitFor=async pred=>{
  const deadline=Date.now()+20000
  while(!pred()){if(Date.now()>deadline)throw Error('watch deadline '+diagnostics);await sleep(200)}
 }
 await sleep(250)
 f.run('new','Q',f.branch,'sample','quick')
 const doc=join(f.root,'requests','Q')
 await waitFor(()=>fs.existsSync(join(doc,'tasks.json')))
 assert.equal(f.run('status','Q').state,'PLANNING')
 f.allow('develop','Q')
 await waitFor(()=>f.run('status','Q').tasks[0].submission)
 assert.equal(f.run('status','Q').state,'DEVELOPING')
 f.allow('merge','Q','A')
 await waitFor(()=>fs.existsSync(join(doc,'release.md')))
 assert.equal(f.run('status','Q').state,'WAIT_INTEGRATION_TEST')
 assert.deepEqual(fs.readFileSync(join(doc,'executed.log'),'utf8').trim().split('\n'),['PLANNING','implement','verification','WAIT_INTEGRATION_TEST'])
})

test('worker interruption is visible across restart and needs explicit retry',async t=>{
 const {spawn}=await import('node:child_process')
 const {once}=await import('node:events')
 const {setTimeout:sleep}=await import('node:timers/promises')
 const f=reviewFixture(t)
 f.run('new','Q',f.branch,'sample','quick')
 const worker=join(f.root,'oneshot.mjs')
 fs.writeFileSync(worker,`
 import fs from 'node:fs'
 import {join} from 'node:path'
 let text=''
 for await(const chunk of process.stdin)text+=chunk
 const job=JSON.parse(text)
 fs.appendFileSync(join(job.documents,'calls'),'started\\n')
 await new Promise(resolve=>setTimeout(resolve,900))
 fs.writeFileSync(join(job.documents,'partial-note'),'preserve')
 `)
 const input=join(f.root,'requests','Q')
 const child=spawn(process.execPath,['team.mjs','tick','Q','--worker',worker],{cwd:f.root,stdio:'ignore'})
 t.after(()=>child.kill())
 const deadline=Date.now()+8000
 while(!fs.existsSync(join(input,'calls'))){if(Date.now()>deadline)throw Error('adapter did not start');await sleep(60)}
 const exit=once(child,'exit')
 child.kill('SIGKILL');await exit
 const cli=(...args)=>JSON.parse(execFileSync(process.execPath,['team.mjs',...args],{cwd:f.root,encoding:'utf8'}))
 const [job]=cli('jobs','Q')
 assert.equal(job.status,'interrupted')
 cli('tick','Q','--worker',worker)
 await sleep(1100)
 assert.equal(fs.readFileSync(join(input,'calls'),'utf8'),'started\n')
 assert.equal(fs.readFileSync(join(input,'partial-note'),'utf8'),'preserve')
 cli('retry-job','Q',job.key)
 cli('tick','Q','--worker',worker)
 assert.equal(fs.readFileSync(join(input,'calls'),'utf8'),'started\nstarted\n')
})
