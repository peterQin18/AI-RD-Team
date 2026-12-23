import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,copyFileSync,writeFileSync,rmSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

test('审批、并行依赖、选择性重试、归档、版本隔离', t => {
  const cwd=mkdtempSync(join(tmpdir(),'rd-team-'))
  t.after(()=>rmSync(cwd,{recursive:true,force:true}))
  copyFileSync(new URL('./flow.mjs',import.meta.url),join(cwd,'flow.mjs'))
  function run(cmd,stage,reject=false){
    const r=spawnSync(process.execPath,['flow.mjs',cmd,'TEST-001',stage,'test','1'],{cwd,encoding:'utf8'})
    if(reject){assert.equal(r.status,1);return}
    assert.equal(r.status,0,r.stderr)
    return JSON.parse(r.stdout)
  }
  let s=run('new','模拟需求')
  run('done','pm',true)
  for(const k of 'pm approval estimate cases tech plan red mock logic design integration review verify real regression delivery'.split(' ')){
    if(k==='approval'){
      run('done',k,true)
      run('done','estimate',true)
      s=run('approve',k)
      continue
    }
    if(k==='red')assert.deepEqual(s.ready.map(x=>x[0]),['red','mock','design'])
    if(k==='design')run('done','integration',true)
    for(const file of s.ready.find(x=>x[0]===k)[3].split(' ')){
      writeFileSync(join(cwd,s.dir,file),'{"fixture":true}')
    }
    s=run('done',k)
  }
  assert.ok(s.complete)
  s=run('retry','design')
  assert.ok(s.done.includes('logic')&&!s.done.includes('integration'))
  assert.ok(existsSync(join(cwd,s.dir,'history/17-design/design.md')))
  run('done','design',true)
  for(let i=0;i<3;i++)s=run('retry','design')
  assert.ok(s.blocked.design)
  run('resume','design')
  s=run('change','新版需求')
  assert.equal(s.version,2)
  assert.deepEqual(s.done,[])
  run('done','pm',true)
})
