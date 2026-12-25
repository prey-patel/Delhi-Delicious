'use server'
import {validateDeliveryAccess} from '@/lib/auth/guards'
import {createAdminClient} from '@/lib/supabase/admin'
import {tableState,type ServiceKind} from '@/lib/table-service'

export async function serviceBoard(){
  await validateDeliveryAccess()
  const db=createAdminClient()
  const now=new Date().toISOString()
  const [tables,sessions,reservations,feedback]=await Promise.all([
    db.from('dining_tables').select('id,table_number,is_active').order('table_number'),
    db.from('table_sessions').select('id,table_id,started_at,table_service(id,kind,state,details,created_at)').eq('status','active'),
    db.from('reservations').select('table_id').eq('status','confirmed')
      .lte('reservation_start_at',new Date(Date.now()+1800000).toISOString()).gt('reservation_end_at',now),
    db.from('table_service').select('id,details,created_at,table_sessions!inner(dining_tables!inner(table_number))')
      .eq('kind','feedback').order('created_at',{ascending:false}).limit(12)
  ])
  if(tables.error||sessions.error||reservations.error||feedback.error)throw Error('Table service unavailable')
  const rows=tables.data.map(table=>{
    const session=sessions.data.find(s=>s.table_id===table.id)
    const calls=(session?.table_service||[]).filter(r=>r.state!=='done').map(r=>({
      id:String(r.id),kind:r.kind as ServiceKind,state:String(r.state),created:String(r.created_at),
      details:r.details as {shares?:number[],units?:{seat:number,en:string,pl:string}[],total?:number}
    })).sort((a,b)=>a.created.localeCompare(b.created))
    const reserved=reservations.data.some(r=>r.table_id===table.id)
    return {number:table.table_number,id:table.id,session:session?.id,started:session?.started_at,
      state:tableState(!!session,reserved,calls.some(r=>r.kind==='bill'),table.is_active),reserved,calls}
  })
  return {rows,feedback:feedback.data.map(r=>({id:r.id,created:r.created_at,rating:r.details.rating,
    note:r.details.note,number:(r.table_sessions as unknown as {dining_tables:{table_number:number}}).dining_tables.table_number}))}
}
export async function handleService(id:string,done:boolean){
  const user=await validateDeliveryAccess()
  const {data,error}=await createAdminClient().from('table_service').update({
    state:done?'done':'accepted',handled_by:user,finished_at:done?new Date().toISOString():null
  }).eq('id',id).eq('state',done?'accepted':'waiting').select('id').single()
  return !error&&!!data
}
