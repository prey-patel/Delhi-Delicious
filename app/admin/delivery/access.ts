'use server';
import {requirePermission} from '@/lib/auth/guards';
import {createAdminClient} from '@/lib/supabase/admin';
import {loadDeliveryOrders} from '@/lib/admin/live-orders';
import {z} from 'zod';

export async function deliveryQueue(){
  const user=await requirePermission('drive','dispatch');
  return loadDeliveryOrders(createAdminClient(),user.permissions.includes('dispatch')?undefined:user.userId);
}

export async function drivers(){
  await requirePermission('dispatch');
  const db=createAdminClient();
  const {data,error}=await db.from('profiles').select('id,full_name').eq('is_active',true).neq('role','owner');
  if(error)throw error;
  const result=await db.rpc('team_access',{p_ids:data.map(u=>u.id)});
  if(result.error)throw result.error;
  const ids=new Set(result.data.filter((u:any)=>u.permissions.includes('drive')).map((u:any)=>u.user_id));
  return data.filter(u=>ids.has(u.id));
}

export async function assignDriver(id:string,target:string|null,previous:string|null){
  const actor=await requirePermission('dispatch');
  const db=createAdminClient();
  if(target!==null && !(await drivers()).some(d=>d.id===z.string().uuid().parse(target)))return false;
  const change=db.from('orders').update({assigned_driver_id:target})
    .eq('id',z.string().uuid().parse(id)).eq('order_type','delivery').in('status',['ready_for_pickup','out_for_delivery']);
  const {data,error}=await (previous?change.eq('assigned_driver_id',previous):change.is('assigned_driver_id',null))
    .select('id,status').maybeSingle();
  if(!data||error)return false;
  const assignment=crypto.randomUUID()
  const audit=await db.from('team_audit').insert({actor:actor.userId,event:'dispatch.assign',subject:id,details:{driver:target,previous,assignment}});
  if(audit.error)console.warn('Dispatch assignment audit unavailable',audit.error.code)
  if(target&&target!==previous&&data.status==='out_for_delivery'){
    try{
      const {notifyDriverHandoff}=await import('@/lib/push/dispatch-order-push')
      const result=await notifyDriverHandoff(id,target,assignment)
      if(!result.sent)console.warn('No driver device confirmed a handoff send',assignment)
    }catch{console.warn('Driver handoff notification unavailable',assignment)}
  }
  if(target && data.status==='ready_for_pickup'){
    const {dispatchOrderPush}=await import('@/lib/push/dispatch-order-push');
    await dispatchOrderPush(id,'delivery-ready').catch(()=>undefined);
  }
  return true;
}
