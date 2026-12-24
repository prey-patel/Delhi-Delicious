import { createAdminClient } from '@/lib/supabase/admin'
import { getActiveSubscriptionsForRoles, updateSubscriptionLastUsed, type PushSubscriptionDb } from './subscriptions'
import { sendWebPush } from './web-push'
import { eligible, normalize, type Kind } from './policy'

export type PushEventType = 'pending-admin' | 'approved-kds'
type Message = {title:string; body:string; clickPath:string}
export async function deliver(sub:PushSubscriptionDb, kind:Kind, id:string, slot:number, msg:Message) {
  const db=createAdminClient()
  const key=[kind,id,slot,sub.id].join(':')
  const logs=()=>db.from('push_notification_logs')
  const {data,error}=await logs().insert({
    event_key:key, entity_type:kind.startsWith('reservation')?'reservation':kind==='test'?'device':'order',
    entity_id:id,recipient_user_id:sub.user_id,role_target:sub.role,status:'pending',
    metadata:{subscriptionId:sub.id,phase1:true,kind,slot}
  }).select('id').single()
  let log=data
  if(error){
    if(error.code!=='23505') throw error
    // Atomic retry claim. A live concurrent sender or a completed slot wins.
    const retry=await logs().update({status:'pending',created_at:new Date().toISOString(),error_message:null})
      .eq('event_key',key).eq('recipient_user_id',sub.user_id)
      .or('status.eq.failed,and(status.eq.pending,created_at.lt.'+new Date(Date.now()-20000).toISOString()+')')
      .select('id').maybeSingle()
    if(retry.error) throw retry.error
    log=retry.data
    if(!log) return false
  }
  if(!log) throw Error('Missing send record')
  try {
    await sendWebPush({endpoint:sub.endpoint,keys:{auth:sub.auth,p256dh:sub.p256dh}},
      msg.title,msg.body,{clickPath:msg.clickPath,tag:kind+'-'+id,vibrate:sub.preferences?.vibration!==false})
  } catch(e) {
    const code=(e as {statusCode?:number}).statusCode
    await logs().update({status:'failed',error_message:code?'HTTP '+code:'Push configuration or network error'}).eq('id',log.id)
    if(code===404||code===410){
      await db.from('push_subscriptions').update({is_active:false,disabled_reason:'expired'}).eq('id',sub.id).eq('endpoint',sub.endpoint)
      return false
    }
    throw Error('Push delivery failed')
  }
  await logs().update({status:'sent',sent_at:new Date().toISOString()}).eq('id',log.id)
  await updateSubscriptionLastUsed(sub.id)
  return true
}

export async function dispatchEvent(id:string,kind:Kind,slot=0,ownerSec=90) {
  const db=createAdminClient()
  const kitchen=kind==='approved-kds'
  const reservation=kind.startsWith('reservation')
  const cancelled=kind.endsWith('-cancelled')
  const subs=await getActiveSubscriptionsForRoles(kitchen||kind==='test'?['owner','manager','kitchen']:['owner','manager'])
  if(kind==='test'){
    const sub=subs.find(s=>s.id===id)
    const sent=sub && await deliver(sub,kind,id,slot,{
      title:'Delhi Delicious · Test',body:'Background notifications are working on this device.',clickPath:'/admin/orders'
    })
    return {done:true,count:sent?1:0,failed:false}
  }
  // Read the current state after resolving recipients, including for retries.
  const {data:row,error}=reservation
    ? await db.from('reservations').select('id,status').eq('id',id).maybeSingle()
    : await db.from('orders').select('id,status,order_type,total_amount').eq('id',id).maybeSingle()
  if(error) throw error
  if(!row || row.status!==(kitchen?'approved':cancelled?'cancelled':'pending')) return {done:true,count:0,failed:false}
  const order='order_type' in row && 'total_amount' in row?row:{order_type:'',total_amount:0}
  const ref='#'+id.slice(0,8).toUpperCase()
  const clickPath=reservation?'/admin/reservations':kitchen?'/admin/kds':'/admin/orders/'+id
  const body=reservation?'Open reservations for details':kitchen?'Ready for preparation':
    [order.order_type==='delivery'?'Delivery':order.order_type==='takeaway'?'Takeaway':'Dine-in',Number(order.total_amount).toFixed(2)+' PLN',cancelled?'Cancelled':'Awaiting confirmation'].join(' · ')
  const results=await Promise.allSettled(subs.filter(s=>eligible(normalize(s.preferences||{}),kind,slot)).map(s=>{
    const label=cancelled?(reservation?'Reservation cancelled':'Order cancelled'):reservation?'New reservation':
      kitchen?'Kitchen order':slot>=ownerSec && s.role==='owner'?'Owner attention needed':slot>=60?'Urgent order':slot?'Order reminder':'New order'
    return deliver(s,kind,id,slot,{title:'Delhi Delicious · '+label+' '+ref,body,clickPath})
  }))
  return {done:kind!=='pending-admin',count:results.filter(r=>r.status==='fulfilled'&&r.value).length,failed:results.some(r=>r.status==='rejected')}
}

export async function dispatchOrderPush(orderId:string,eventType:PushEventType){
  try {
    const result=await dispatchEvent(orderId,eventType)
    return {success:!result.failed,dispatchedCount:result.count}
  } catch {
    console.error('Order push unavailable')
    return {success:false,dispatchedCount:0}
  }
}
