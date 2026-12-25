'use server'
import {z} from 'zod'
import {after} from 'next/server'
import {headers} from 'next/headers'
import {createAdminClient} from '@/lib/supabase/admin'
import {calculateBill,serviceLabels} from '@/lib/table-service'
import {getActiveSubscriptionsForRoles} from '@/lib/push/subscriptions'
import {sendWebPush} from '@/lib/push/web-push'
import {hashRateLimitIdentifier,isRateLimited} from '@/lib/security/rate-limit'
import {addDaysWarsaw,getDayOfWeekWarsaw,getWarsawParts,isTimeInWindow} from '@/lib/time/warsaw'

const tokenSchema=z.string().min(8).max(128)
const input=z.object({
  token:tokenSchema, session:z.string().uuid().nullable(),
  kind:z.enum(['waiter','water','bill','feedback']),
  rating:z.number().int().min(1).max(5).optional(),
  note:z.string().trim().max(300).optional(),
  bill:z.object({mode:z.enum(['together','equal','items']),people:z.number().int().min(1).max(30),
    seats:z.record(z.number().int().min(0).max(29))}).optional(),
  total:z.number().int().optional(), ids:z.array(z.string().uuid()).optional()
})
async function tableFor(token:string){
  const {data,error}=await createAdminClient().from('dining_tables').select('id,table_number')
    .eq('qr_token',tokenSchema.parse(token)).eq('is_active',true).maybeSingle()
  if(error||!data) throw Error('Table unavailable')
  return data
}
async function tickets(id:string){
  const {data,error}=await createAdminClient().from('orders')
    .select('id,reference_code,status,created_at,total_amount,payment_method,payment_status,order_items(id,menu_item_id,item_name_pl,item_name_en,quantity,unit_price)')
    .eq('table_session_id',id).order('created_at',{ascending:false})
  if(error) throw error
  return data
}
export async function readVisit(token:string, expected:string|null){
  const table=await tableFor(token)
  const db=createAdminClient()
  const {data,error}=await db.from('table_sessions').select('id').eq('table_id',table.id).eq('status','active').maybeSingle()
  if(error) throw error
  if(!data||expected&&data.id!==expected) return null
  const [orders,requests]=await Promise.all([tickets(data.id),db.from('table_service')
    .select('kind,state,created_at').eq('session_id',data.id).order('created_at',{ascending:false})])
  if(requests.error) throw requests.error
  return {id:String(data.id),orders,requests:requests.data}
}

