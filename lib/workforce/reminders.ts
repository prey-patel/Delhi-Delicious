import {snapshot} from './store'
import {notices} from './model'
import {createAdminClient} from '@/lib/supabase/admin'
import {sendFcmDataMessage} from '@/lib/push/fcm'
import {sendWebPush} from '@/lib/push/web-push'

export async function remind(){
 const db=createAdminClient()
 const now=Date.now()
 const {data:lease,error}=await db.from('workforce_sites').update({next_run:new Date(now+60000).toISOString()})
   .eq('enabled',true).or('next_run.is.null,next_run.lt.'+new Date(now).toISOString()).select('id')
 if(error)throw error
 if(!lease?.length)return
 const {site,people,rows}=await snapshot()
 if(!rows.find(r=>r.kind==='policy')?.notify)return
 const due=notices(rows,people,now).filter(n=>people.some(u=>u.id===n.recipient&&u.is_active))
 if(!due.length)return
 const table=()=>db.from('workforce_notices')
 const {data:jobs,error:err}=await table().upsert(due.map(({recipient,key})=>({recipient,key,site:site.id})),{ignoreDuplicates:true}).select('key,recipient')
 if(err)throw err
 const users=Array.from(new Set(jobs.map(j=>j.recipient)))
 if(!users.length)return
 const {data:devices,error:subError}=await db.from('push_subscriptions').select('user_id,transport,endpoint,p256dh,auth,fcm_token').eq('is_active',true).in('user_id',users)
 if(subError)throw subError
 await Promise.all(users.map(async id=>{
   const title='Delhi Delicious · Zespół / Team',body='Sprawdź grafik i czas pracy · Check your shift and attendance'
   const data={title,body,kind:'workforce',action:'NOTICE',clickPath:'/admin/workforce',url:'/admin/workforce',alertKey:'workforce-'+now,sentAt:new Date(now).toISOString()}
   const results=await Promise.allSettled(devices.filter(d=>d.user_id===id).map(async d=>{
      if(d.transport==='fcm')return (await sendFcmDataMessage({token:d.fcm_token,data,ttlSeconds:300})).ok
      await sendWebPush({endpoint:d.endpoint,keys:{auth:d.auth,p256dh:d.p256dh}},title,body,data)
      return true
   }))
   if(results.some(r=>r.status==='fulfilled'&&r.value))await table().update({delivered:true}).eq('site',site.id).eq('recipient',id).in('key',jobs.filter(j=>j.recipient===id).map(j=>j.key))
 }))
}
