const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')

function loadModule(file, mocks) {
  const api = {}
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
  }).outputText
  const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://example.invalid', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'test' }
  new Function('exports', 'require', 'process', code)(api, id => {
    if (id in mocks) return mocks[id]
    if (id.startsWith('@/')) return {}
    return require(id)
  }, { env })
  return api
}

function load(file, mocks) {
  return loadModule(file, mocks).default
}

const pages = ['/admin', '/admin/orders', '/admin/kds', '/admin/delivery', '/admin/inquiries', '/admin/reservations']
test('only exact board GETs defer identity verification to the page', async () => {
  const calls = []
  let session = {}
  const middleware = load('middleware.ts', {
    'next/server': { NextResponse: { next: () => 'next', redirect: url => url.pathname } },
    'next-intl/middleware': () => () => 'public',
    './i18n/routing': {},
    '@supabase/ssr': { createServerClient: () => ({ auth: {
      getSession: async () => { calls.push('renew'); return {data:{session}} },
      getUser: async () => { calls.push('verify'); return {data:{user:null}} }
    } }) }
  })
  const visit = (pathname, method='GET') => middleware({method,nextUrl:{pathname,clone:()=>({})}})
  for (const path of pages) {
    assert.equal(await visit(path), 'next')
    assert.equal(calls.pop(), 'renew')
    assert.equal(await visit(path,'POST'), '/admin/login')
    assert.equal(calls.pop(), 'verify')
  }
  assert.equal(await visit('/admin/orders/new'), '/admin/login')
  assert.equal(calls.pop(), 'verify')
  session = null
  assert.equal(await visit('/admin/delivery'), '/admin/login')
  assert.equal(calls.pop(), 'renew')
  assert.equal(calls.length, 0)
})

for (const path of pages) {
  test(path + ' rejects invalid sessions, disabled profiles and unauthorized roles before data reads', async () => {
    let profile
    let verified = 0
    const db = {
      auth: { getUser: async () => {
        verified++
        return {data:{user:profile ? {id:'user'} : null}}
      } },
      from(table) {
        assert.ok(profile)
        assert.equal(table, 'profiles')
        return { select(){return this}, eq(key,id){assert.equal(id,'user');return this}, single(){return {data:profile}} }
      }
    }
    const roles = loadModule('lib/auth/roles.ts', {})
    const guards = loadModule('lib/auth/guards.ts', {
      react: { ...require('react'), cache: fn => fn },
      'next/navigation': { redirect() { throw Error('rejected') } },
      '@/lib/supabase/server': { createClient: async () => db },
      '@/lib/supabase/admin':{createAdminClient:()=>({rpc:()=>({single:()=>({data:null})})})},
      '@/lib/auth/roles': roles,
    })
    const page = load('app' + path + '/page.tsx', {
      './access':{},
      'next/navigation': { redirect() { throw Error('rejected') } },
      '@/lib/supabase/server': { createClient: async () => db },
      '@/lib/auth/roles': roles,
      '@/lib/auth/guards': guards,
    })
    for (profile of [null, {role:'owner',is_active:false}, {role:'unknown',is_active:true}]) {
      await assert.rejects(page({searchParams:Promise.resolve({})}), /^Error: rejected$/)
    }
    assert.equal(verified,3)
  })
}

test('only dispatch can see the full queue and assign drivers', async () => {
  const user = {userId:'example-driver', permissions:['drive']}
  const api = loadModule('app/admin/delivery/access.ts', {
    '@/lib/auth/guards':{requirePermission: async (...keys)=>{
      if (!keys.some(k=>user.permissions.includes(k))) throw Error('Unauthorized')
      return user
    }},
    '@/lib/supabase/admin':{createAdminClient:()=>({})},
    '@/lib/admin/live-orders':{loadDeliveryOrders:(_,driver)=>driver || 'all'}
  })
  assert.equal(await api.deliveryQueue(),user.userId)
  await assert.rejects(api.assignDriver('order',null,null),/Unauthorized/)
  user.permissions=['dispatch']
  assert.equal(await api.deliveryQueue(),'all')
  user.permissions=['tables','reservations']
  await assert.rejects(api.deliveryQueue(),/Unauthorized/)
})
