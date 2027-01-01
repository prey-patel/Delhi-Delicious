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
