// Run with node scripts/test-service.cjs. Only in-memory I/O is allowed.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const ts = require('typescript')
const events = []
const rows = {
  operational_status: [{
    dine_in_ordering_enabled: true,
    dine_in_status: 'open',
    reservations_enabled: true,
    takeaway_enabled: true,
    delivery_enabled: true,
  }],
  service_hours: ['delivery','takeaway','dine_in','reservations'].flatMap(service_type=>Array.from({length:7},(_,day_of_week)=>({service_type,day_of_week,is_closed:false,open_time:'00:00:00',close_time:'24:00:00'}))),
  holiday_closures: [],
}

function parseNotInList(raw) {
  const match = /^\((.+)\)$/.exec(String(raw || '').trim())
  if (!match) return []
  return match[1].split(',').map(v => v.trim().replace(/^"+|"+$/g, ''))
}

function from(table) {
  const records = rows[table] ??= []
  const filters = []
  let patch, inserted, doDelete = false, one = false, headOnly = false

  return {
    select(_cols, opts) {
      if (opts && opts.head) headOnly = true
      return this
    },
    eq(key, value) { filters.push(r => r[key] === value); return this },
    neq(key, value) { filters.push(r => r[key] !== value); return this },
    in(key, values) { filters.push(r => values.includes(r[key])); return this },
    not(key, op, value) {
      if (op === 'in') {
        const excluded = parseNotInList(value)
        filters.push(r => !excluded.includes(r[key]))
      }
      return this
    },
    gte(key, value) { filters.push(r => r[key] >= value); return this },
    lte(key, value) { filters.push(r => r[key] <= value); return this },
    lt(key, value) { filters.push(r => r[key] < value); return this },
    gt(key, value) { filters.push(r => r[key] > value); return this },
    is(key, value) { filters.push(r => (value === null ? r[key] == null : r[key] === value)); return this },
    match(fields){for(const [k,v] of Object.entries(fields))this.eq(k,v);return this},
    or() { return this },
    order() { return this },
    limit(n) { void n; return this },
    insert(value) {
      inserted = [value].flat().map(r => ({
        id: randomUUID(),
        token: randomUUID(),
        ...(table === 'table_sessions' ? { closed_at: null } : {}),
        ...r,
      }))
      return this
    },
    update(value) { patch = value; return this },
    delete() { doDelete = true; return this },
    single() { one = true; return this },
    maybeSingle() { one = true; return this },
    then(resolve) {
      if (inserted) {
        records.push(...inserted)
        resolve({ data: structuredClone(one ? inserted[0] ?? null : inserted), error: null })
        return
      }
      const matched = records.filter(r => filters.every(fn => fn(r)))
      if (doDelete) {
        for (let i = records.length - 1; i >= 0; i--) {
          if (filters.every(fn => fn(records[i]))) records.splice(i, 1)
        }
        resolve({ data: structuredClone(matched), error: null })
        return
      }
      if (patch) {
        matched.forEach(r => Object.assign(r, patch))
      }
      if (headOnly) {
        resolve({ data: null, count: matched.length, error: null })
        return
      }
      resolve({ data: structuredClone(one ? matched[0] ?? null : matched), error: null })
    }
  }
}

const db = {
  from,
  rpc(fnName, params) {
    if(fnName==='pos_submit')return {single:async()=>db.rpc('create_order_atomic',params)}
    if(fnName==='promotion_quote')return {data:{discount:0},error:null}
    if(fnName==='create_order_atomic'){
      const id=randomUUID()
      const order={...params.p_order,id}
      ;(rows.orders??=[]).push(order)
      ;(rows.order_items??=[]).push(...params.p_items.map(i=>({...i,order_id:id})))
      return {data:order,error:null}
    }
    if (fnName === 'join_dining_visit') {
      const table = (rows.dining_tables || []).find(t => t.id === params?.p_table && t.qr_token === params?.p_token && t.is_active)
      if (!table) return { data: null, error: { message: 'Invalid table token' } }
      const sessions = (rows.table_sessions ??= [])
      let open = sessions.find(s => s.table_id === table.id && !s.closed_at)
      if (params?.p_expected && (!open || open.id !== params.p_expected)) {
        return { data: null, error: { message: 'Session mismatch' } }
      }
      if (!open) {
        open = { id: randomUUID(), table_id: table.id, customer_name: params?.p_name || null, closed_at: null }
        sessions.push(open)
      }
      return { data: open.id, error: null }
    }
    if (fnName === 'settle_dining_visit') {
      const visitId = params?.p_visit
      const session = (rows.table_sessions || []).find(s => s.id === visitId)
      if (!session) return { data: null, error: { message: 'Session not found' } }
      const orders = (rows.orders || []).filter(o => o.table_session_id === visitId && o.order_type === 'dine_in' && !['cancelled', 'rejected'].includes(o.status))
      if (Array.isArray(params?.p_expected_order_ids)) {
        const unpaidIds = orders.filter(o => o.payment_status !== 'paid').map(o => o.id).sort()
        const expectedIds = [...params.p_expected_order_ids].sort()
        if (unpaidIds.join(',') !== expectedIds.join(',')) {
          return { data: null, error: { message: 'Order set changed concurrently' } }
        }
      }
      orders.forEach(o => {
        o.status = 'completed'
        o.payment_status = 'paid'
        o.completed_at = new Date().toISOString()
      })
      session.closed_at = new Date().toISOString()
      return { data: true, error: null }
    }
    return { data: null, error: { code: 'PGRST202', message: `function ${fnName} not found in mock` } }
  }
}

