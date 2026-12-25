const test=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')

function load(path,mocks={}){
  const api={}
  const js=ts.transpileModule(fs.readFileSync(path,'utf8'),{compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true
  }}).outputText
  new Function('exports','require','process',js)(api,id=>mocks[id]??require(id),
    {env:{ORDER_IP_HASH_SECRET:'test',NODE_ENV:'production'}})
  return api
}
const tracking=load('lib/tracking.ts')
const token='deadbeef-2222-4444-aaaa-123456789012'
const id='abcde123-1234-4321-8888-012345678901'

test('all references normalize with optional dash and #, legacy identifiers stay separate',()=>{
  for(const prefix of 'DTRQ'){
    const expected=prefix+'-7K4M92'
    for(const input of [expected,' #'+expected+' ',prefix.toLowerCase()+'7k4m92'])assert.equal(tracking.normalizeReference(input),expected)
  }
  for(const invalid of ['D-',token,'deadbeef','Q-OOOOOO','P-7K4M92','R-7K4M92%'])assert.equal(tracking.normalizeReference(invalid),null)
})

test('short codes require verification except on the ordering device, legacy links remain valid',async()=>{
  let limited=false,device=[],filter,table
  const db={from(name){table=name;return {
    select(){return this},eq(field,value){filter=[field,value];return this},or(value){filter=value;return this},
    maybeSingle(){return {data:{token,id,customer_phone:'+48 123 456 789',customer_email:'guest@example.com'}}}
  }}}
  const {lookupStatusAction:lookup}=load('app/[locale]/(public)/my-status/actions.ts',{
    '@/lib/tracking':tracking,'@/lib/recent-tracking':{recentTracking:async()=>device},
    'next/headers':{headers:async()=>new Map()},'@/lib/supabase/admin':{createAdminClient:()=>db},
    '@/lib/security/rate-limit':{isRateLimited:async()=>({limited}),hashRateLimitIdentifier:(...a)=>a.join(':')}
  })
  assert.equal((await lookup('d7k4m92','en')).requiresVerification,true)
  assert.equal((await lookup('D-7K4M92','en','456789')).token,undefined)
  assert.equal((await lookup('D-7K4M92','en','123456789')).token,token)
  assert.deepEqual(filter,['reference_code','D-7K4M92'])
  assert.equal(table,'orders')
  assert.equal((await lookup('r7k4m92','pl','Guest@example.com')).type,'reservation')
  assert.equal(table,'reservations')
  assert.equal((await lookup(token,'en')).success,true)
  assert.equal((await lookup(id,'en')).requiresVerification,true)
  assert.equal((await lookup('#DEADBEEF','en','123456789')).success,true)
  assert.match(filter,/token.gte.deadbeef-/)
  device=[{code:'Q-7K4M92',token:id}]
  assert.equal((await lookup('Q-7K4M92','en')).token,undefined)
  device=[{code:'Q-7K4M92',token}]
  assert.equal((await lookup('Q-7K4M92','en')).token,token)
  limited=true
  assert.equal((await lookup('Q-7K4M92','en')).success,false)
})

test('recent tracking keeps five private entries, deduplicates and expires',async()=>{
  let value,options
  const jar={get:()=>({value}),set:(name,v,o)=>{value=v;options=o}}
  const api=load('lib/recent-tracking.ts',{'server-only':{},'./tracking':tracking,'next/headers':{cookies:async()=>jar}})
  for(const n of [2,3,4,5,6,7,7])await api.rememberTracking({reference_code:'T-7K4M9'+n,token})
  assert.equal(options.httpOnly,true)
  assert.equal(options.secure,true)
  assert.equal((await api.recentTracking()).length,5)
  value=JSON.stringify([{code:'T-7K4M92',token,time:1}])
  assert.deepEqual(await api.recentTracking(),[])
})

test('all order and reservation emails show the same short code and keep private links',()=>{
  for(const kind of ['orders','reservations']){
    const htmlHelpers=load('lib/security/html.ts')
    const siteUrl=load('lib/seo/site-url.ts')
    const restaurantMock={restaurant:{name:'Delhi',address:'Test',phone:'123',email:'test@example.com'}}
    const layout=load('lib/email/templates/layout.ts',{'@/lib/security/html':htmlHelpers,'@/lib/seo/site-url':siteUrl,'@/config/restaurant':restaurantMock})
    const templates=load('lib/email/templates/'+kind+'.ts',{'server-only':{},'./layout':layout,'@/lib/security/html':htmlHelpers,'@/lib/seo/site-url':siteUrl,'@/config/restaurant':restaurantMock})
    const referenceCode=kind==='orders'?'D-7K4M92':'R-7K4M92'
    const viewUrl='https://example.com/status?id='+id+'&token='+token
    for(const [name,template] of Object.entries(templates)){
      if(!name.endsWith('Template'))continue
      for(const lang of ['en','pl']){
        const {html,subject}=template({referenceCode,lang,viewUrl,customerName:'Test',customerPhone:'123',customerEmail:'guest@example.com',
          orderType:'delivery',paymentMethod:'cash',items:[],subtotal:10,packagingTotal:0,deliveryFee:0,totalAmount:10,
          reservationDate:'2026-12-25',reservationTime:'17:00',guestsCount:2})
        assert.ok(subject.includes(referenceCode),name)
        assert.ok(html.includes(referenceCode),name)
        if(!name.includes('Admin'))assert.ok(html.includes(viewUrl)||html.includes(viewUrl.replace(/&/g,'&amp;')),name)
      }
    }
  }
})
