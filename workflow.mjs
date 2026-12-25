import {journalTable,pending,perform,recover,owner,alive} from './recovery.mjs'
import {install,android,build,environment,lock,setup,coverage} from './runtime.mjs'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {execFileSync} from 'node:child_process'

const {join,resolve}=path
const source=path.dirname(fileURLToPath(import.meta.url))
const check=(ok,msg)=>{if(!ok)throw Error(msg)}
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
const valid=id=>/^[A-Z][A-Z0-9-]{0,39}$/.test(id??'')
const git=(dir,...args)=>execFileSync('git',['--no-optional-locks','-C',dir,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trimEnd()
const head=dir=>git(dir,'rev-parse','HEAD')
// Compare path components so sibling files with a common prefix can run in parallel.
function overlap(left,right){
 return left.some(a=>right.some(b=>{
  const x=a.replace(/\/$/,'')
  const y=b.replace(/\/$/,'')
  return x===y || x.startsWith(y+'/') || y.startsWith(x+'/')
 }))
}
const builtAt=(proof,sha)=>proof?.exit===0 && proof.sha===sha
const requirements=['original.md','review.md','baseline.md','current-state.md','design-review.md']
const planning=['tech.md','cases.md','schedule.md','risks.md','INDEX.md','tasks.json']

function workflow(mode){
 const [name,...options]=mode.split(':')
 if(name==='bug'&&!options.length){
  const profile=workflow('standard')
  profile.planning.unshift('diagnosis.md')
  return profile
 }
 if(name==='full'&&!options.length)return {requirements,planning,reports:['review','qa','mentor'],roles:['lead','pm','tl','ui','fe','reviewer','qa','mentor']}
 const custom=name==='custom'
 const extras=custom?options[0]?.split(','):name==='standard'?['tl','qa','reviewer']:[]
 check(custom?options.length===1&&extras.every(x=>['pm','tl','ui','qa','reviewer','mentor'].includes(x))&&new Set(extras).size===extras.length:
   ['quick','standard'].includes(name)&&!options.length,'Invalid mode or role')
 const has=x=>extras.includes(x)
 const reports=[]
 if(!has('qa'))reports.push('fe')
 if(has('reviewer'))reports.push('review')
 if(has('qa'))reports.push('qa')
 if(has('mentor'))reports.push('mentor')
 return {
  roles:['lead','fe',...extras],reports,
  requirements:has('pm')?['original.md','review.md','baseline.md']:['original.md'],
  planning:['summary.md',...(has('tl')?['current-state.md','tech.md','risks.md']:[]),
   ...(has('ui')?['design-review.md']:[]),...(has('qa')?['cases.md']:[]),'tasks.json']
 }
}
function checkRisk(mode,data){
 if(mode!=='full')check(!/支付|称重|硬件|数据库迁移|串口|payment|weighing|hardware|migration/i.test(data),'Risk detected. Use Full review')
}

function validate(tasks){
 check(Array.isArray(tasks)&&tasks.length,'Missing tasks')
 const seen=new Set()
 for(const t of tasks){
  check(valid(t.id)&&!seen.has(t.id)&&Object.keys(t).every(k=>['id','scope','depends','title'].includes(k)),'Invalid task')
  check(Array.isArray(t.depends)&&t.depends.every(d=>seen.has(d)),'List dependencies first')
  check(Array.isArray(t.scope)&&t.scope.length&&t.scope.every(x=>typeof x==='string'&&/^[\w.-]+(\/[\w.-]+)*\/?$/.test(x)&&!x.split('/').some(p=>['.','..','.git'].includes(p.toLowerCase()))),'Invalid scope')
  seen.add(t.id)
 }
}

function init(root,repo){
 repo=fs.realpathSync(repo)
 check(fs.realpathSync(git(repo,'rev-parse','--show-toplevel'))===repo,'Expected repository root')
 check(!fs.existsSync(root),'Choose a new workspace')
 const parent=fs.realpathSync(path.dirname(root))
 for(let d=parent;;d=path.dirname(d)){
  check(!fs.existsSync(join(d,'.git')),'Workspace must be outside Git')
  if(d===path.dirname(d))break
 }
 fs.mkdirSync(root,{mode:0o700})
 fs.mkdirSync(join(root,'requests'))
 fs.mkdirSync(join(root,'trees'))
 install(root)
 fs.writeFileSync(join(root,'.gitignore'),'*\n')
 fs.writeFileSync(join(root,'repo.json'),JSON.stringify(repo))
 return root
}

export function execute(root,[cmd,id,arg,text,selection],authorize){
 root=resolve(root)
 if(cmd==='init')return init(root,id)
 if(cmd==='upgrade')return install(root,true)
 if(cmd==='dispatch'){
  const assigned=[]
  for(;;){
   // Select and claim one task under the same database transaction.
   const directory=execute(root,['start-next',id])
   if(!directory)return assigned
   assigned.push(directory)
  }
 }
 const repo=JSON.parse(fs.readFileSync(join(root,'repo.json')))
 if(cmd==='check')return environment(repo)
 if(cmd==='device'){
  check(/^[a-zA-Z0-9._:-]+$/.test(id)&&arg==='check','Expected device alias and check')
  return lock(root,'device-'+id,()=>execFileSync('adb',['-s',id,'get-state'],{encoding:'utf8'}).trim())
 }
 const db=new DatabaseSync(join(root,'team.sqlite'))
 try{
  db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,data TEXT); BEGIN IMMEDIATE')
  journalTable(db)
  const all=db.prepare('SELECT data FROM requests').all().map(r=>JSON.parse(r.data))
  if(cmd==='list')return all.map(({id,branch,state,mode='full'})=>({id,branch,state,mode}))
  const closed=x=>['CANCELLED','SUPERSEDED','ARCHIVED','FINISHED'].includes(x.state)
  let previous
  if(cmd==='change'){
   previous=all.find(x=>x.id===id)
   check(!pending(db,id),'Recover pending operation first')
   check(previous&&!closed(previous)&&arg?.trim(),'Invalid revision')
   selection=text??previous.mode
   text=arg
   arg=previous.branch
   cmd='new'
   id='AUTO'
  }
  if(cmd==='new'&&id==='AUTO'){
   let n=1
   do{id='REQ-'+String(n++).padStart(3,'0')}while(all.some(x=>x.id===id)||fs.existsSync(join(root,'requests',id)))
  }
  check(valid(id),'Invalid request ID')
  const dir=join(root,'requests',id)
  const session=process.env.RD_SESSION
  if(session){
   db.exec('CREATE TABLE IF NOT EXISTS bindings(session TEXT PRIMARY KEY,id TEXT)')
   const bound=db.prepare('SELECT id FROM bindings WHERE session=?').get(session)
   check(!bound||bound.id===(previous?.id??id),'Different request bound to RD_SESSION')
   if(cmd==='new'||cmd==='bind')db.prepare('INSERT OR REPLACE INTO bindings VALUES(?,?)').run(session,id)
  }
  let r=all.find(x=>x.id===id)
  const save=result=>{
   ;(r.history??=[]).push({cmd,task:valid(arg)?arg:undefined,time:new Date().toISOString()})
   db.prepare('INSERT OR REPLACE INTO requests VALUES(?,?)').run(id,JSON.stringify(r))
   db.exec('COMMIT')
   return result??r
  }
  if(cmd==='new'){
   check(!r&&text?.trim(),'Duplicate ID or missing requirement')
   const mode=(selection??'full').toLowerCase()
   const profile=workflow(mode)
   checkRisk(mode,text)
   git(repo,'check-ref-format','refs/heads/'+arg)
   const base=git(repo,'rev-parse','--verify','refs/heads/'+arg+'^{commit}')
   check(!fs.existsSync(dir),'Request directory already exists')
   r={id,mode,branch:arg,base,state:profile.roles.includes('pm')?'REVIEW':'PLANNING',tasks:[],approvals:[]}
   if(previous){
    previous.state='SUPERSEDED';previous.next=id;r.previous=previous.id
    db.prepare('UPDATE requests SET data=? WHERE id=?').run(JSON.stringify(previous),previous.id)
   }
   db.prepare('INSERT INTO requests VALUES(?,?)').run(id,JSON.stringify(r))
   return perform(db,repo,id,{kind:'request',command:previous?'change':'new',next:r,dir,text})
  }
  check(r,'Unknown request')
  if(cmd==='bind'){
   check(session,'Set RD_SESSION for the current terminal first')
   db.exec('COMMIT');return id
  }
  const mode=r.mode??'full'
  const profile=workflow(mode)
  const eligible=t=>!t.dir&&t.depends.every(d=>r.tasks.find(x=>x.id===d).merged)
  const operation=pending(db,id)
  if(cmd==='status')return {...r,mode,profile,pending:operation?.kind,ready:r.state==='DEVELOPING'?r.tasks.filter(eligible).map(t=>t.id):[],
   moved:git(repo,'rev-parse','refs/heads/'+r.branch)!==r.base}
  if(cmd==='recover'){
   if(operation)return recover(db,repo,id,operation)
   let changed=false
   for(const target of [r,...r.tasks]){
    const proof=target.build
    if(proof?.pending&&proof.owner&&!alive(proof.owner)){
     target.build={attempt:proof.attempt,commit:proof.commit,state:'interrupted',time:new Date().toISOString()}
     changed=true
    }
   }
   return changed?save():'consistent'
  }
  if(cmd==='cancel'&&operation){
   check(!operation.owner||!alive(operation.owner),'Operation owner is active')
   const record={cmd,id,operation:operation.nonce,action:'cancel and preserve all worktrees'}
   check(authorize?.(record)===true,'Human approval required')
   r.approvals.push({...record,time:new Date().toISOString()})
   db.prepare('DELETE FROM pending WHERE id=?').run(id)
  }else check(!operation,'Recover pending operation first')
  if(cmd==='pause'||cmd==='cancel'){
   check(!closed(r)&&!(cmd==='pause'&&r.state==='PAUSED'),'Inactive')
   r.beforePause=r.state;r.state=cmd==='pause'?'PAUSED':'CANCELLED'
   return save()
  }
  if(cmd==='resume'){
   check(r.state==='PAUSED','Not paused')
   r.state=r.beforePause;delete r.beforePause
   return save()
  }
  if(cmd==='archive'){
   check(r.state==='FINISHED','Not finished')
   const dirs=r.tasks.map(t=>[t.dir,t.merged,'task-'+t.id])
   dirs.push([join(root,'trees',id,'integration'),r.tip,'integration'])
   approveArchive()
   function approveArchive(){
    const record={cmd,id,tip:r.tip,dirs}
    check(authorize?.(record),'Human approval required')
    r.approvals.push({...record,time:new Date().toISOString()})
   }
   r.state='ARCHIVED'
   return perform(db,repo,id,{kind:'archive',command:cmd,next:r,dirs:dirs.map(([d,sha,suffix])=>[d,sha,'rd/'+id+'/'+suffix])})
  }
  check(!closed(r)&&r.state!=='PAUSED','Inactive request')
  const read=f=>{
   const file=join(dir,f)
   check(fs.lstatSync(file).isFile(),'Expected regular file')
   const data=fs.readFileSync(file,'utf8')
   check(data.trim(),'Empty document: '+f)
   return data
  }
  const approve=details=>{
   const record={cmd,id,mode,branch:r.branch,base:r.base,...details}
   check(authorize?.(record)===true,'Human approval required')
   r.approvals.push({...record,time:new Date().toISOString()})
  }
  const baseRef='refs/heads/'+r.branch
  check(git(repo,'rev-parse',baseRef)===r.base,'Target moved. Reassess on a new baseline')
  const baseline=hash(profile.requirements.map(read))
  if(cmd==='coverage')return coverage(read('baseline.md'),read('cases.md'))
  if(cmd==='confirm'){
   check(r.state==='REVIEW','Already confirmed')
   approve({baseline})
   r.baseline=baseline;r.state='PLANNING'
   return save()
  }
  if(profile.roles.includes('pm')||r.plan)check(r.baseline===baseline,'Reconfirm changed requirements under a new ID')
  const docs=profile.planning.map(read)
  checkRisk(mode,docs.join(" "))
  const plan=hash(docs)
  const branch='rd/'+id+'/integration'
  const integration=join(root,'trees',id,'integration')
  if(cmd==='develop'){
   check(r.state==='PLANNING','Not planning')
   r.tasks=JSON.parse(docs.at(-1));validate(r.tasks)
   if(mode==='full')coverage(read('baseline.md'),read('cases.md'))
   if(mode==='quick')check(r.tasks.length===1,'Quick requires a single task')
   approve({baseline,plan,tasks:r.tasks})
   r.baseline=baseline
   r.plan=plan;r.tip=r.base;r.state='DEVELOPING'
   return perform(db,repo,id,{kind:'create',command:cmd,next:r,branch,dir:integration,sha:r.base})
  }
  check(plan===r.plan,'Development plan changed')
  const clean=(d,b)=>check(git(d,'symbolic-ref','HEAD')==='refs/heads/'+b&&!git(d,'status','--porcelain'),'Wrong branch or uncommitted changes')
  clean(integration,branch)
  check(head(integration)===r.tip,'Integration changed. Inspect before resuming')
  const active=all.map(x=>{const op=pending(db,x.id);return op?.kind==='create'?op.next:x}).filter(x=>!closed(x)).flatMap(x=>x.tasks.filter(y=>y.dir&&!y.merged))
  const canStart=t=>eligible(t)&&active.length<3&&r.tasks.filter(y=>y.dir&&!y.merged).length<2&&
   !active.some(x=>overlap(x.scope.map(f=>f.toLowerCase()),t.scope.map(f=>f.toLowerCase())))
  if(cmd==='start-next'){
   check(r.state==='DEVELOPING','Not developing')
   const next=r.tasks.find(canStart)
   if(!next)return null
   cmd='start'
   arg=next.id
  }
  const t=r.tasks.find(x=>x.id===arg)
  const taskBranch='rd/'+id+'/task-'+arg
  if(cmd==='build'||cmd==='auto-build'){
   const integrated=arg==='integration'&&r.state==='WAIT_INTEGRATION_TEST'
   check(integrated||(t?.dir&&!t.merged),'Invalid build target')
   const d=integrated?integration:t.dir
   const target=integrated?r:t
   clean(d,integrated?branch:taskBranch)
   const commit=head(d)
   if(cmd==='auto-build'&&(builtAt(target.build,commit)||target.build?.commit===commit))return 'already attempted'
   const attempt=crypto.randomUUID()
   target.build={attempt,commit,owner:owner(),state:'running',pending:true}
   if(t)delete t.submission
   save()
   let proof
   let failure
   try{
    proof=build(root,d,commit,text)
    clean(d,integrated?branch:taskBranch)
   }catch(error){failure=error}
   db.exec('BEGIN IMMEDIATE')
   r=JSON.parse(db.prepare('SELECT data FROM requests WHERE id=?').get(id).data)
   const current=integrated?r:r.tasks.find(x=>x.id===arg)
   check(current.build?.attempt===attempt,'Build attempt superseded')
   if(!failure && (head(d)!==commit || closed(r) || r.state==='PAUSED'))failure=new Error('Stale build')
   if(failure?.code==='RESOURCE_BUSY'){
    delete current.build
    save()
    if(cmd==='auto-build')return 'queued'
    throw failure
   }
   if(failure){
    current.build={attempt,commit,state:'failed',time:new Date().toISOString(),reason:failure.message}
    save()
    throw failure
   }
   current.build={...proof,state:'passed'}
   return save(current.build)
  }
  if(cmd==='finish'){
   check(r.state==='WAIT_INTEGRATION_TEST','Integration pending')
   if(android(integration))check(builtAt(r.build,r.tip),'Missing integration build')
   const report=read('release.md')
   check(report.startsWith(r.tip+' PASS ')&&report.slice(r.tip.length+6).trim(),'Integration evidence required')
   approve({tip:r.tip,release:hash(report)})
   r.state='FINISHED';return save()
  }
  check(t&&!t.merged,'Unknown or merged task')
  if(cmd==='start'){
   check(canStart(t),'Capacity, dependency or scope conflict')
   t.dir=join(root,'trees',id,'task-'+t.id);t.base=r.tip
   perform(db,repo,id,{kind:'create',command:cmd,task:t.id,next:r,branch:taskBranch,dir:t.dir,sha:t.base})
   setup(t.dir)
   return t.dir
  }
  if(cmd==='retry'){
   check(t.dir&&(t.retries??0)<3,'Retry unavailable')
   const archive=join(dir,'history',arg+'-'+Date.now())
   fs.mkdirSync(archive,{recursive:true})
   const items=profile.reports.map(role=>arg+'-'+role+'.md').filter(f=>fs.existsSync(join(dir,f))).map(f=>[join(dir,f),join(archive,f)])
   t.retries=(t.retries??0)+1;delete t.submission;delete t.build
   return perform(db,repo,id,{kind:'retry',command:cmd,task:t.id,next:r,items})
  }
  check(t.dir,'Task not started')
  clean(t.dir,taskBranch)
  const sha=head(t.dir)
  git(repo,'merge-base','--is-ancestor',t.base,sha)
  const files=execFileSync('git',['-C',repo,'diff','--name-only','--no-renames','-z',t.base,sha],{encoding:'utf8'}).split('\0').filter(Boolean)
  check(files.length&&files.every(f=>t.scope.some(p=>p===f||(p.endsWith('/')&&f.startsWith(p)))),'Empty or out-of-scope diff')
  if(android(t.dir)||android(integration))check(builtAt(t.build,sha),'Missing build for current revision')
  const evidence=profile.reports.map(role=>read(t.id+'-'+role+'.md'))
  check(evidence.every(e=>e.startsWith(sha+' PASS ')&&e.slice(sha.length+6).trim()),'Missing evidence for current commit')
  const record={task:t.id,sha,target:r.tip,plan,evidence:hash(evidence),files}
  if(cmd==='submit'){
   if(hash(t.submission??null)===hash(record))return record
   t.submission=record;return save(record)
  }
  check(cmd==='merge'&&hash(t.submission??null)===hash(record),'Submit current revision first')
  approve(record)
  t.merged=sha
  if(r.tasks.every(x=>x.merged))r.state='WAIT_INTEGRATION_TEST'
  return perform(db,repo,id,{kind:'merge',command:cmd,task:t.id,next:r,branch,dir:integration,sha,target:r.tip})
 }finally{db.close()}
}
