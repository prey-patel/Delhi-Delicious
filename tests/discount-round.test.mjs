import test from 'node:test'
import assert from 'node:assert/strict'
import {calculateBill} from '../lib/table-service.ts'
const ticket=(total_amount, prices=[25,15])=>({total_amount,id:'a',status:'served',payment_status:'unpaid',order_items:prices.map((unit_price,i)=>({id:String(i),unit_price,quantity:1}))})
const bill={mode:'items',people:2,seats:{'1-0':1}}
test('split discounted rounds without transferring costs between rounds',()=>{
 assert.deepEqual(calculateBill([ticket(36)],bill).shares,[2250,1350])
 assert.deepEqual(calculateBill([ticket(36),ticket(40)],bill).shares,[4750,2850])
 assert.deepEqual(calculateBill([ticket(36)],{...bill,mode:'equal'}).shares,[1800,1800])
 assert.equal(calculateBill([ticket(41)],bill).valid,false)
 assert.throws(()=>calculateBill([ticket(36)],{...bill,seats:{'1-0':2}}))
})
test('conserve grosz, ignore settled tickets and keep ties stable',()=>{
 for(let due=2;due<=4000;due++){
  const t=ticket(due/100,[20,20])
  const a=calculateBill([t,{...t,payment_status:'paid'},{...t,status:'cancelled'}],bill)
  assert.equal(a.valid,true)
  assert.deepEqual(a.shares,[Math.ceil(due/2),Math.floor(due/2)])
  t.order_items.reverse()
  assert.deepEqual(calculateBill([t],bill).shares,a.shares)
 }
})
