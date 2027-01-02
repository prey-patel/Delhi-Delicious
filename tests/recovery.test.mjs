import test from 'node:test'
import assert from 'node:assert/strict'
import {canClaim,freshOrder} from '../lib/orders/offline.ts'
import {tender} from '../app/admin/orders/new/pos.ts'
test('abandoned claim is recoverable without extending the two minute food window',()=>{
 const row={createdAt:0,syncingAt:10000,status:'syncing'}
 assert.equal(canClaim(row,39999),false)
 assert.equal(canClaim(row,40000)&&freshOrder(0,100,40000),true)
 assert.equal(canClaim({...row,status:'failed'},50000),false)
 assert.equal(freshOrder(0,100,120000),false)
 assert.equal(canClaim({createdAt:0,status:'syncing'},30000),true)
})
test('fully discounted POS ticket never collects money',()=>{
 assert.deepEqual(tender(0,'cash','',''),{cash:0,card:0,change:0})
 assert.equal(tender(0,'cash','10',''),null)
 assert.equal(tender(0,'split','',''),null)
 assert.deepEqual(tender(1500,'split','10','5'),{cash:500,card:1000,change:500})
})

import {beginIntent,finishIntent} from '../lib/orders/intent.ts'
test('a lost response survives a reload, while a changed or completed order gets a fresh ID',async()=>{
 let raw=null
 const db={getItem:()=>raw,setItem:(key,v)=>raw=v,removeItem:()=>raw=null}
 const payload={idempotency_key:crypto.randomUUID(),customer_name:'Private guest',items:[{id:2}]}
 const id=await beginIntent(payload,2500,db,0)
 assert.ok(!raw.includes('Private guest'))
 assert.equal(await beginIntent({...payload,idempotency_key:crypto.randomUUID()},2500,db,42000),id)
 const next=await beginIntent(payload,2600,db,43000)
 assert.notEqual(next,id)
 finishIntent(id,db)
 assert.equal(await beginIntent(payload,2600,db,44000),next)
 finishIntent(next,db)
 const other=await beginIntent(payload,2600,db,45000)
 assert.notEqual(other,next)
 assert.notEqual(await beginIntent(payload,2600,db,165000),other)
})
