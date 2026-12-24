// Run with node --test tests/staff-alerts.test.cjs. No database or network access.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const ts = require('typescript')
function load(file, dependencies={}) {
  const {outputText}=ts.transpileModule(fs.readFileSync(file,'utf8'),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}
  })
  const exports={}
  new Function('require','exports',outputText)(name=>{
    assert.ok(dependencies[name],name)
    return dependencies[name]
  },exports)
  return exports
}
const policy=load('lib/push/policy.ts')
test('reminders follow elapsed time without replaying missed slots',()=>{
  for (const [age,slot,next] of [[0,0,15],[16,15,30],[30,30,60],[60,60,90],[90,90,120],[311,300,330]]) {
    assert.deepEqual(policy.timing(age,30,90),{slot,next})
  }
  assert.deepEqual(policy.timing(70,120,90),{slot:60,next:90})
  assert.equal(policy.eligible(policy.normalize({orders:false}),'pending-admin',90),false)
  assert.equal(policy.eligible(policy.normalize({reservations:false}),'reservation',0),false)
  assert.equal(policy.eligible(policy.normalize({cancellations:false}),'reservation-cancelled',0),false)
})
test('only allow HTTPS push providers',()=>{
  assert.equal(policy.allowedEndpoint('https://fcm.googleapis.com/fcm/send/a'),true)
  assert.equal(policy.allowedEndpoint('https://web.push.apple.com/a'),true)
  for(const url of ['http://fcm.googleapis.com','https://fcm.googleapis.com.example.org','https://localhost','https://example.com']) assert.equal(policy.allowedEndpoint(url),false)
})
test('two phones for one manager, backup, escalation, privacy, retries and stop states',async()=>{
  const devices=['a','b','c'].map((id,i)=>({id,user_id:i===2?'owner':'manager',role:i===2?'owner':'manager',
    endpoint:id,preferences:policy.normalize({backup:i===2})}))
  const sent=[],logs=new Map()
  let status='pending',fail=false
  const order={order_type:'delivery',total_amount:55,customer_name:'PRIVATE'}
  const db={from(table){
    let insert,update,key
    return {
      insert(data){insert=data;return this},
      update(data){update=data;return this},
      eq(field,value){
        if(field==='id'&&update) Object.assign(logs.get(value),update)
        if(field==='event_key') key=value
        return this
      },
      select(){return this},or(){return this},
      single(){
        if(logs.has(insert.event_key))return {error:{code:'23505'}}
        logs.set(insert.event_key,insert)
        return {data:{id:insert.event_key}}
      },
      maybeSingle(){
        if(table==='orders') return {data:{status,...order}}
        if(logs.get(key)?.status==='failed'){Object.assign(logs.get(key),update);return {data:{id:key}}}
        return {data:null}
      }
    }
  }}
  const {dispatchEvent}=load('lib/push/dispatch-order-push.ts',{
    '@/lib/supabase/admin':{createAdminClient:()=>db},
    './subscriptions':{getActiveSubscriptionsForRoles:()=>devices,updateSubscriptionLastUsed:async()=>{}},
    './web-push':{sendWebPush:async(sub,title,body,data)=>{
      if(fail&&sub.endpoint==='b')throw Error('offline')
      sent.push({title,body,data,device:sub.endpoint})
    }},
    './policy':policy
  })
  const run=slot=>dispatchEvent('1234','pending-admin',slot)
  await Promise.all([run(0),run(0)])
  assert.deepEqual(sent.map(s=>s.device),['a','b'])
  assert.equal(sent[0].data.clickPath,'/admin/orders/1234')
  assert.ok(!JSON.stringify(sent).includes('PRIVATE'))
  fail=true
  assert.equal((await run(15)).failed,true)
  fail=false
  assert.equal((await run(15)).count,1)
  assert.equal((await run(60)).count,3)
  await run(90)
  assert.match(sent.at(-1).title,/Owner attention/)
  for(status of ['approved','rejected','cancelled','completed']) assert.equal((await run(120)).count,0)
  assert.equal((await dispatchEvent('b','test',100)).count,1)
  assert.equal(sent.at(-1).device,'b')
  status='approved'
  Object.assign(order,{reference_code:'Q-7K4M92',order_type:'dine_in',dining_tables:{table_number:7},order_items:[]})
  const qr=()=>dispatchEvent('3802f1f7-1234','approved-kds')
  assert.equal((await qr()).failed,true)
  order.order_items.push(
    {quantity:2,item_name_en:'Fish Makhani',customer_notes:'PRIVATE'},
    {quantity:1,item_name_en:null,item_name_pl:'Naan'}
  )
  assert.equal((await qr()).count,3)
  assert.equal(sent.at(-1).title,'Table 7 · Kitchen order #Q-7K4M92')
  assert.equal(sent.at(-1).body,'2 × Fish Makhani · 1 × Naan')
  assert.equal(sent.at(-1).data.clickPath,'/admin/kds')
  assert.equal((await qr()).count,0)
  order.order_items=Array(50).fill({quantity:1,item_name_en:'Garlic Naan'})
  await dispatchEvent('large','approved-kds')
  assert.match(sent.at(-1).body,/\+\d+ more$/)
  assert.ok(sent.at(-1).body.length<240)
  assert.ok(!JSON.stringify(sent).includes('PRIVATE'))
})
test('service worker replaces reminders and opens order details',async()=>{
  const handlers={}
  let shown,opened
  const self={location:{origin:'https://example.org'},addEventListener:(k,fn)=>handlers[k]=fn,
    registration:{showNotification:async(title,opts)=>shown=opts},
    clients:{matchAll:async()=>[],openWindow:async url=>opened=url}}
  vm.runInNewContext(fs.readFileSync('public/sw.js','utf8'),{self})
  const data={tag:'pending-admin-123',clickPath:'/admin/orders/123',vibrate:false}
  handlers.push({data:{json:()=>({title:'Order',data})},waitUntil(){}})
  assert.equal(shown.tag,data.tag)
  assert.equal(shown.renotify,true)
  assert.equal(shown.vibrate.length,0)
  for(const path of [data.clickPath,'https://example.com/']){
    let done
    handlers.notificationclick({notification:{close(){},data:{clickPath:path}},waitUntil:p=>done=p})
    await done
    assert.equal(opened,path===data.clickPath?path:'/admin/orders')
  }
})
