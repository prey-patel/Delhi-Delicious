'use server'

import { createAdminClient } from '@/lib/supabase/admin'
import { savePushSubscription, removePushSubscription } from '@/lib/push/subscriptions'
import { headers } from 'next/headers'
import { validateUserAccess } from '@/lib/auth/guards'
import { allowedEndpoint, normalize, type Preferences } from '@/lib/push/policy'


async function access(){
  const user=await validateUserAccess()
  if(!['owner','manager','kitchen'].includes(user.role)) throw Error('Unauthorized')
  return {...user, db:createAdminClient()}
}
const configured=()=>Boolean(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY)

export async function deviceState(endpoint:string,previous:string|null) {
  const {db,userId}=await access()
  if(!configured()) return 'configuration'
  if(!endpoint&&!previous) return 'off'
  const devices=db.from('push_subscriptions').select('is_active,disabled_reason,endpoint,preferences').eq('user_id',userId)
  const {data,error}=await (previous?devices.eq('id',previous):devices.eq('endpoint',endpoint)).maybeSingle()
  if(error) throw error
  if(!data || (!data.is_active && data.disabled_reason!=='expired')) return 'off'
  if(!data.is_active || data.endpoint!==endpoint || !data.preferences?.version) return previous?'repair':'off'
  return 'ready'
}

export async function subscribeToPushAction(
  subscription:{ endpoint:string; keys:{p256dh:string;auth:string} },
  previous:string|null, repair:boolean
) {
  const {db,userId,role}=await access()
  if(!configured()|| !allowedEndpoint(subscription.endpoint) ||
     !/^[\w-]{87}$/.test(subscription.keys.p256dh)||!/^[\w-]{22}$/.test(subscription.keys.auth)) throw Error('Invalid subscription')
  const ua=(await headers()).get('user-agent')||''
  const label=ua.match(/iPhone|iPad|Android|Windows|Macintosh|Linux/i)?.[0]||'Browser'
  const {data:old,error}=await db.from('push_subscriptions').select('id,preferences,is_active,disabled_reason,endpoint')
    .eq('user_id',userId).eq(previous?'id':'endpoint',previous||subscription.endpoint).maybeSingle()
  if(error || (repair && (!old || (!old.is_active && old.disabled_reason!=='expired')))) throw Error('Registration unavailable')
  const saved=await savePushSubscription(userId,role,subscription,ua,label,normalize(old?.preferences||{}))
  if(!saved.id) throw Error('Registration failed')
  if(old && old.id!==saved.id) await removePushSubscription(old.endpoint,userId)
  return saved.id
}

export async function unsubscribeFromPushAction(endpoint:string){
  const {userId}=await validateUserAccess()
  return removePushSubscription(endpoint,userId)
}

export async function getAlertPanel(){
  const {db,userId,role}=await access()
  let devices=db.from('push_subscriptions').select('id,user_id,device_label,role,is_active,disabled_reason,last_used_at,preferences,created_at').order('created_at',{ascending:false})
  let logs=db.from('push_notification_logs').select('id,status,error_message,created_at,metadata,role_target').order('created_at',{ascending:false}).limit(15)
  if(role!=='owner'){
    devices=devices.eq('user_id',userId)
    logs=logs.eq('recipient_user_id',userId)
  }
  const [d,l,c]=await Promise.all([devices,logs,db.from('alert_runtime').select('interval_sec,owner_sec,last_run').single()])
  if(d.error||l.error||c.error) throw Error('Alert setup incomplete')
  return {devices:d.data,logs:l.data,config:c.data,owner:role==='owner',userId}
}

export async function updateDevice(id:string,p:Preferences|null,label=''){
  const {db,userId,role}=await access()
  let q=db.from('push_subscriptions').update(p?{preferences:normalize(p),device_label:label.trim().slice(0,40)||'Browser'}:
    {is_active:false,disabled_reason:'revoked'}).eq('id',id)
  if(role!=='owner'||p) q=q.eq('user_id',userId)
  const {error}=await q.select('id').single()
  if(error) throw error
}

export async function setSchedule(interval:number,owner:number){
  const {db,role}=await access()
  if(role!=='owner') throw Error('Unauthorized')
  const {error}=await db.from('alert_runtime').update({interval_sec:interval,owner_sec:owner}).eq('singleton',true)
  if(error) throw error
}

export async function testDevice(id:string){
  const {db,userId}=await access()
  const {data}=await db.from('push_subscriptions').select('id').eq('id',id).eq('user_id',userId).eq('is_active',true).single()
  if(!data) throw Error('Inactive device')
  const {error}=await db.from('alert_jobs').insert({kind:'test',entity_id:id,due_at:new Date(Date.now()+6000).toISOString()})
  if(error) throw error
}