const guards = async () => 'test-admin'
const stubs = {
  'server-only': {},
  'next/cache': { revalidatePath() {}, revalidateTag() {} },
  'next/headers': { headers: async () => new Headers() },
  'next/server': { after: fn => { if (typeof fn === 'function') fn() } },
  '@/lib/supabase/admin': { createAdminClient: () => db },
  '@/lib/supabase/server': { createClient: async () => db },
  '@/lib/supabase/menu': {},
  '@/lib/auth/guards': {
    requirePermission:async()=>({userId:'test-admin',role:'owner',permissions:['orders','drive','dispatch']}),
    validateTableAccess:guards,
    validateAdminAccess: guards,
    validateDeliveryAccess: guards,
    validateKdsAccess: guards,
    validateManagementAccess: guards,
  },
  '@/lib/security/rate-limit': {
    isRateLimited: async () => ({ limited: false }),
    hashRateLimitIdentifier: (...args) => args.join(':'),
  },
  '@/lib/recent-tracking': {
    rememberTracking: async () => {},
    recentTracking: async () => [],
  },
  '@/lib/delivery/distance': { geocodeRestaurantAddress:async()=>({lat:52,lng:21}),calculateDeliveryDistance: async () => {} },
  '@/lib/delivery/google-maps': {geocodeRestaurantAddress:async()=>({lat:52,lng:21}),geocodeAddressGoogle:async()=>({lat:52.1,lng:21.1}),calculateRouteGoogle:async()=>({distanceMeters:1000,durationSeconds:120})},
  '@/lib/push/dispatch-order-push': { dispatchOrderPush: async (id, stage) => events.push(stage) },
}

const cache = new Map()
function load(key) {
  if(key==='./pos')return load('@/app/admin/orders/new/pos')
  if (Object.hasOwn(stubs, key)) return stubs[key]
  if (key.startsWith('@/lib/email/')) return new Proxy({}, { get: (_, name) => async () => events.push(name) })
  if (['crypto', 'zod'].includes(key)) return require(key)
  assert.match(key, /^@(\/app\/|\/lib\/(validation\/|orders\/|time\/|security\/|tracking$|auth\/roles$))/)
  if (cache.has(key)) return cache.get(key)
  const filePath = key.slice(2).endsWith('.ts') ? key.slice(2) : key.slice(2) + '.ts'
  const src = fs.readFileSync(filePath, 'utf8')
  const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText
  const out = {}
  cache.set(key, out)
  new Function('exports', 'require', 'process', js)(out, load, { env: { ORDER_IP_HASH_SECRET: 'fixture', RESERVATION_IP_HASH_SECRET: 'fixture' } })
  return out
}

const admin = path => load('@/app/admin/' + path + '/actions')
const site = path => load('@/app/[locale]/(public)/' + path + '/actions')

async function ok(p) {
  const res = await p
  assert.equal(res.success, true, JSON.stringify(res))
  return res
}

