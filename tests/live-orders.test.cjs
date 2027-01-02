const test = require('node:test')
const assert = require('node:assert/strict')
const ts = require('typescript')
const fs = require('node:fs')
const api = {}
const code = fs.readFileSync('lib/admin/live-orders.ts', 'utf8')
const warsaw={}
new Function('exports',ts.transpileModule(fs.readFileSync('lib/time/warsaw.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(warsaw)
new Function('exports','require', ts.transpileModule(code, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
}).outputText)(api,id=>{assert.equal(id,'../time/warsaw');return warsaw})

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
  assert.equal(completed.since[1],warsaw.getWarsawDayUtcBounds(warsaw.getWarsawDateStr()).startUtcIso)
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

test('kitchen board loads active tickets plus served rounds for active dine-in sessions only', async () => {
  const calls = []
  const db = {
    from(table) {
      assert.equal(table, 'orders')
      const req = { filters: {}, sort: [] }
      return {
        select(columns) { req.columns = columns; return this },
        eq(k, v) { req.filters[k] = v; return this },
        in(k, v) { req.filters[k] = v; return this },
        order(k) { req.sort.push(k); return this },
        then(resolve) {
          calls.push(req)
          if (calls.length === 1) {
            resolve({
              data: [
                {
                  id: 'r2',
                  reference_code: 'Q-222222',
                  status: 'approved',
                  order_type: 'dine_in',
                  table_session_id: 'sess-1',
                  customer_name: 'Anna Nowak',
                  dining_tables: { table_number: 1 },
                  items: [],
                },
                {
                  id: 'del-1',
                  reference_code: 'D-333333',
                  status: 'preparing',
                  order_type: 'delivery',
                  table_session_id: null,
                  customer_name: 'Jan',
                  dining_tables: null,
                  items: [],
                },
              ],
            })
          } else {
            resolve({
              data: [
                {
                  id: 'r1',
                  reference_code: 'Q-111111',
                  status: 'ready_for_pickup',
                  order_type: 'dine_in',
                  table_session_id: 'sess-1',
                  customer_name: 'Anna Nowak',
                  dining_tables: { table_number: 1 },
                  items: [],
                },
              ],
            })
          }
        },
      }
    },
  }

  const rows = await api.loadKitchenBoardOrders(db)
  assert.equal(calls.length, 2)
  assert.deepEqual(calls[1].filters.order_type, 'dine_in')
  assert.deepEqual(calls[1].filters.table_session_id, ['sess-1'])
  assert.deepEqual(calls[1].filters.status, ['ready_for_pickup', 'completed'])
  assert.deepEqual(rows.map((r) => r.id), ['r1', 'r2', 'del-1'])
})
