// One tick derives the next actions from current request state. Job receipts
// survive watcher restarts. Independent watchers share the same claim table.
import fs from 'node:fs'
import {join,isAbsolute} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {spawn,execFileSync} from 'node:child_process'
import {setTimeout as delay} from 'node:timers/promises'
import {execute} from './workflow.mjs'
import {owner,alive} from './recovery.mjs'
import {android} from './runtime.mjs'

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const git=(cwd,...args)=>execFileSync('git',['--no-optional-locks',...args],{cwd,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trimEnd()
const exists=file=>fs.existsSync(file)&&fs.lstatSync(file).isFile()&&fs.statSync(file).size>0
function jobStore(root,fn){
 const db=new DatabaseSync(join(root,'team.sqlite'))
 try{
  db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS jobs(key TEXT PRIMARY KEY,id TEXT,role TEXT,status TEXT,owner TEXT,detail TEXT); BEGIN IMMEDIATE')
  db.exec("CREATE TABLE IF NOT EXISTS job_events(key TEXT, time TEXT, status TEXT, detail TEXT)")
  for(const job of db.prepare("SELECT key,owner FROM jobs WHERE status='running'").all()){
   if(!alive(JSON.parse(job.owner))){
    db.prepare("UPDATE jobs SET status='interrupted',detail='Inspect artifacts and worker before retry' WHERE key=?").run(job.key)
    event(db,job.key,'interrupted','Owner process exited')
   }
  }
  const result=fn(db)
  db.exec('COMMIT')
  return result
 }finally{db.close()}
}
function event(db,key,status,detail=''){
 db.prepare('INSERT INTO job_events VALUES(?,?,?,?)').run(key,new Date().toISOString(),status,detail)
}
function fingerprint(dir,files){
 return files.filter(f=>exists(join(dir,f))).map(f=>[f,hash(fs.readFileSync(join(dir,f),'utf8'))])
}
function nextActions(root,r,gradle){
 const doc=join(root,'requests',r.id)
 const repo=JSON.parse(fs.readFileSync(join(root,'repo.json'),'utf8'))
 const actions=[]
 function role(name,outputs,{cwd=doc,task='',sha=r.base,inputs=[],stage=r.state}={}){
  const job={request:r.id,mode:r.mode,role:name,stage,task,sha,base:r.base,plan:r.plan,branch:r.branch,repo,cwd,
   documents:doc,rules:join(root,'roles','v12',name+'.md'),guide:join(root,'TEAM.md'),inputs,outputs}
  job.key=hash([r.id,stage,name,task,sha,r.plan,r.tasks.find(t=>t.id===task)?.retries??0,fingerprint(doc,inputs)])
  actions.push({type:'role',job})
 }
 const need=files=>files.filter(f=>!exists(join(doc,f)))
 if(r.state==='REVIEW'||r.state==='PLANNING'){
  const review=r.state==='REVIEW'
  const required=review?r.profile.requirements:r.profile.planning
  const missing=need(required)
  if(!missing.length)return [{type:'approval',command:review?'confirm':'develop'}]
  const inputs=review?['original.md']:r.profile.requirements
  const departments={pm:['review.md','baseline.md'],tl:['current-state.md','tech.md','risks.md','diagnosis.md'],ui:['design-review.md'],qa:['cases.md']}
  for(const [name,files] of Object.entries(departments)){
   const outputs=files.filter(f=>missing.includes(f))
   if(outputs.length)role(name,outputs,{inputs})
  }
  if(!actions.length){
   const upstream=required.filter(file=>Object.values(departments).some(files=>files.includes(file)))
   role('lead',missing,{inputs:[...new Set([...inputs,...upstream])]})
  }
  return actions
 }
 const integration=join(root,'trees',r.id,'integration')
 function checkBuild(dir,sha,proof,task){
  if(!android(dir)||proof?.sha===sha&&proof.exit===0)return true
  if(proof?.commit===sha&&['running','failed','interrupted'].includes(proof.state))actions.push({type:'build-'+proof.state,task})
  else actions.push({type:'build',task,command:gradle})
  return false
 }
 if(r.state==='WAIT_INTEGRATION_TEST'){
  if(checkBuild(integration,r.tip,r.build,'integration')){
   if(!exists(join(doc,'release.md')))role('qa',['release.md'],{cwd:integration,sha:r.tip,inputs:r.profile.planning})
   else actions.push({type:'approval',command:'finish'})
  }
  return actions
 }
 if(r.state!=='DEVELOPING')return [{type:'state',state:r.state}]
 for(const task of r.tasks.filter(t=>t.dir&&!t.merged)){
  const sha=git(task.dir,'rev-parse','HEAD')
  if(git(task.dir,'symbolic-ref','HEAD')!=='refs/heads/rd/'+r.id+'/task-'+task.id)throw Error('Unexpected task branch')
  if(git(task.dir,'status','--porcelain')){actions.push({type:'uncommitted',task:task.id});continue}
  const inputs=[...r.profile.requirements,...r.profile.planning]
  const context={cwd:task.dir,task:task.id,sha,inputs}
  if(sha===task.base){role('fe',[],{...context,stage:'implement'});continue}
  if(!checkBuild(task.dir,sha,task.build,task.id))continue
  let ready=true
  for(const suffix of r.profile.reports){
   const file=task.id+'-'+suffix+'.md'
   const report=exists(join(doc,file))?fs.readFileSync(join(doc,file),'utf8'):''
   if(report.startsWith(sha+' PASS ')&&report.slice(sha.length+6).trim())continue
   ready=false
   if(report.startsWith(sha+' BLOCKED'))actions.push({type:'review-blocked',task:task.id,file})
   else role(suffix==='review'?'reviewer':suffix,[file],{...context,stage:'verification'})
  }
  if(ready)actions.push({type:'submit',task:task.id})
 }
 return actions
}

function launch(root,job,worker){
 const jobOwner=owner()
 const claimed=jobStore(root,db=>{
  const existing=db.prepare('SELECT status,detail FROM jobs WHERE key=?').get(job.key)
  if(existing)return {launch:false,...existing}
  if(db.prepare("SELECT count(*) AS n FROM jobs WHERE status='running'").get().n>=3)return {launch:false,status:'queued'}
  db.prepare('INSERT INTO jobs VALUES(?,?,?,?,?,?)').run(job.key,job.request,job.role,'running',JSON.stringify(jobOwner),'')
  event(db,job.key,'running')
  return {launch:true}
 })
 if(!claimed.launch)return Promise.resolve(claimed)
 // A named local adapter receives the complete restricted work order on stdin.
 const native=worker==='codex'
 let command=native?'codex':process.execPath
 const prefix=[]
 if(native&&process.platform==='win32'){
  // npm commonly installs a cmd shim. Invoke its JS entry point directly.
  const paths=(process.env.PATH||'').split(';')
  const binary=paths.map(dir=>join(dir,'codex.exe')).find(exists)
  const script=paths.map(dir=>join(dir,'node_modules','@openai','codex','bin','codex.js')).find(exists)
  if(binary)command=binary
  else if(script){command=process.execPath;prefix.push(script)}
 }
 const args=native?[...prefix,'exec','--sandbox','workspace-write','--skip-git-repo-check','--cd',job.cwd,'--add-dir',job.documents,'-']:[worker]
 const input=native?'Read the guide and role file. Perform only this work order, respecting the approved scopes. Only the implement stage may edit or locally commit task source. Other roles may write only the listed reports. Return real evidence. Leave all approvals, merges, pushes and task database updates to the workflow. For a verification report use the exact SHA followed by PASS with evidence or BLOCKED with the reason.\n'+JSON.stringify(job):JSON.stringify(job)
 return new Promise(resolve=>{
  const child=spawn(command,args,{cwd:job.cwd,stdio:['pipe','ignore','ignore'],windowsHide:true})
  child.stdin.on('error',()=>{})
  child.stdin.end(input)
  let finished=false
  function finish(status,detail){
   if(finished)return
   finished=true
   try{
    jobStore(root,db=>{
     db.prepare('UPDATE jobs SET status=?,detail=? WHERE key=?').run(status,detail,job.key)
     event(db,job.key,status,detail)
    })
    resolve({status,detail})
   }catch(error){resolve({status:'error',detail:error.message})}
  }
  child.on('error',error=>finish('failed',error.message))
  child.on('close',(code,signal)=>finish(code===0?'returned':'failed','Worker '+(signal||'exit '+code)))
 })
}

export function retryJob(root,id,key){
 execute(root,['status',id]) // honor session binding
 return jobStore(root,db=>{
  const result=db.prepare("DELETE FROM jobs WHERE id=? AND key=? AND status IN ('interrupted','failed','returned')").run(id,key)
  if(!result.changes)throw Error('Inspect the job and wait for the owner to stop before retrying')
  event(db,key,'retry','Operator requested retry')
  return 'ready for next tick'
 })
}
export function jobs(root,id,history=false){
 if(id)execute(root,['status',id])
 return jobStore(root,db=>{
  const rows=id?db.prepare('SELECT key,id,role,status,detail FROM jobs WHERE id=?').all(id):
   db.prepare('SELECT key,id,role,status,detail FROM jobs').all()
  if(history)for(const row of rows)row.events=db.prepare('SELECT time,status,detail FROM job_events WHERE key=? ORDER BY rowid').all(row.key)
  return rows
 })
}

export async function tick(root,{id,worker,gradle='test',background}={}){
 if(worker&&worker!=='codex'&&(!isAbsolute(worker)||!exists(worker)))throw Error('Expected codex or an absolute path to an installed Node adapter')
 if(process.env.RD_SESSION&&!id)throw Error('Supply request ID for this bound session')
 const rows=id?[{id}]:execute(root,['list'])
 const output=[],running=[]
 for(const row of rows){
  try{
   const run=(cmd,...args)=>execute(root,[cmd,row.id,...args])
   const recovered=run('recover')
   const state=run('status')
   if(state.pending||state.moved){output.push({id:row.id,state:state.pending?'recovery pending':'target moved'});continue}
   const outstanding=jobs(root,row.id).filter(job=>job.status==='running'||job.status==='interrupted')
   if(outstanding.length){output.push({id:row.id,state:state.state,workers:outstanding});continue}
   if(state.state==='DEVELOPING')run('dispatch')
   const current=run('status')
   const actions=nextActions(root,current,gradle)
   for(const action of actions){
    if(action.type==='build'){
     // Do not replace a build started by another process since inspection.
     run('auto-build',action.task,action.command)
    }else if(action.type==='submit'){
     const record=run('submit',action.task)
     action.type='approval';action.command='merge';action.sha=record.sha
    }else if(action.type==='role'&&worker){
     const result=launch(root,action.job,worker).then(receipt=>{action.worker=receipt})
     if(background){background.add(result);result.finally(()=>background.delete(result))}
     else running.push(result)
    }
   }
   output.push({id:row.id,state:current.state,recovery:typeof recovered==='string'?recovered:'reconciled',actions})
  }catch(error){output.push({id:row.id,error:error.message})}
 }
 await Promise.all(running)
 return output
}
export async function schedulerCLI(root,args){
 const [cmd,...tokens]=args
 if(cmd==='jobs')return jobs(root,tokens[0],true)
 if(cmd==='retry-job')return retryJob(root,...tokens)
 const options={}
 let interval=5
 for(let i=0;i<tokens.length;i++){
  const token=tokens[i]
  if(token==='--interval'){interval=Number(tokens[++i]);if(!(interval>=1&&interval<=3600))throw Error('Interval must be 1 to 3600 seconds')}
  else if(token==='--worker'||token==='--gradle'){const value=tokens[++i];if(!value)throw Error('Missing option value');options[token.slice(2)]=value}
  else if(!options.id&&!token.startsWith('-'))options.id=token
  else throw Error('Unexpected argument '+token)
 }
 if(cmd==='tick')return tick(root,options)
 options.background=new Set()
 let stopped=false,last
 const stop=()=>{stopped=true}
 process.on('SIGINT',stop);process.on('SIGTERM',stop)
 try{
  do{
   const snapshot=JSON.stringify(await tick(root,options))
   if(snapshot!==last){console.log(snapshot);last=snapshot}
   for(let i=0;!stopped&&i<interval;i++)await delay(1000)
  }while(!stopped)
 }finally{process.off('SIGINT',stop);process.off('SIGTERM',stop)}
 await Promise.allSettled(options.background)
 return 'watch stopped'
}
