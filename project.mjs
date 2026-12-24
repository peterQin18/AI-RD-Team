import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
const base=fileURLToPath(new URL('.',import.meta.url))
const config='project.local.json'
function check(ok,msg){if(!ok)throw Error(msg)}
function git(repo,...args){
  const bin=process.platform==='darwin'&&fs.existsSync('/Library/Developer/CommandLineTools/usr/bin/git')?'/Library/Developer/CommandLineTools/usr/bin/git':'git'
  return execFileSync(bin,['--no-optional-locks','-C',repo,...args],{encoding:'utf8',maxBuffer:16e6}).trimEnd()
}
function outside(dir,repo,checking=false){
  for(let p=dir;;p=path.dirname(p)){
    check(p!==repo&&(checking||p!==path.resolve(base)),'不能放在公司工程或工具仓库内')
    if(path.dirname(p)===p)break
  }
}
export function verify(dir){
  const c=JSON.parse(fs.readFileSync(path.join(dir,config),'utf8'))
  outside(fs.realpathSync(dir),c.repo,true)
  check(fs.realpathSync(git(dir,'rev-parse','--show-toplevel'))===fs.realpathSync(dir)&&!git(dir,'remote')&&!git(dir,'ls-files')&&git(dir,'check-ignore','tasks/probe')==='tasks/probe','私有目录隔离失效')
  check(git(c.repo,'rev-parse','--verify','refs/heads/'+c.branch)===c.sha,'目标分支发生变化，需要重新评审快照')
  return c
}
function main(){
 const [cmd,destination,source,branch]=process.argv.slice(2)
 check(destination,'用法: node project.mjs init 外部新目录 工程根目录 分支，或 check 外部目录')
 if(cmd==='check'){console.log(verify(destination));return}
 check(cmd==='init'&&source&&branch,'缺少参数')
 check(!fs.existsSync(path.join(base,config)),'请从通用工具目录初始化')
 const repo=fs.realpathSync(source)
 check(fs.realpathSync(git(repo,'rev-parse','--show-toplevel'))===repo,'请输入工程根目录')
 git(repo,'check-ref-format','refs/heads/'+branch)
 const sha=git(repo,'rev-parse','--verify','refs/heads/'+branch)
 const current=git(repo,'rev-parse','--abbrev-ref','HEAD')
 const files=git(repo,'ls-tree','-r','--name-only','-z',sha).split('\0').filter(Boolean)
 const read=f=>git(repo,'show',sha+':'+f)
 const settings=files.find(f=>/^settings\.gradle(\.kts)?$/.test(f))
 check(settings&&files.includes('AGENTS.md'),'需要 Android Gradle 工程及根 AGENTS.md')
 const modules=[...new Set([...read(settings).matchAll(/["'](:[\w:-]+)["']/g)].map(m=>m[1]))]
 const skills=files.filter(f=>/^(tools|\.dsh|\.agents|\.claude)\/skills\/.+\/SKILL.md$/.test(f))
 const changes=files.filter(f=>/^openspec\/changes\/[^/]+\/proposal.md$/.test(f))
 const dir=path.resolve(destination)
 check(!fs.existsSync(dir),'请选择不存在的新目录，禁止覆盖已有工作区')
 outside(fs.realpathSync(path.dirname(dir)),repo)
 fs.mkdirSync(dir,{mode:0o700})
 git(dir,'init','-q')
 const write=(f,v)=>fs.writeFileSync(path.join(dir,f),v,{flag:'wx',mode:0o600})
 for(const f of ['flow.mjs','project.mjs','audit.mjs','AGENTS.md','roles','.agents/skills/rd-team/SKILL.md']){
   fs.cpSync(path.join(base,f),path.join(dir,f),{recursive:true})
 }
 write('.gitignore','*\n')
 check(!git(dir,'remote')&&git(dir,'check-ignore','tasks/probe')==='tasks/probe','隔离失败')
 write(config,JSON.stringify({repo,branch,sha,currentAtInit:current,mode:'analysis-only'},null,2))
 write('rules.local.md',read('AGENTS.md'))
 write('index.local.json',JSON.stringify({sha,modules,skills,changes,docs:files.filter(f=>f.startsWith('docs/')&&f.endsWith('.md')),tests:files.filter(f=>f.includes('/src/test/'))},null,2))
 fs.appendFileSync(path.join(dir,'AGENTS.md'),'\n本工作区仅做只读分析。先运行 node project.mjs check . ，读取 rules.local.md 与 index.local.json。继承目标分支开发约束。仅从指定 SHA 读取已批准的资料，禁止从当前检出目录推断分支。不得执行公司脚本、上传公司材料或更改工程。未确认模型允许处理资料前只用虚构示例。禁止提交推送。\n')
 console.log({sha,current,branch,modules,skills:skills.length,changes,dir})
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))main()
