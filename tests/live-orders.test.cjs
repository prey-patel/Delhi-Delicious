const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const api = {}
const code = fs.readFileSync('lib/admin/live-orders.ts', 'utf8')
new Function('exports', ts.transpileModule(code, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText)(api)

// Simulate PostgREST with manually released replies to detect serial waits.
function database() {
  const calls = []
  return { calls, from(table) {
    assert.equal(table, 'orders')
    const request = { filters: {}, sort: [] }
    return {
      select(columns) { request.columns = columns; return this },
      eq(key, value) { request.filters[key] = value; return this },
      in(key, values) { request.filters[key] = values; return this },
      gte(key, value) { request.since = [key,value]; return this },
      order(key) { request.sort.push(key); return this },
      limit(size) { request.limit = size; return this },
      then(resolve) { calls.push({...request, resolve}) }
    }
  } }
}

test('delivery starts both queues before either responds and embeds items', async () => {
  const db = database()
  const result = api.loadDeliveryOrders(db)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(db.calls.length, 2)
  const [active, completed] = db.calls
  for (const call of db.calls) {
    assert.equal(call.filters.order_type, 'delivery')
    assert.match(call.columns, /items:order_items/)
    assert.doesNotMatch(call.columns, /customer_email|token|allergens_snapshot|kitchen_notes/)
    assert.match(call.columns, /item_name_pl, item_name_en, quantity/)
  }
  assert.deepEqual(active.filters.status,['ready_for_pickup','out_for_delivery'])
  assert.deepEqual(active.sort, ['ready_at','created_at'])
  assert.equal(completed.filters.status, 'completed')
  assert.equal(completed.since[0],'completed_at')
  assert.equal(completed.limit,50)
  completed.resolve({data:[{id:2,items:[]}]})
  active.resolve({data:[{id:1,items:[{quantity:2}]}]})
  assert.deepEqual(await result,[{id:1,items:[{quantity:2}]},{id:2,items:[]}])
})

test('kitchen loads table, dishes and live tickets together', async () => {
  const db = database()
  const result = api.loadKitchenOrders(db)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(db.calls.length,1)
  const [query] = db.calls
  assert.deepEqual(query.filters.status,['approved','preparing'])
  assert.match(query.columns,/items:order_items/)
  assert.match(query.columns,/dining_tables/)
  query.resolve({data:[{customer_name:'Test Person', dining_tables:{table_number:7},items:[{quantity:2}]}]})
  const [row] = await result
  assert.equal(row.customer_first_name,'Test')
  assert.equal(row.table_number,7)
  assert.equal(row.items[0].quantity,2)
})