export async function sendService(raw:z.infer<typeof input>){
  const request=input.parse(raw)
  const {token,kind,session}=request
  const hdrs=await headers()
  const ip=hdrs.get('x-forwarded-for')?.split(',')[0]||hdrs.get('x-real-ip')||'127.0.0.1'
  const secret=process.env.ORDER_IP_HASH_SECRET||process.env.CONTACT_IP_HASH_SECRET
  if(!secret){
    if(process.env.NODE_ENV==='production'){
      console.error('Missing IP hash secret for table service')
      return false
    }
  }
  const rlSecret=secret||'dev-table-service-secret'
  const rlHash=hashRateLimitIdentifier('table_service',rlSecret,`${ip}:${token}`)
  const rl=await isRateLimited(rlHash,'table_service',25,600,{failClosed:false})
  if(rl.limited) return false

  const table=await tableFor(token)
  const db=createAdminClient()
  let visit=session
  let details:Record<string,unknown>={}
  if(kind==='feedback'){
    if(!visit||!request.rating) return false
    const {data}=await db.from('table_sessions').select('closed_at').eq('table_id',table.id).eq('id',visit).maybeSingle()
    if(!data||data.closed_at && Date.parse(data.closed_at)<Date.now()-7200000) return false
    if(!(await tickets(visit)).some(o=>!['cancelled','rejected'].includes(o.status))) return false
    details={rating:request.rating,note:request.note}
  }else{
    const now=getWarsawParts()
    const day=now.dateStr
    const yDay=addDaysWarsaw(day,-1)
    const todayDow=getDayOfWeekWarsaw(day)
    const yDow=getDayOfWeekWarsaw(yDay)
    const time=now.timeMinutes
    const [op,hoursRes,holidaysRes]=await Promise.all([
      db.from('operational_status').select('dine_in_ordering_enabled,dine_in_status').single(),
      db.from('service_hours').select('day_of_week,open_time,close_time,is_closed').eq('service_type','dine_in').in('day_of_week',[todayDow,yDow]),
      db.from('holiday_closures').select('date,affected_service,is_closed,custom_open_time,custom_close_time').in('date',[day,yDay]).in('affected_service',['all','dine_in'])
    ])
    if(!op.data?.dine_in_ordering_enabled||op.data?.dine_in_status==='closed'||holidaysRes.error||hoursRes.error) return false
    const holidays=holidaysRes.data??[]
    const todayHoliday=holidays.find(h=>h.date===day)
    const yesterdayHoliday=holidays.find(h=>h.date===yDay)
    const slots=hoursRes.data??[]
    const todayOpen=todayHoliday
      ?(!todayHoliday.is_closed && !!todayHoliday.custom_open_time && !!todayHoliday.custom_close_time && isTimeInWindow(time,todayHoliday.custom_open_time,todayHoliday.custom_close_time))
      :(()=>{
        const todaySlots=slots.filter(s=>s.day_of_week===todayDow&&!s.is_closed)
        return todaySlots.some(s=>isTimeInWindow(time,s.open_time,s.close_time))
      })()
    const yesterdayCarryover=(()=>{
      if(yesterdayHoliday){
        if(yesterdayHoliday.is_closed) return false
        if(yesterdayHoliday.custom_open_time&&yesterdayHoliday.custom_close_time){
          return isTimeInWindow(time,yesterdayHoliday.custom_open_time,yesterdayHoliday.custom_close_time,true)
        }
      }
      const ySlots=slots.filter(s=>s.day_of_week===yDow&&!s.is_closed)
      return ySlots.some(s=>isTimeInWindow(time,s.open_time,s.close_time,true))
    })()
    if(!todayOpen&&!yesterdayCarryover) return false
    if(kind==='bill'){
      if(!visit||!request.bill) return false
      const current=await readVisit(token,visit)
      if(!current) return false
      const bill=calculateBill(current.orders,request.bill)
      if(!bill.valid||bill.total!==request.total||bill.ids.join()!==request.ids?.join()) return false
      details={total:bill.total,shares:bill.shares,ids:bill.ids,mode:request.bill.mode,
        units:request.bill.mode==='items'?bill.units:[]}
    }
    const {data,error}=await db.rpc('join_dining_visit',{p_table:table.id,p_token:token,p_expected:visit,p_name:null})
    if(error||!data) return false
    visit=data
    const {data:activeDup}=await db.from('table_service').select('id').eq('session_id',visit).eq('kind',kind).neq('state','done').maybeSingle()
    if(activeDup) return true
  }
  const {data,error}=await db.from('table_service').insert({session_id:visit,kind,details,
    state:kind==='feedback'?'done':'waiting'}).select('id').single()
  if(error?.code==='23505') return kind!=='feedback'
  if(error||!data) return false
  if(kind!=='feedback') after(async()=>{
    const targets=await getActiveSubscriptionsForRoles(['owner','manager','staff'])
    await Promise.allSettled(targets.filter(s=>s.preferences?.orders!==false).map(s=>
      sendWebPush({endpoint:s.endpoint,keys:{auth:s.auth,p256dh:s.p256dh}},
        'Delhi Delicious · Stolik / Table '+table.table_number,serviceLabels[kind].join(' · '),
        {clickPath:'/admin/tables',tag:'service-'+data.id,vibrate:s.preferences?.vibration!==false})))
  })
  return true
}
