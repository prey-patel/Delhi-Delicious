const test=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')

function load(path,mocks={},fetch=()=>{throw Error('network disabled')}){
  const api={}
  const js=ts.transpileModule(fs.readFileSync(path,'utf8'),{fileName:path,compilerOptions:{
    module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true
  }}).outputText
  new Function('exports','require','process','fetch',js)(api,id=>mocks[id]??require(id),
    {env:{GOOGLE_MAPS_API_KEY:'test',ORDER_IP_HASH_SECRET:'test'}},fetch)
  return api
}
const {mergeBasket,parseLines,matches,snapshot,empty,pairings}=load('lib/orders/shopping.ts')
const dish=(id,extra={})=>({id,category_id:id,price:25,is_available:true,...extra})
const food=[dish('curry'),dish('breads',{is_vegetarian:true,allergens:['Milk']}),dish('rice',{is_vegan:true,allergens:['nuts'],spiciness:2}),dish('salads',{is_available:false})]
const cart=[{menuItem:food[0],quantity:2,customerNotes:'private'}]
test('repeating re-prices and merges, skips missing or unavailable dishes, caps quantity and keeps current notes',()=>{
  const lines=snapshot(cart)
  assert.deepEqual(lines,[{id:'curry',qty:2,price:25}])
  const first=mergeBasket([],lines,[dish('curry',{price:31})])
  assert.equal(first[0].menuItem.price,31)
  assert.equal(first[0].customerNotes,'')
  const result=mergeBasket(cart,['curry','salads','deleted'].map(id=>({id,qty:50,price:0})),food)
  assert.equal(result.length,1)
  assert.equal(result[0].quantity,50)
  assert.equal(result[0].customerNotes,'private')
  assert.equal(cart[0].quantity,2)
  assert.deepEqual(parseLines([null,...[0,-1,51,2.1,'1'].map(qty=>({qty,id:'x',price:1}))]),[])
})
test('combined filters exclude missing allergen data, unknown and unavailable items',()=>{
  const filtered=food.filter(i=>matches(i,{...empty,exclude:['milk']}))
  assert.deepEqual(filtered,[food[2]])
  assert.equal(matches(food[2],{...empty,veg:true,vegan:true,spice:'2',max:'25'}),true)
  assert.equal(matches(food[2],{...empty,max:'20'}),false)
  assert.equal(matches(food[2],{...empty,gf:true}),false)
})
test('pairings respect filters and avoid duplicates',()=>{
  const cats=food.map(i=>({id:i.id,slug:i.id}))
  assert.deepEqual(pairings(food,cats,cart),food.slice(1,3))
  assert.deepEqual(pairings(food.filter(i=>matches(i,{...empty,vegan:true})),cats,cart),[food[2]])
  assert.deepEqual(pairings(food,cats,[]),[])
})
test('Google predictions and details use the same session, reject malformed input and handle API failure',async()=>{
  const calls=[]
  let fail=false
  const {POST}=load('app/api/address/route.ts',{
    'next/server':{NextResponse:{json:(body,{status})=>({body,status})}},
    '@/lib/security/rate-limit':{isRateLimited:async()=>({limited:false}),hashRateLimitIdentifier:(...a)=>a.join(':')},
    '@/lib/seo/site-url':{getCanonicalAppUrl:()=>'https://delhi-delicious.vercel.app'}
  },async(url,options)=>{
    calls.push({url,options})
    return {ok:!fail,json:async()=>options.method==='POST'?{suggestions:[{placePrediction:{placeId:'abcdef',text:{text:'Test 1'}}}]}:{
      addressComponents:[{types:['country'],shortText:'PL'},{types:['route'],longText:'Test'},{types:['street_number'],longText:'1'},
      {types:['postal_code'],longText:'05-091'},{types:['locality'],longText:'Ząbki'}]
    }}
  })
  const session='ba6f5f75-f9cd-46c5-aec7-0c1487fbebd4'
  const send=data=>POST({json:async()=>({session,locale:'pl',...data}),headers:new Map([['content-type','application/json']])})
  assert.equal((await send({input:'ab'})).status,400)
  const lookup=await send({input:'Test'})
  assert.equal(lookup.body.suggestions[0].id,'abcdef')
  assert.deepEqual(JSON.parse(calls[0].options.body).includedRegionCodes,['pl'])
  const details=await send({place:'abcdef'})
  assert.equal(details.body.street,'Test 1')
  assert.equal(details.body.postal,'05-091')
  assert.equal(new URL(calls[1].url).searchParams.get('sessionToken'),session)
  fail=true
  assert.equal((await send({input:'Test'})).status,503)
})
test('location lookup validates coordinates and returns only nearby Polish address fields',async()=>{
  let calls=0,limited=false
  const parts={country:'PL',route:'Testowa',street_number:'33',postal_code:'05-091',locality:'Ząbki'}
  const location={lat:52.29,lng:21.11}
  const {POST}=load('app/api/address/route.ts',{
    'next/server':{NextResponse:{json:(body,{status})=>({body,status})}},
    '@/lib/security/rate-limit':{isRateLimited:async()=>({limited}),hashRateLimitIdentifier:(...a)=>a.join(':')},
    '@/lib/seo/site-url':{getCanonicalAppUrl:()=>'https://delhi-delicious.vercel.app'}
  },async(url,options)=>{
    calls++
    assert.equal(options.cache,'no-store')
    assert.equal(new URL(url).searchParams.get('latlng'),'52.29000,21.11000')
    return {ok:true,json:async()=>({status:'OK',results:[{geometry:{location},
      address_components:Object.entries(parts).map(([type,value])=>({types:[type],long_name:value,short_name:value}))}]})}
  })
  const send=(extra={})=>POST({json:async()=>({locale:'pl',latitude:52.29,longitude:21.11,...extra}),
    headers:new Map([['content-type','application/json']])})
  assert.equal((await send({latitude:92})).status,400)
  assert.equal((await send({longitude:'12'})).status,400)
  limited=true
  assert.equal((await send()).status,429)
  assert.equal(calls,0)
  limited=false
  assert.deepEqual((await send()).body,{street:'Testowa 33',postal:'05-091',city:'Ząbki',number:true,metres:0})
  location.lat=52.298
  assert.equal((await send()).body.metres,891)
  delete parts.street_number
  assert.equal((await send()).body.number,false)
  location.lat=52.30
  assert.equal((await send()).status,422)
  location.lat=52.29
  parts.country='DE'
  assert.equal((await send()).status,422)
})
test('pin search only uses Photon and ranks nearby Polish buildings by distance',async()=>{
  const building=(lat,housenumber,countrycode='PL')=>({geometry:{coordinates:[21.11,lat]},
    properties:{countrycode,housenumber,street:'Testowa',city:'Ząbki',postcode:'05-091'}})
  let features=[building(52.29,'5','DE'),building(52.291,'1'),building(52.2902,'2'),building(52.29,undefined)]
  const {POST}=load('app/api/address/route.ts',{
    'next/server':{NextResponse:{json:(body,{status})=>({body,status})}},
    '@/lib/security/rate-limit':{isRateLimited:async()=>({limited:false}),hashRateLimitIdentifier:(...a)=>a.join(':')},
    '@/lib/seo/site-url':{getCanonicalAppUrl:()=>'https://delhi-delicious.vercel.app'}
  },async(url,options)=>{
    assert.equal(new URL(url).origin,'https://photon.komoot.io')
    assert.equal(new URL(url).searchParams.has('lang'),false)
    assert.equal(new URL(url).searchParams.has('key'),false)
    assert.equal(options.cache,'no-store')
    return {ok:true,json:async()=>({features})}
  })
  const send=()=>POST({json:async()=>({locale:'en',latitude:52.29,longitude:21.11,pin:true}),
    headers:new Map([['content-type','application/json']])})
  assert.deepEqual((await send()).body,{street:'Testowa 2',postal:'05-091',city:'Ząbki',number:true,metres:22})
  features=[building(52.31,'1')]
  assert.equal((await send()).status,422)
  features=[]
  assert.equal((await send()).status,422)
})
test('device location handles denial, imprecision, cancellation and successful lookup',async()=>{
  const js=ts.transpileModule(fs.readFileSync('components/public/order/current-location.tsx','utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}
  }).outputText
  let calls=0
  const api={},geolocation={}
  new Function('exports','require','navigator','fetch',js)(api,()=>({}),{geolocation},async(url,opts)=>{
    calls++
    assert.equal(url,'/api/address')
    assert.deepEqual(JSON.parse(opts.body),{latitude:52,longitude:21,locale:'en'})
    return {ok:true,json:async()=>({street:'Testowa 1'})}
  })
  const request=new AbortController()
  geolocation.getCurrentPosition=(_,fail)=>fail({code:1})
  assert.equal(await api.locateAddress(false,request.signal),'denied')
  geolocation.getCurrentPosition=ok=>ok({coords:{accuracy:1001}})
  assert.equal(await api.locateAddress(false,request.signal),'imprecise')
  geolocation.getCurrentPosition=ok=>ok({coords:{latitude:52,longitude:21,accuracy:1000}})
  request.abort()
  await api.locateAddress(false,request.signal)
  assert.equal(calls,0)
  assert.deepEqual(await api.locateAddress(false,new AbortController().signal),{street:'Testowa 1'})
})
test('health dashboard rejects non-managers before any privileged query',async()=>{
  let profile
  const db={auth:{getUser:async()=>({data:{user:{id:'staff'}}})},from:()=>({
    select(){return this},eq(){return this},single(){return {data:profile}}
  })}
  const roles=load('lib/auth/roles.ts')
  const guards=load('lib/auth/guards.ts',{
    react:{...require('react'),cache:fn=>fn},
    'next/navigation':{redirect(){throw Error('denied')}},
    '@/lib/supabase/server':{createClient:async()=>db},
    '@/lib/supabase/admin':{createAdminClient:()=>({rpc:()=>({single:()=>({data:{base_role:'waiter',permissions:['tables']}})})})},
    '@/lib/auth/roles':roles
  })
  const page=load('app/admin/health/page.tsx',{
    'next/navigation':{redirect(){throw Error('denied')}},
    'next/headers':{},'@/lib/supabase/server':{createClient:async()=>db},
    '@/lib/auth/roles':roles,'@/lib/auth/guards':guards,
    '@/lib/supabase/admin':{createAdminClient(){throw Error('unexpected privileged query')}},'./panel':{}
  }).default
  for(profile of [null,{role:'waiter',is_active:true},{role:'manager',is_active:false}]){
    await assert.rejects(page(),/denied/)
  }
})
