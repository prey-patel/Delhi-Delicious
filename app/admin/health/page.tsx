import {redirect} from 'next/navigation'
import {cookies} from 'next/headers'
import {createClient} from '@/lib/supabase/server'
import {createAdminClient} from '@/lib/supabase/admin'
import HealthPanel from './panel'

export const dynamic='force-dynamic'

export default async function HealthPage(){
  const db=await createClient()
  const {data:{user},error}=await db.auth.getUser()
  if(error||!user) redirect('/admin/login')
  const {data:staff}=await db.from('profiles').select('role,is_active').eq('id',user.id).single()
  if(!staff?.is_active||!['owner','manager'].includes(staff.role))redirect('/admin/login')
  const pl=(await cookies()).get('NEXT_LOCALE')?.value!=='en'
  // Only aggregated counts go to the client. Never send endpoints, logs or credentials.
  const admin=createAdminClient()
  const since=new Date(Date.now()-86400000).toISOString()
  const older=new Date(Date.now()-300000).toISOString()
  async function count(query:PromiseLike<{count:number|null;error:unknown}>){
    try{
      const result=await query
      return result.error?null:result.count
    }catch{return null}
  }
  const exact={head:true,count:'exact'} as const
  const [devices,pushFailures,emailFailures,waiting,stalled]=await Promise.all([
    count(admin.from('push_subscriptions').select('id',exact).eq('is_active',true)),
    count(admin.from('push_notification_logs').select('id',exact).eq('status','failed').gte('created_at',since)),
    count(admin.from('email_logs').select('id',exact).eq('status','failed').gte('created_at',since)),
    count(admin.from('orders').select('id',exact).eq('status','pending').lt('created_at',older)),
    count(admin.from('push_notification_logs').select('id',exact).eq('status','pending').lt('created_at',older).gte('created_at',since))
  ])
  return <HealthPanel pl={pl} data={{devices,pushFailures,emailFailures,waiting,stalled,at:Date.now()}}/>
}
