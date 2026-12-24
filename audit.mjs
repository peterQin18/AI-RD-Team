import fs from 'node:fs'
import {verify} from './project.mjs'
import {resolve,join} from 'node:path'
const [root,id]=process.argv.slice(2)
if(!/^[A-Z][A-Z0-9-]{1,39}$/.test(id||''))throw Error('编号无效')
const config=verify(root)
const task=resolve(root,'tasks',id)
const state=JSON.parse(fs.readFileSync(join(task,'state.json')))
const dir=join(task,'v'+state.version)
if(!state.done.pm||fs.realpathSync(dir)!==dir)throw Error('需要当前版本的需求分析和独立目录')
const read=f=>fs.readFileSync(join(dir,f),'utf8').trim()
const requirements=[...read('PRD.md').matchAll(/^- ([RQ]\d+) /gm)].map(m=>m[1])
const cases=read('cases.md').split('\n').filter(l=>l.startsWith('|TC')).map(l=>l.split('|'))
const tech=read('tech.md')
if(!requirements.length||new Set(requirements).size!==requirements.length||new Set(cases.map(row=>row[1])).size!==cases.length||!Object.keys(JSON.parse(read('contract.json'))).length||!tech)throw Error('检查需求编号、用例编号、技术评审和接口草案')
for(const row of cases)if(!requirements.includes(row[2])||row.length<8||row.slice(1,7).some(x=>!x.trim()))throw Error('用例不完整 '+row[1])
const coverage=requirements.map(r=>{
 const ids=cases.filter(row=>row[2]===r).map(row=>row[1])
 if(!ids.length)throw Error('缺少用例 '+r)
 return '- '+r+' → '+ids.join('、')
})
const out=['# 只读预审记录',config.branch+' @ '+config.sha,'仅检查文档结构和用例关联。未执行用例，未批准开发。',...coverage,'[需求](PRD.md) · [用例](cases.md) · [技术评审](tech.md) · [接口草案](contract.json)'].join('\n\n')
fs.writeFileSync(join(dir,'audit.md'),out)
console.log(out)
