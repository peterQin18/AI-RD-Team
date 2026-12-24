import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {verify} from './project.mjs'
test('独立项目、快照、只读边界和变化检测',t=>{
 const tmp=fs.mkdtempSync(join(tmpdir(),'team-'))
 t.after(()=>fs.rmSync(tmp,{recursive:true,force:true}))
 const src=join(tmp,'sample'),out=join(tmp,'review')
 fs.mkdirSync(src)
 const git=(...args)=>execFileSync('git',['-C',src,...args],{encoding:'utf8'}).trim()
 git('init','-q')
 git('symbolic-ref','HEAD','refs/heads/demo')
 fs.writeFileSync(join(src,'settings.gradle'),"include ':app'\nproject(':app')")
 fs.writeFileSync(join(src,'AGENTS.md'),'sample')
 git('add','AGENTS.md','settings.gradle')
 const commit=()=>git('-c','user.name=Test','-c','user.email=test@example.invalid','commit','--allow-empty','-qm','fixture')
 commit()
 fs.writeFileSync(join(src,'AGENTS.md'),'dirty')
 const init=d=>execFileSync(process.execPath,['project.mjs','init',d,src,'demo'],{stdio:'pipe'})
 assert.throws(()=>init(join(src,'review')))
 init(out)
 assert.throws(()=>init(out))
 assert.equal(fs.readFileSync(join(out,'rules.local.md'),'utf8'),'sample')
 assert.deepEqual(JSON.parse(fs.readFileSync(join(out,'index.local.json'))).modules,[':app'])
 assert.equal(verify(out).sha,git('rev-parse','HEAD'))
 const flow=(...args)=>execFileSync(process.execPath,['flow.mjs',...args],{cwd:out,stdio:'pipe'})
 flow('new','TEST-1','sample')
 assert.throws(()=>flow('done','TEST-1','red','test','1'),/仅供分析/)
 commit()
 assert.throws(()=>verify(out),/发生变化/)
})