async function test() {
  const m = admin('menu'), o = admin('orders'), k = admin('kds'), r = admin('reservations'), tables = admin('tables')
  const dish = { category_id: randomUUID(), name_pl: 'Ryż', name_en: 'Rice', price: 25, display_order: 0, spiciness: 0, is_available: false, is_active: false }
  await ok(m.createMenuItemAction(dish))
  const item = rows.menu_items[0]
  assert.equal(item.is_available, false, 'new dish availability')
  assert.equal(item.is_active, false, 'new dish visibility')
  await ok(m.updateMenuItemAction(item.id, { price: 27, is_active: true, is_available: true }))
  assert.equal(item.price, 27)

  const customer = { customer_name: 'Test guest', customer_email: 'qa@example.invalid', customer_phone: '000000000', source_language: 'en', consent: true }
  const items = [{ menu_item_id: item.id, quantity: 2 }]
  const pickup = { ...customer, order_type: 'takeaway', payment_method: 'cash_on_pickup', items }
  const create = site('order').createOrderRequestAction
  const hours=rows.service_hours
  rows.service_hours=[]
  assert.equal((await create(pickup)).success,false)
  rows.service_hours=hours
  assert.equal((await create({...pickup,offline_created_at:Date.now()-121000,expected_total_grosz:5400})).success,false)
  assert.equal((await create({...pickup,offline_created_at:Date.now(),expected_total_grosz:5300})).success,false)
  assert.equal(rows.orders?.length ?? 0,0)
  assert.equal((await create({...pickup,displayed_total_grosz:5200})).success,false)
  assert.equal(rows.orders?.length??0,0)
  const { id } = await ok(create({...pickup,displayed_total_grosz:5400}))
  assert.match(rows.orders[0].reference_code, /^T[0-9]{6}[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$/)
  assert.equal(rows.orders[0].total_amount, 54)
  assert.equal(rows.order_items[0].line_total, 54)
  await ok(o.confirmOrderAction(id, 30))
  assert.ok(rows.orders[0].estimated_time)
  await ok(k.kdsStartPreparingAction(id))
  assert.equal(rows.orders[0].status, 'preparing')
  await ok(k.kdsMarkReadyAction(id))
  assert.equal(rows.orders[0].status, 'ready_for_pickup')
  await ok(k.kdsMarkReadyAction(id))
  assert.equal(events.filter(n => n === 'sendOrderReadyForPickupCustomerEmail').length, 1)
  assert.equal((await o.acceptDeliveryAction(id)).success, false)
  await ok(o.completeOrderAction(id, true))
  assert.equal(rows.orders[0].payment_status, 'paid')

  const reject = await ok(create(pickup))
  await ok(o.rejectOrderAction(reject.id, 'Closed'))
  assert.equal(rows.orders[1].status, 'rejected')
  assert.equal((await k.kdsStartPreparingAction(reject.id)).success, false)

  rows.delivery_fee_rules=[{min_distance_km:0,max_distance_km:10,fee_amount:5,rule_action:'allow',is_active:true}]
  const pos=admin('orders/new')
  async function submit(mode,expected){
    const sale={...load('@/app/admin/orders/new/pos').blank(mode),name:customer.customer_name,phone:customer.customer_phone,email:customer.customer_email,language:'en',lines:items,street:'Test 12',city:'Zabki',postalCode:'05-091',paid:false,method:'cash',received:'',portion:'',ticket:randomUUID(),expected}
    const result=await pos.createManualOrderAction(sale)
    assert.ok(result.reference,JSON.stringify(result))
    return result.reference
  }
  const reference=await submit('delivery',5900)
  const delivery = rows.orders[2]
  const orderId=delivery.id
  assert.match(reference,/^M[0-9]{6}[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$/)
  assert.equal(delivery.total_amount, 59)
  assert.equal(delivery.customer_language, 'en')
  assert.equal(delivery.status,'approved')
  await ok(k.kdsMarkReadyAction(orderId))
  assert.equal(delivery.status, 'ready_for_pickup')
  assert.equal((await o.completeOrderAction(orderId, true)).success, false)
  await ok(o.acceptDeliveryAction(orderId))
  assert.equal(delivery.status, 'out_for_delivery')
  await ok(o.completeOrderAction(orderId, true))
  assert.equal(delivery.status, 'completed')

  await ok(tables.createTableAction(7, 4, 'Test'))
  const table = rows.dining_tables[0]
  const booking = { ...customer, reservation_date: new Date(Date.now() + 172800000).toISOString().slice(0, 10), reservation_time: '17:00', guests_count: 3, privacy_policy_version: '1' }
  await ok(site('reservations').createReservationRequestAction(booking))
  const reservation = rows.reservations[0]
  assert.match(reservation.reference_code, /^R[0-9]{6}[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$/)
  await ok(r.confirmReservationAction(reservation.id, table.id))
  assert.equal(reservation.table_id, table.id)
  await ok(r.completeReservationAction(reservation.id))
  assert.equal(reservation.status, 'completed')

  const dine = site('table').createDineInOrderAction
  const qr = { ...customer, items, order_type: 'dine_in', payment_method: 'cash_at_table', table_qr_token: table.qr_token }
  assert.ok((await require('qrcode').toDataURL('https://example.invalid/pl/table/' + qr.table_qr_token)).startsWith('data:image/png'))
  await ok(tables.regenerateQrTokenAction(table.id))
  assert.equal((await dine(qr)).success, false)
  assert.equal((await dine({...qr,table_qr_token:table.qr_token,displayed_total_grosz:5200})).success,false)
  assert.equal(rows.table_sessions?.length??0,0,'stale quote must not open a table')
  assert.equal((await dine({...qr,table_qr_token:table.qr_token,consent:false})).success,false)
  const session = await ok(dine({ ...qr, table_qr_token: table.qr_token }))
  assert.match(session.referenceCode, /^Q[0-9]{6}[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$/)
  assert.equal(session.tableNumber, 7)

  // Unfinished dine-in order (auto-approved) cannot be accidentally closed/settled early
  assert.equal((await tables.closeTableSessionAction(session.tableSessionId)).success, false)
  await ok(k.kdsStartPreparingAction(session.id))
  await ok(k.kdsMarkReadyAction(session.id))
  assert.equal(rows.orders.at(-1).status, 'ready_for_pickup')
  assert.equal((await tables.closeTableSessionAction(session.tableSessionId, [])).success, false)
  assert.equal((await tables.closeTableSessionAction(session.tableSessionId,[session.id],'invalid')).success,false)
  await ok(tables.closeTableSessionAction(session.tableSessionId, [session.id]))
  assert.equal(rows.orders.at(-1).status, 'completed')
  assert.equal(rows.orders.at(-1).payment_status, 'paid')

  // Duplicate menu item IDs with distinct customizations & quantity cap enforcement
  const duplicateOrder = await ok(create({
    ...customer,
    order_type: 'takeaway',
    payment_method: 'cash_on_pickup',
    items: [
      { menu_item_id: item.id, quantity: 2, customer_notes: 'Mild' },
      { menu_item_id: item.id, quantity: 3, customer_notes: 'Extra spicy' },
    ],
  }))
  const dupOrderRow = rows.orders.find(ord => ord.id === duplicateOrder.id)
  const dupOrderItems = rows.order_items.filter(oi => oi.order_id === duplicateOrder.id)
  assert.equal(dupOrderRow.items_subtotal, 135)
  assert.equal(dupOrderRow.total_amount, 135)
  assert.equal(dupOrderItems.length, 2)
  assert.deepEqual(dupOrderItems.map(oi => oi.customer_notes), ['Mild', 'Extra spicy'])

  // Verify Manual (M) and Catering (C) prefixes as well
  assert.match(await submit('takeaway',5400),/^M[0-9]{6}[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$/)
  assert.match(await submit('phone',5400),/^P[0-9]{6}[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$/)
  assert.match(load('@/lib/tracking').generateOrderReference({kind:'order',source:'catering'}),/^C[0-9]{6}[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{3}$/)
  const pricing = load('@/lib/orders/pricing')
  await assert.rejects(pricing.calculateOrderTotalServerSide([
    { menu_item_id: item.id, quantity: 30 },
    { menu_item_id: item.id, quantity: 21 },
  ], 'takeaway'), /Maximum|50/i)

  // Concurrent, distinct intents exercise the real server validation and pricing
  // with isolated in-memory dependencies. This is not a database capacity test.
  for(const size of [5,15,30]){
    const before=rows.orders.length
    const timings=[]
    const accepted=await Promise.all(Array.from({length:size},async()=>{
      const start=performance.now()
      const receipt=await ok(create({...pickup,displayed_total_grosz:5400,idempotency_key:randomUUID()}))
      timings.push(performance.now()-start)
      return receipt.id
    }))
    assert.equal(new Set(accepted).size,size)
    assert.equal(rows.orders.length-before,size)
    assert.equal(rows.orders.slice(before).reduce((n,r)=>n+Math.round(r.total_amount*100),0),5400*size)
    assert.equal(rows.order_items.filter(r=>accepted.includes(r.order_id)).length,size)
    console.log('In-memory checkout burst',size,'p95 ms',timings.sort((a,b)=>a-b)[Math.ceil(.95*size)-1].toFixed(2))
  }
  await ok(m.updateMenuItemAction(item.id, { is_available: false }))
  await assert.rejects(pricing.calculateOrderTotalServerSide(items, 'takeaway'), /unavailable/)
  for (const name of ['pending-admin', 'approved-kds', 'sendOrderApprovedCustomerEmail', 'sendOrderRejectedCustomerEmail', 'sendOrderDeliveredCustomerEmail', 'sendReservationConfirmedCustomerEmail', 'sendOrderReadyForPickupCustomerEmail']) {
    assert.ok(events.includes(name), name)
  }
  console.log('Passed: dish lifecycle, pickup, rejection, delivery, reservation, table QR, pricing & notification routing')
}

test().catch(error => { console.error(error); process.exitCode = 1 })
