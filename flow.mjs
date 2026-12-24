import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const [cmd,id,stage,note,rev]=process.argv.slice(2)
function check(ok,msg){if(!ok)throw Error(msg)}
check(/^[A-Z][A-Z0-9-]{1,39}$/.test(id||''),'需求编号无效')
const graph={
 pm:['pm','','PRD.md'],approval:['human','pm','decisions.md'],
 estimate:['lead','approval','estimate.md'],cases:['qa','estimate','cases.md'],
 tech:['tl','estimate','tech.md contract.json'],plan:['lead','cases tech','schedule.md'],
 red:['fe','plan','red.md'],mock:['qa','plan','fixtures.json'],
 design:['ui','plan','design.md'],logic:['fe','red mock','logic.md'],
 integration:['fe','logic design','integration.md'],review:['tl','integration','review.md'],
 verify:['qa','review','verify.md'],real:['fe','verify','real.md'],
 regression:['qa','real','regression.md'],delivery:['lead','regression','release.md']}
const privateMode=fs.existsSync('project.local.json') || fs.existsSync('rules.local.md') || fs.existsSync('index.local.json')
if(privateMode){
 const {verify}=await import('./project.mjs')
 verify(process.cwd())
 check(!['red','mock','design','logic','integration','review','verify','real','regression','delivery'].includes(stage)||['new','change'].includes(cmd),'本工作区仅供分析')
 for(const d of ['tasks','tasks/'+id])if(fs.existsSync(d))check(!fs.lstatSync(d).isSymbolicLink(),'禁止重定向任务目录')
}
const root='tasks/'+id,path=root+'/state.json',keys=Object.keys(graph)
const words=x=>x.split(' ').filter(Boolean)
fs.mkdirSync('tasks',{recursive:true})
if(cmd==='new'){check(stage?.trim(),'缺少需求');fs.mkdirSync(root)}
let s=cmd==='new'?{version:0,events:[]}:JSON.parse(fs.readFileSync(path))
const ready=k=>!s.done[k]&&!s.blocked[k]&&words(graph[k][1]).every(d=>s.done[d])
const dir=()=>root+'/v'+s.version+'/'
if(cmd==='new'||cmd==='change'){
 check(stage?.trim(),'请输入完整新需求')
 s.version++;s.done={};s.blocked={};s.retries={}
 fs.mkdirSync(dir());fs.writeFileSync(dir()+'requirement.md',stage)
}else if(cmd!=='status'){
 check(keys.includes(stage)&&note?.trim()&&Number(rev)===s.version,'阶段、证据或版本错误')
 if(cmd==='done'||cmd==='approve'){
  check(ready(stage)&&((stage==='approval')===(cmd==='approve')),'依赖未完成或缺人工确认')
  if(cmd==='approve')fs.writeFileSync(dir()+'decisions.md',note)
  for(const file of words(graph[stage][2])){
   const val=fs.readFileSync(dir()+file,'utf8').trim()
   check(val.length>0,'空产物')
   if(file.endsWith('.json'))check(Object.keys(JSON.parse(val)).length,'空数据')
  }
  s.done[stage]=note
 }else if(cmd==='block'){check(ready(stage),'不可阻塞');s.blocked[stage]=note}
 else if(cmd==='resume'){check(s.blocked[stage],'未阻塞');delete s.blocked[stage];s.retries[stage]=0}
 else if(cmd==='retry'){
  check(stage!=='approval'&&(s.done[stage]||ready(stage)),'不可重试')
  const affected=new Set([stage])
  for(const k of keys)if(words(graph[k][1]).some(d=>affected.has(d)))affected.add(k)
  const archive=dir()+'history/'+s.events.length+'-'+stage+'/'
  for(const k of affected){
   for(const f of words(graph[k][2])){
    if(!fs.existsSync(dir()+f))continue
    fs.mkdirSync(archive,{recursive:true})
    fs.renameSync(dir()+f,archive+f)
   }
  }
  for(const k of affected){delete s.done[k];delete s.blocked[k]}
  s.retries[stage]=(s.retries[stage]||0)+1
  if(s.retries[stage]>3)s.blocked[stage]='三次修复后仍失败，需人工处理 '+note
 }else throw Error('未知命令')
}
if(cmd!=='status'){
 s.events.push({time:new Date().toISOString(),version:s.version,cmd,stage:keys.includes(stage)?stage:undefined,note})
 fs.writeFileSync(path+'.tmp',JSON.stringify(s,null,2));fs.renameSync(path+'.tmp',path)
}
console.log(JSON.stringify({dir:dir(),version:s.version,done:Object.keys(s.done),blocked:s.blocked,ready:keys.filter(k=>ready(k)&&(!privateMode||keys.indexOf(k)<=keys.indexOf("plan"))).map(k=>[k,...graph[k]]),analysisComplete:privateMode&&!!s.done.plan,complete:!!s.done.delivery},null,2))
