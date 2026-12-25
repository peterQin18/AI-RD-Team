import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {createHash} from 'node:crypto'
import {createInterface} from 'node:readline/promises'
import {execute} from './workflow.mjs'
import {schedulerCLI} from './scheduler.mjs'
export {execute}
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2)
 const root=['init','upgrade'].includes(args[0])?resolve(args.splice(1,1)[0]):process.cwd()
 try{
  if(['watch','tick','jobs','retry-job'].includes(args[0])){
   console.log(JSON.stringify(await schedulerCLI(root,args),null,2))
  }else{
  let preview
  try{console.log(JSON.stringify(execute(root,args,p=>{preview=p;return false}),null,2))}
  catch(e){
   if(!preview||!process.stdin.isTTY)throw e
   console.log(JSON.stringify(preview,null,2))
   const rl=createInterface({input:process.stdin,output:process.stdout})
   const token=hash(preview).slice(0,10)
   try{if(await rl.question('Approve by typing '+token+': ')!==token)throw Error('Cancelled')}finally{rl.close()}
   console.log(JSON.stringify(execute(root,args,p=>hash(p)===hash(preview)),null,2))
  }
  }
 }catch(e){console.error(e.message);process.exitCode=1}
}
