// Git and the task database cannot share a transaction. Persist an operation
// intent before touching Git, then reconcile the actual worktree after a crash.
import fs from 'node:fs'
import {hostname} from 'node:os'
import {join,resolve} from 'node:path'
import {execFileSync,spawnSync} from 'node:child_process'
import {randomUUID} from 'node:crypto'

const git=(dir,...args)=>execFileSync('git',['--no-optional-locks','-C',dir,...args],{encoding:'utf8',stdio:['ignore','pipe','pipe']}).trimEnd()
const requireState=(ok,message)=>{if(!ok)throw Error(message)}
export function alive(owner){
 if(!owner||owner.host!==hostname())return true
 try{process.kill(owner.pid,0);return true}catch(error){return error.code!=='ESRCH'}
}
export const owner=()=>({pid:process.pid,host:hostname()})
function refExists(repo,ref){
 const result=spawnSync('git',['-C',repo,'show-ref','--verify','--quiet',ref])
 if(result.status===1)return false
 requireState(result.status===0,'Cannot inspect Git reference')
 return true
}
function checkTree(repo,d,branch){
 requireState(fs.realpathSync(git(d,'rev-parse','--show-toplevel'))===fs.realpathSync(d),'Unexpected worktree root')
 const common=p=>fs.realpathSync(resolve(p,git(p,'rev-parse','--git-common-dir')))
 requireState(common(repo)===common(d)&&git(d,'symbolic-ref','HEAD')==='refs/heads/'+branch,'Unexpected worktree or branch')
}
function removeArchived(repo,dirs){
 for(const [d,sha,branch] of dirs){
  requireState(git(repo,'rev-parse','refs/heads/'+branch)===sha,'Archive branch changed')
  if(!fs.existsSync(d))continue
  checkTree(repo,d,branch)
  requireState(!git(d,'status','--porcelain','--ignored'),'Preserve modified or ignored files before archive')
 }
 for(const [d] of dirs)if(fs.existsSync(d))git(repo,'worktree','remove',d)
}
function moveReports(items){
 for(const [from,to] of items){
  requireState(!(fs.existsSync(from)&&fs.existsSync(to)),'Retry report destination is occupied')
  if(fs.existsSync(from))fs.renameSync(from,to)
 }
}
function apply(repo,op,recovering){
 if(op.kind==='request'){
  fs.mkdirSync(op.dir,{recursive:true})
  const file=join(op.dir,'original.md')
  if(!fs.existsSync(file))fs.writeFileSync(file,op.text,{flag:'wx',mode:0o600})
  else requireState(fs.readFileSync(file,'utf8')===op.text,'Request text changed during interrupted creation')
  return
 }
 if(op.kind==='archive'){removeArchived(repo,op.dirs);return}
 if(op.kind==='retry'){moveReports(op.items);return}
 if(op.kind==='create'){
  const present=refExists(repo,'refs/heads/'+op.branch)
  if(!recovering){
   requireState(!present&&!fs.existsSync(op.dir),'Task branch or worktree path already exists')
   git(repo,'worktree','add','-b',op.branch,op.dir,op.sha)
  }else if(!present&&!fs.existsSync(op.dir)){
   return 'unapplied'
  }else if(present&&!fs.existsSync(op.dir)){
   requireState(git(repo,'rev-parse',op.branch)===op.sha,'Task branch changed during interruption')
   git(repo,'worktree','add',op.dir,op.branch)
  }
  checkTree(repo,op.dir,op.branch)
  requireState(git(op.dir,'rev-parse','HEAD')===op.sha,'Worktree advanced during creation. Inspect it before recovery')
  return
 }
 if(op.kind==='merge'){
  checkTree(repo,op.dir,op.branch)
  if(!recovering){
   requireState(git(op.dir,'rev-parse','HEAD')===op.target,'Integration moved')
   execFileSync('git',['-C',op.dir,'merge','--no-ff','--no-edit',op.sha],{
    env:{...process.env,GIT_REFLOG_ACTION:'rd-team-'+op.nonce},stdio:'pipe'})
  }
  const head=git(op.dir,'rev-parse','HEAD')
  const mergeHead=resolve(op.dir,git(op.dir,'rev-parse','--git-path','MERGE_HEAD'))
  requireState(!fs.existsSync(mergeHead),'Merge conflict. Preserve edits and resolve or abort the merge in the integration worktree')
  if(head===op.target)return 'unapplied'
  requireState(git(op.dir,'show','-s','--format=%P',head)===op.target+' '+op.sha &&
   git(op.dir,'reflog','show','--format=%gs','-1','HEAD').startsWith('rd-team-'+op.nonce),'Unexpected merge result. Inspect integration history')
  op.next.tip=head
  return
 }
 throw Error('Unknown recovery operation')
}
export function journalTable(db){
 db.exec('CREATE TABLE IF NOT EXISTS pending(id TEXT PRIMARY KEY, data TEXT NOT NULL)')
}
export function pending(db,id){
 const row=db.prepare('SELECT data FROM pending WHERE id=?').get(id)
 return row&&JSON.parse(row.data)
}
function settle(db,repo,id,op,recovering){
 try{
  const result=apply(repo,op,recovering)
  if(result!=='unapplied'){
   ;(op.next.history??=[]).push({cmd:op.command,task:op.task,time:new Date().toISOString(),recovered:recovering})
   db.prepare('UPDATE requests SET data=? WHERE id=?').run(JSON.stringify(op.next),id)
  }
  db.prepare('DELETE FROM pending WHERE id=?').run(id)
  db.exec('COMMIT')
  return result==='unapplied'?'unapplied':op.next
 }catch(error){
  op.owner=null
  db.prepare('UPDATE pending SET data=? WHERE id=?').run(JSON.stringify(op),id)
  db.exec('COMMIT')
  throw error
 }
}
export function perform(db,repo,id,spec){
 if(spec.kind==='create')requireState(!refExists(repo,'refs/heads/'+spec.branch)&&!fs.existsSync(spec.dir),'Task branch or worktree path already exists')
 if(spec.kind==='archive'){
  // Fail before persisting cleanup authority if there are any local files.
  for(const [d] of spec.dirs)if(fs.existsSync(d))requireState(!git(d,'status','--porcelain','--ignored'),'Preserve modified or ignored files before archive')
 }
 const op={...spec,nonce:randomUUID(),owner:owner()}
 db.prepare('INSERT INTO pending VALUES(?,?)').run(id,JSON.stringify(op))
 db.exec('COMMIT; BEGIN IMMEDIATE')
 return settle(db,repo,id,op,false)
}
export function recover(db,repo,id,op){
 if(op.owner&&alive(op.owner))return 'operation active'
 return settle(db,repo,id,op,true)
}
