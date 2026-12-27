const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const vm = require('node:vm')
function load(path) {
  const out={}
  new Function('exports',ts.transpileModule(fs.readFileSync(path,'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  }).outputText)(out)
  return out
}
const {fullQueue}=load('lib/push/snapshot.ts')
const {freshOrder}=load('lib/orders/offline.ts')
test('offline replay expires at the boundary and rejects missing quotes and clock rollback',()=>{
  assert.equal(freshOrder(1,1050,120000),true)
  for(const args of [[1,1050,120001],[100,1050,99],[1,undefined,10],[NaN,500,10]])
    assert.equal(freshOrder(...args),false)
})
test('server retrieves capped pages until every ticket is accounted for',async()=>{
  const all=Array.from({length:401},(_,id)=>({id:String(id)}))
  assert.deepEqual(await fullQueue(async start=>({data:all.slice(start,start+50),count:401})),all)
  assert.deepEqual(await fullQueue(async()=>({data:[],count:0})),[])
})
test('never clear on partial, duplicate, failed or changing snapshots',async()=>{
  for(const page of [{data:[],count:2},{data:[{id:'a'}],count:2},{data:null,count:2,error:'offline'},{data:[],count:1}]){
    await assert.rejects(fullQueue(async start=>start?page:{data:[{id:'a'}],count:2}))
  }
})
test('service worker silences one ticket for 30 seconds and preserves concurrent alerts',async()=>{
  let now=1000, saved
  const handlers={},shown=[],closed=[]
  const cache={put:async(_,r)=>{saved=r},match:async()=>saved?.clone()}
  const self={addEventListener:(name,fn)=>handlers[name]=fn,registration:{
    showNotification:async(_,opts)=>shown.push(opts),
    getNotifications:async()=>['pending-admin:a','approved-kds:b','pending-admin:c','pending-admin:d'].map((alertKey,i)=>({
      data:{alertKey},timestamp:i===3?2000:500,close:()=>closed.push(alertKey)
    }))
  }}
  vm.runInNewContext(fs.readFileSync('public/sw.js','utf8'),{self,Date:{now:()=>now},Response,caches:{open:async()=>cache,match:cache.match}})
  const send=(name,data)=>new Promise(resolve=>handlers[name]({data,waitUntil:resolve}))
  const push=alertKey=>send('push',{json:()=>({title:'Order',data:{alertKey,tag:alertKey}})})
  await send('message',{type:'snooze',keys:['pending-admin:a']})
  await push('pending-admin:a')
  await push('pending-admin:c')
  now+=30000
  await push('pending-admin:a')
  assert.deepEqual(shown.map(x=>!!x.silent),[true,false,false])
  await send('message',{type:'verified-alerts',keys:['pending-admin:c'],kinds:['pending-admin'],requestStarted:1500})
  assert.deepEqual(closed,['pending-admin:a'])
})
