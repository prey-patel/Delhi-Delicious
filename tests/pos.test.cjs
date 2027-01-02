const test=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
function load(file,mocks={}){
 const exports={}
 const js=ts.transpileModule(fs.readFileSync(file,'utf8'),{fileName:file,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
 new Function('exports','require',js)(exports,id=>mocks[id]??require(id))
 return exports
}
const pos=load('app/admin/orders/new/pos.ts')
const {summarizeFinancialOrders}=load('lib/orders/financials.ts')
test('POS renders both languages and keeps non-table controls out of waiter mode',()=>{
 const {renderToStaticMarkup}=require('react-dom/server')
 const {createElement}=require('react')
 for(const full of [true,false]){
   const ui=load('app/admin/orders/new/manual-order-form.tsx',{
     './pos':pos,'./actions':{},'@/lib/admin/menu-name':load('lib/admin/menu-name.ts'),
     'lucide-react':new Proxy({},{get:()=>()=>null}),
     'next/navigation':{useRouter:()=>({refresh(){}})},
     'next-intl':{useLocale:()=>full?'en':'pl'}
   })
   const html=renderToStaticMarkup(createElement(ui.default,{full,user:'test',categories:[],
     menu:[{id:'one',name_en:'Rice',name_pl:'Ryż',price:15,is_available:true}]}))
   assert.match(html,full?/Rice/:/Ryż/)
   if(full)assert.match(html,/Delivery/)
   else {assert.match(html,/Wybierz stolik/);assert.doesNotMatch(html,/Dostawa|Na wynos|Telefon/)}
 }
})
test('POS amounts in grosz, change, split and insufficient cash',()=>{
 assert.deepEqual(pos.tender(10005,'split','100','50,01'),{cash:5001,card:5004,change:4999})
 assert.deepEqual(pos.tender(1999,'cash','20',''),{cash:1999,card:0,change:1})
 assert.deepEqual(pos.tender(1999,'card','',''),{cash:0,card:1999,change:0})
 for(const value of ['0','-1','1.235','100.06','100.05','2e1',''])assert.equal(pos.tender(10005,'split','',value),null)
 assert.equal(pos.tender(10005,'cash','100',''),null)
})
test('POS custom portions remain separate and quantity is capped per dish',()=>{
 const first=pos.addDish([],'naan')
 first[0].customer_notes='No garlic'
 const next=pos.addDish(first,'naan')
 assert.equal(next.length,2)
 next[1].quantity=49
 assert.equal(pos.addDish(next,'naan'),next)
})
test('cash and card totals count the split sale once',()=>{
 const result=summarizeFinancialOrders([{payment_status:'paid',status:'completed',total_amount:55.25,payment_method:'split_cash_card',pos_cash:'20.00',pos_card:35.25}])
 assert.equal(result.paidCashTotal,20)
 assert.equal(result.paidCardTotal,35.25)
 assert.equal(result.paidRevenue,55.25)
})
test('POS checks role and rejects unverified totals before writing',async()=>{
 const permissions=['pos_table']
 let calls=0
 const api=load('app/admin/orders/new/actions.ts',{
  'next/server':{},'next/cache':{},'@/lib/auth/guards':{requirePermission:async(...keys)=>{
   if(!keys.some(k=>permissions.includes(k)))throw Error('Denied')
   return {userId:'employee'}
  }},'@/lib/supabase/admin':{createAdminClient:()=>{calls++}},
  '@/lib/orders/promotions':{offerQuote:async()=>({discount:0})},'@/lib/orders/pricing':{calculateOrderTotalServerSide:async()=>({totalAmount:10})},
  '@/lib/orders/route-proof':{},'@/lib/delivery/distance':{},'@/lib/email/send-order-emails':{},
  '@/lib/push/dispatch-order-push':{},'@/lib/tracking':{},'./pos':pos
 })
 const id=crypto.randomUUID()
 const sale={...pos.blank('takeaway'),lines:pos.addDish([],id),paid:true,method:'cash',received:'',portion:'',ticket:id,expected:1}
 await assert.rejects(api.createManualOrderAction(sale),/Denied/)
 await assert.rejects(api.findCustomer('123456789'),/Denied/)
 assert.equal((await api.createManualOrderAction({...sale,mode:'dine_in'})).error,'invalid')
 permissions.push('pos')
 assert.equal((await api.createManualOrderAction(sale)).error,'price')
 assert.equal((await api.createManualOrderAction({...sale,expected:1000,received:'9'})).error,'payment')
 assert.equal(calls,0)
})

test('POS links unpaid rounds to each active session even without a nested relationship',async()=>{
 const rows={dining_tables:[{id:'a',table_number:1},{id:'b',table_number:2},{id:'c',table_number:3}],
   table_sessions:[{table_id:'a',id:'A'},{table_id:'b',id:'B'}],
   orders:[{table_session_id:'A',total_amount:'12.99'},{table_session_id:'B',total_amount:8},{table_session_id:'A',total_amount:9.01}]}
 const db={from(name){return {data:rows[name],select(){return this},eq(){return this},order(){return this},
   in(field,ids){assert.deepEqual(ids,['A','B']);return this},
   neq(field,value){assert.deepEqual([field,value],['payment_status','paid']);return this},
   not(field,op,value){assert.match(value,/cancelled.*rejected/);return this}}}}
 const api=load('app/admin/orders/new/actions.ts',{
  'next/server':{},'next/cache':{},'@/lib/auth/guards':{requirePermission:async()=>({userId:'waiter'})},
  '@/lib/supabase/admin':{createAdminClient:()=>db},'@/lib/orders/promotions':{offerQuote:async()=>({discount:0})},'@/lib/orders/pricing':{},
  '@/lib/orders/route-proof':{},'@/lib/delivery/distance':{},'@/lib/email/send-order-emails':{},
  '@/lib/push/dispatch-order-push':{},'@/lib/tracking':{},'./pos':pos
 })
 assert.deepEqual((await api.listTables()).map(t=>t.balance),[2200,800,0])
})
