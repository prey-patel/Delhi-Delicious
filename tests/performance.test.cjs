const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')

function load(file, mocks) {
  const api = {}
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
  }).outputText
  new Function('exports', 'require', 'process', code)(api, id => mocks[id] ?? require(id),
    { env: { ORDER_IP_HASH_SECRET: 'test-only' } })
  return api
}

test('checkout skips walking without changing the fee, staff still get both routes', async () => {
  const calls = []
  const rules = {
    from() { return this }, select() { return this }, eq() { return this },
    order() { return { data: [{ min_distance_km: 0, max_distance_km: 10, fee_amount: 8, rule_action: 'allow' }] } }
  }
  const { POST } = load('app/api/delivery-fee/route.ts', {
    'next/server': { NextResponse: { json: x => x } },
    '@/lib/security/rate-limit': { isRateLimited: async () => ({ limited: false }), hashRateLimitIdentifier: (...args) => args.join(':') },
    '@/lib/supabase/admin': { createAdminClient: () => rules },
    '@/lib/orders/telemetry': {measure:(_,fn)=>fn()},
    '@/lib/orders/route-proof': load('lib/orders/route-proof.ts',{}),
    '@/lib/delivery/distance': { geocodeRestaurantAddress: async () => ({}) },
    '@/lib/delivery/google-maps': {
      geocodeAddressGoogle: async () => ({}),
      calculateRouteGoogle: async (_, __, mode) => {
        calls.push(mode)
        return { distanceMeters: 2000, durationSeconds: 600 }
      }
    }
  })
  const quote = includeWalking => POST({ headers: new Map(), json: async () => ({ street: 'Example 1', city: 'Warsaw', includeWalking }) })
  const customer = await quote(false)
  assert.equal(customer.fee, 8)
  assert.equal(customer.walkDistanceKm, null)
  assert.deepEqual(calls, ['driving'])
  const staff = await quote()
  assert.equal(staff.fee, customer.fee)
  assert.equal(staff.walkDurationMinutes, 10)
  assert.deepEqual(calls, ['driving','driving','walking'])
})

test('history paging keeps active tickets and reads one extra record to find the next page', async () => {
  let reads = 0
  const db = {
    auth: { getUser: async () => ({ data: { user: { id: 'manager' } } }) },
    from(table) {
      if (table === "orders") reads++
      return {
        select() { return this }, eq() { return this }, in() { return this },
        gte() { return this }, lte() { return this }, order() { return this },
        single() { return { data: { role: 'manager', is_active: true } } },
        not() { return { count: 1, data: [{ id: 'live', status: 'pending' }] } },
        range(start, end) {
          assert.deepEqual([start, end], [30, 60])
          return { data: Array.from({ length: 31 }, (_, id) => ({ id, status: 'completed' })) }
        }
      }
    }
  }
  const roles = load('lib/auth/roles.ts', {})
  const guards = load('lib/auth/guards.ts', {
    react: { ...require('react'), cache: fn => fn },
    'next/navigation': { redirect() { throw Error('unexpected redirect') } },
    '@/lib/supabase/server': { createClient: async () => db },
    '@/lib/supabase/admin':{createAdminClient:()=>({rpc:()=>({single:()=>({data:{base_role:'manager',permissions:['orders']}})})})},
    '@/lib/auth/roles': roles,
  })
  const warsaw = load('lib/time/warsaw.ts', {})
  const postgrest = load('lib/security/postgrest.ts', {})
  const page = load('app/admin/orders/page.tsx', {
    '@/lib/tracking': load('lib/tracking.ts', {}),
    '@/lib/auth/roles': roles,
    '@/lib/auth/guards': guards,
    '@/lib/time/warsaw': warsaw,
    '@/lib/security/postgrest': postgrest,
    'next/navigation': { redirect() { throw Error('unexpected redirect') } },
    '@/lib/supabase/server': { createClient: async () => db },
    '@/components/admin/orders/orders-dashboard': () => null
  }).default
  const { props } = await page({ searchParams: Promise.resolve({ historyPage: '2' }) })
  assert.equal(props.initialOrders.length, 31)
  assert.ok(props.initialOrders.some(row => row.id === 'live'))
  assert.equal(props.hasOlder, true)
  assert.equal(props.metrics.pendingCount, 1)
  assert.equal(reads, 3)
})

test('delivery proof reuses Maps calls without trusting old rates or changed addresses',async()=>{
  const proof=load('lib/orders/route-proof.ts',{})
  const origin={latitude:52,longitude:21}
  const address={street:'Example 1',city:'Warsaw',postalCode:'00-001'}
  const result={geo:{latitude:52.02,longitude:21.1,formattedAddress:'Example 1'},drive:{distanceMeters:2500,durationSeconds:600}}
  let fee=10,calls=0
  const db={from(table){
    const data=({
      menu_items:[{id:'a',price:21,is_active:true,is_available:true}],
      delivery_fee_rules:[{min_distance_km:0,max_distance_km:20,fee_amount:fee,rule_action:'allow'}]
    })[table]??[]
    return {data,select(){return this},eq(){return this},in(){return this},order(){return this}}
  }}
  const {calculateOrderTotalServerSide:price}=load('lib/orders/pricing.ts',{
    'server-only':{},'@/lib/orders/route-proof':proof,
    '@/lib/supabase/admin':{createAdminClient:()=>db},
    '@/lib/delivery/distance':{geocodeRestaurantAddress:async()=>origin},
    '@/lib/delivery/google-maps':{
      geocodeAddressGoogle:async()=>{calls++;return result.geo},
      calculateRouteGoogle:async()=>{calls++;return result.drive}
    }
  })
  const checkout=(a,token)=>price([{menu_item_id:'a',quantity:1}],'delivery',a,token)
  const token=proof.issueRoute(origin,address,result)
  assert.equal((await checkout(address,token)).totalAmount,31)
  fee=15
  assert.equal((await checkout(address,token)).totalAmount,36)
  assert.equal(calls,0)
  await checkout({...address,city:'Other'},token)
  assert.equal(calls,2)
  await checkout(address,'X'+token)
  assert.equal(calls,4)
  assert.equal(proof.readRoute(token,{...origin,longitude:22},address),null)
  const real=Date.now
  try{
    Date.now=()=>real()+120001
    await checkout(address,token)
    assert.equal(calls,6)
  }finally{Date.now=real}
})
test('telemetry keeps exception details out of operational records',async()=>{
  const {measure}=load('lib/orders/telemetry.ts',{})
  const original=console.error
  let output
  try {
    console.error=line=>{output=line}
    await assert.rejects(measure('pricing',async()=>{throw Error('private data')}))
  }finally{console.error=original}
  assert.equal(JSON.parse(output).result,'error')
  assert.equal(output.includes('private data'),false)
})
