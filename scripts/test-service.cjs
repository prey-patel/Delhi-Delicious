// Run with node scripts/test-service.cjs. Only in-memory I/O is allowed.
const fs = require('node:fs')
const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')
const ts = require('typescript')
const events = []
const rows = { operational_status: [{dine_in_ordering_enabled:true, reservations_enabled:true, takeaway_enabled:true, delivery_enabled:true}] }
function from(table) {
  const records = rows[table] ??= []
  const filters = []
  let patch, inserted, one = false
  return {
    select(){return this},
    eq(key,value){filters.push(r=>r[key]===value);return this},
    in(key,values){filters.push(r=>values.includes(r[key]));return this},
    insert(value){inserted=[value].flat().map(r=>({id:randomUUID(),token:randomUUID(),...r}));return this},
    update(value){patch=value;return this},
    single(){one=true;return this}, maybeSingle(){one=true;return this},
    then(resolve){
      if(inserted) records.push(...inserted)
      const found=inserted||records.filter(r=>filters.every(test=>test(r)))
      if(patch) found.forEach(r=>Object.assign(r,patch))
      resolve({data:structuredClone(one?found[0]??null:found),error:null})
    }
  }
}
const db={from}
const guards=async()=> 'test-admin'
const stubs={
  'server-only':{},'next/cache':{revalidatePath(){},revalidateTag(){}},
  'next/headers':{headers:async()=>new Headers()},
  '@/lib/supabase/admin':{createAdminClient:()=>db},'@/lib/supabase/server':{createClient:async()=>db},
  '@/lib/supabase/menu':{},'@/lib/auth/guards':{validateAdminAccess:guards,validateDeliveryAccess:guards,validateKdsAccess:guards},
  '@/lib/security/rate-limit':{isRateLimited:async()=>({limited:false})},
  '@/lib/delivery/distance':{calculateDeliveryDistance:async()=>{}},'@/lib/delivery/google-maps':{},
  '@/lib/push/dispatch-order-push':{dispatchOrderPush:async(id,stage)=>events.push(stage)}
}
function load(key){
  if(Object.hasOwn(stubs,key))return stubs[key]
  if(key.startsWith('@/lib/email/'))return new Proxy({},{get:(_,name)=>async()=>events.push(name)})
  if(['crypto','zod'].includes(key))return require(key)
  assert.match(key,/^@(\/app\/|\/lib\/(validation\/|orders\/pricing$))/)
  const src=fs.readFileSync(key.slice(2)+'.ts','utf8')
  const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText
  const out={}
  new Function('exports','require','process',js)(out,load,{env:{ORDER_IP_HASH_SECRET:'fixture',RESERVATION_IP_HASH_SECRET:'fixture'}})
  return out
}
const admin=path=>load('@/app/admin/'+path+'/actions')
const site=path=>load('@/app/[locale]/(public)/'+path+'/actions')
async function ok(p){
  const res=await p
  assert.equal(res.success,true,JSON.stringify(res))
  return res
}
async function test(){
  const m=admin('menu'),o=admin('orders'),k=admin('kds'),r=admin('reservations'),tables=admin('tables')
  const dish={category_id:randomUUID(),name_pl:'Ryż',name_en:'Rice',price:25,display_order:0,spiciness:0,is_available:false,is_active:false}
  await ok(m.createMenuItemAction(dish))
  const item=rows.menu_items[0]
  assert.equal(item.is_available,false,'new dish availability')
  assert.equal(item.is_active,false,'new dish visibility')
  await ok(m.updateMenuItemAction(item.id,{price:27,is_active:true,is_available:true}))
  assert.equal(item.price,27)
  const customer={customer_name:'Test guest',customer_email:'qa@example.invalid',customer_phone:'000000000',source_language:'en',consent:true}
  const items=[{menu_item_id:item.id,quantity:2}]
  const pickup={...customer,order_type:'takeaway',payment_method:'cash_on_pickup',items}
  const create=site('order').createOrderRequestAction
  const {id}=await ok(create(pickup))
  assert.equal(rows.orders[0].total_amount,54)
  assert.equal(rows.order_items[0].line_total,54)
  await ok(o.confirmOrderAction(id,30))
  assert.ok(rows.orders[0].estimated_time)
  await ok(k.kdsStartPreparingAction(id))
  assert.equal(rows.orders[0].status,'preparing')
  await ok(k.kdsMarkReadyAction(id))
  assert.equal(rows.orders[0].status,'ready_for_pickup')
  await ok(k.kdsMarkReadyAction(id))
  assert.equal(events.filter(n=>n==='sendOrderReadyForPickupCustomerEmail').length,1)
  assert.equal((await o.acceptDeliveryAction(id)).success,false)
  await ok(o.completeOrderAction(id,true))
  assert.equal(rows.orders[0].payment_status,'paid')
  const reject=await ok(create(pickup))
  await ok(o.rejectOrderAction(reject.id,'Closed'))
  assert.equal(rows.orders[1].status,'rejected')
  assert.equal((await k.kdsStartPreparingAction(reject.id)).success,false)
  const {orderId}=await ok(admin('orders/new').createManualOrderAction({...customer,items,customer_language:'en',order_type:'delivery',delivery_address:'Test 12',delivery_postal_code:'05-091',delivery_city:'Zabki',delivery_fee:5,payment_method:'cash_on_delivery',status:'pending',source:'phone'}))
  const delivery=rows.orders[2]
  assert.equal(delivery.total_amount,59)
  assert.equal(delivery.customer_language,'en')
  await ok(o.confirmOrderAction(orderId,35))
  await ok(o.startPreparingOrderAction(orderId))
  await ok(o.markOrderReadyAction(orderId))
  assert.equal((await o.completeOrderAction(orderId,true)).success,false)
  assert.equal(delivery.status,'ready_for_pickup')
  await ok(o.acceptDeliveryAction(orderId))
  assert.equal(delivery.status,'out_for_delivery')
  await ok(o.completeOrderAction(orderId,true))
  assert.equal(delivery.status,'completed')
  await ok(tables.createTableAction(7,4,'Test'))
  const table=rows.dining_tables[0]
  const booking={...customer,reservation_date:new Date(Date.now()+172800000).toISOString().slice(0,10),reservation_time:'17:00',guests_count:3,privacy_policy_version:'1'}
  await ok(site('reservations').createReservationRequestAction(booking))
  const reservation=rows.reservations[0]
  await ok(r.confirmReservationAction(reservation.id,table.id))
  assert.equal(reservation.table_id,table.id)
  await ok(r.completeReservationAction(reservation.id))
  assert.equal(reservation.status,'completed')
  const dine=site('table').createDineInOrderAction
  const qr={...customer,items,order_type:'dine_in',payment_method:'cash_at_table',table_qr_token:table.qr_token}
  assert.ok((await require('qrcode').toDataURL('https://example.invalid/pl/table/'+qr.table_qr_token)).startsWith('data:image/png'))
  await ok(tables.regenerateQrTokenAction(table.id))
  assert.equal((await dine(qr)).success,false)
  const session=await ok(dine({...qr,table_qr_token:table.qr_token}))
  assert.equal(session.tableNumber,7)
  await ok(tables.closeTableSessionAction(session.tableSessionId))
  assert.equal(rows.orders.at(-1).status,'completed')
  await ok(m.updateMenuItemAction(item.id,{is_available:false}))
  await assert.rejects(load('@/lib/orders/pricing').calculateOrderTotalServerSide(items,'takeaway'), /unavailable/)
  for(const name of ['pending-admin','approved-kds','sendOrderApprovedCustomerEmail','sendOrderRejectedCustomerEmail','sendOrderDeliveredCustomerEmail','sendReservationConfirmedCustomerEmail','sendOrderReadyForPickupCustomerEmail'])assert.ok(events.includes(name),name)
  console.log('Passed: dish lifecycle, pickup, rejection, delivery, reservation, table QR and notification routing')
}
test().catch(error=>{console.error(error);process.exitCode=1})

