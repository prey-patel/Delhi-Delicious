const test=require('node:test')
const assert=require('node:assert/strict')
const ts=require('typescript')
const fs=require('node:fs')
const api={}
const js=ts.transpileModule(fs.readFileSync('lib/table-service.ts','utf8'),{compilerOptions:{
  module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022
}}).outputText
new Function('exports',js)(api)
const {calculateBill,tableState,singleBill}=api
const ticket={id:'a',status:'approved',payment_status:'pending',total_amount:40,
  order_items:[{id:'fish',quantity:2,unit_price:20}]}
test('Only unpaid, non-void tickets from the shared check count',()=>{
  const result=calculateBill([ticket,{...ticket,status:'cancelled'},{...ticket,status:'rejected'},
    {...ticket,payment_status:'paid'},{...ticket,id:'b'}],singleBill)
  assert.deepEqual(result.shares,[8000])
  assert.deepEqual(result.ids,['a','b'])
  assert.equal(calculateBill([],singleBill).valid,false)
})
test('Equal shares preserve every grosz for all party sizes',()=>{
  for(let n=2;n<=30;n++){
    const {shares}=calculateBill([ticket],{mode:'equal',people:n})
    assert.equal(shares.reduce((a,b)=>a+b),4000)
    assert.ok(Math.max(...shares)-Math.min(...shares)<=1)
  }
})
test('Each portion can go to a different guest, totals must match the server',()=>{
  const bill={mode:'items',people:2,seats:{'fish-1':1}}
  assert.deepEqual(calculateBill([ticket],bill).shares,[2000,2000])
  assert.equal(calculateBill([{...ticket,total_amount:42}],bill).valid,false)
  assert.equal(calculateBill([ticket],{...bill,seats:{}}).valid,false)
  assert.throws(()=>calculateBill([ticket],{...bill,seats:{'fish-1':2}}))
  assert.throws(()=>calculateBill([ticket],{...bill,people:-1}))
})
test('Payment takes precedence over occupied and upcoming reservations',()=>{
  assert.equal(tableState(false,false,false,true),'free')
  assert.equal(tableState(false,true,false,true),'reserved')
  assert.equal(tableState(true,true,false,true),'occupied')
  assert.equal(tableState(true,true,true,true),'payment')
  assert.equal(tableState(false,false,false,false),'disabled')
})
