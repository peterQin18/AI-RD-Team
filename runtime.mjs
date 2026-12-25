import fs from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {spawnSync} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {createHash} from 'node:crypto'
import {fileURLToPath} from 'node:url'

const source=dirname(fileURLToPath(import.meta.url))
const files=['team.mjs','workflow.mjs','runtime.mjs','recovery.mjs','scheduler.mjs','TEAM.md','CLAUDE.md','roles/v12','templates','.agents/skills','.claude/skills']
export function install(root,upgrade=false){
 if(upgrade){
  if(root===source||!fs.existsSync(join(root,'repo.json'))||!fs.existsSync(join(root,'.gitignore'))||!fs.existsSync(join(root,'trees'))||fs.existsSync(join(root,'.git')))throw Error('Expected separate V1.2 workspace')
  const backup=join(root,'backup-'+Date.now())
  fs.mkdirSync(backup)
  for(const f of [...files,'AGENTS.md'])if(fs.existsSync(join(root,f)))fs.cpSync(join(root,f),join(backup,f),{recursive:true})
 }
 for(const f of files)fs.cpSync(join(source,f),join(root,f),{recursive:true})
 fs.copyFileSync(join(source,'TEAM.md'),join(root,'AGENTS.md'))
 return root
}
export function android(dir){
 return ['settings.gradle','settings.gradle.kts'].some(f=>fs.existsSync(join(dir,f)))
}
export function environment(dir){
 const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT
 return {node:process.version,git:spawnSync('git',['--version']).status===0,java:spawnSync('java',['-version']).status===0,
 sdk:!!sdk&&fs.existsSync(sdk),adb:spawnSync('adb',['version']).status===0,
 gradle:android(dir),wrapper:fs.existsSync(join(dir,process.platform==='win32'?'gradlew.bat':'gradlew')),
 rules:fs.existsSync(join(dir,'AGENTS.md'))}
}
export function setup(dir){
 const sdk=process.env.ANDROID_HOME||process.env.ANDROID_SDK_ROOT
 if(android(dir)&&sdk&&fs.existsSync(sdk)&&!fs.existsSync(join(dir,'local.properties'))){
  if(spawnSync('git',['check-ignore','-q','local.properties'],{cwd:dir}).status===0)
   fs.writeFileSync(join(dir,'local.properties'),'sdk.dir='+resolve(sdk).replaceAll('\\','/')+'\n',{flag:'wx',mode:0o600})
 }
}
export function lock(root,name,fn){
 const resource=createHash('sha256').update(name).digest('hex').slice(0,16)
 // Keep the old preview lock intact if an older tool is still running.
 if(fs.existsSync(join(root,'.lock-'+resource)))throw Error('Inspect legacy resource lock before upgrading')
 const db=new DatabaseSync(join(root,'.resource-'+resource+'.sqlite'))
 try{
  try{db.exec('BEGIN IMMEDIATE')}catch(error){
   if(error.errcode===5)throw Object.assign(new Error('Resource busy'),{code:'RESOURCE_BUSY'})
   throw error
  }
  return fn()
 }finally{db.close()}
}
function runGradle(root,dir,args){
 return lock(root,'gradle',()=>{
  setup(dir)
  const win=process.platform==='win32'
  const result=spawnSync(win?'cmd.exe':'./gradlew',win?['/d','/c','gradlew.bat',...args]:args,
   {cwd:dir,stdio:['ignore','inherit','inherit'],timeout:1800000})
  if(result.error||result.status!==0)throw Error('Gradle failed or timed out')
 })
}
export function build(root,dir,sha,tasks){
 const args=(tasks||'test').split(',')
 if(!args.every(x=>/^:?[a-zA-Z0-9_][a-zA-Z0-9_:.-]*$/.test(x)))throw Error('Invalid Gradle task')
 // The child owns the lock until Gradle exits even if the watcher disappears.
 const result=spawnSync(process.execPath,[fileURLToPath(import.meta.url),'gradle',root,dir,...args],{stdio:['ignore','inherit','inherit']})
 if(result.status===75)throw Object.assign(new Error('Another Gradle build is running'),{code:'RESOURCE_BUSY'})
 if(result.error||result.status!==0)throw Error('Gradle failed or timed out')
 return {sha,tasks:args,exit:0,time:new Date().toISOString()}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)&&process.argv[2]==='gradle'){
 const [root,dir,...tasks]=process.argv.slice(3)
 try{runGradle(root,dir,tasks)}catch(error){console.error(error.message);process.exitCode=error.code==='RESOURCE_BUSY'?75:1}
}

export function coverage(baseline,cases){
 const ids=[...baseline.matchAll(/^- (R\d+)\s+/gm)].map(m=>m[1])
 const map=Object.fromEntries(ids.map(id=>[id,[]]))
 if(!ids.length||ids.length!==Object.keys(map).length)throw Error('Missing or repeated requirement IDs')
 const seen=new Set()
 for(const line of cases.split(/\r?\n/)){
  if(!/^\s*\|\s*TC/i.test(line))continue
  const [,tc,id]=line.split('|').map(cell=>cell.trim())
  if(!/^TC\d+$/.test(tc)||!Object.hasOwn(map,id)||seen.has(tc))throw Error('Invalid case reference')
  seen.add(tc);map[id].push(tc)
 }
 if(ids.some(id=>!map[id].length))throw Error('Uncovered requirement')
 return map
}
