'use server'
import {z} from 'zod'
import {after} from 'next/server'
import {createAdminClient} from '@/lib/supabase/admin'
import {calculateBill,serviceLabels} from '@/lib/table-service'
import {getActiveSubscriptionsForRoles} from '@/lib/push/subscriptions'
import {sendWebPush} from '@/lib/push/web-push'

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
    .select('id,reference_code,status,created_at,total_amount,payment_method,payment_status,order_items(id,item_name_pl,item_name_en,quantity,unit_price)')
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
    const local=new Date(new Date().toLocaleString('en-US',{timeZone:'Europe/Warsaw'}))
    const day=[local.getFullYear(),String(local.getMonth()+1).padStart(2,'0'),String(local.getDate()).padStart(2,'0')].join('-')
    const time=local.toTimeString().slice(0,8)
    const [op,hours,holiday]=await Promise.all([
      db.from('operational_status').select('dine_in_ordering_enabled').single(),
      db.from('service_hours').select('open_time,close_time,is_closed').eq('service_type','dine_in').eq('day_of_week',local.getDay()).maybeSingle(),
      db.from('holiday_closures').select('id').eq('date',day).eq('is_closed',true).maybeSingle()
    ])
    if(!op.data?.dine_in_ordering_enabled||holiday.error||holiday.data||hours.error||
      hours.data&&(hours.data.is_closed||time<hours.data.open_time||time>hours.data.close_time)) return false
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
  }
  const {data,error}=await db.from('table_service').insert({session_id:visit,kind,details,
    state:kind==='feedback'?'done':'waiting'}).select('id').single()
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
