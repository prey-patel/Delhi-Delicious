import { createAdminClient } from '@/lib/supabase/admin'
import { dispatchEvent } from '@/lib/push/dispatch-order-push'
import { timing } from '@/lib/push/policy'

export async function POST(request:Request) {
  const {ticket}=await request.json().catch(()=>null) || {}
  if(typeof ticket!=='string'|| !/^[a-f0-9-]{36}$/.test(ticket)) return new Response(null,{status:403})
  const db=createAdminClient()
  const now=Date.now()
  const {data:cfg}=await db.from('alert_runtime').update({nonce:null,last_run:new Date(now).toISOString()})
    .eq('nonce',ticket).gt('requested_at',new Date(now-30000).toISOString())
    .select('interval_sec,owner_sec').maybeSingle()
  if(!cfg) return new Response(null,{status:403})
  const jobs=()=>db.from('alert_jobs')
  const {data,error}=await jobs().select('id, kind, entity_id, started_at, due_at, attempt').lte('due_at',new Date(now).toISOString()).order('due_at').limit(12)
  if(error) return new Response(null,{status:503})
  const results=await Promise.allSettled(data.map(async job=>{
    const lease=new Date(now+25000).toISOString()
    const {data:claim,error}=await jobs().update({due_at:lease}).eq('id',job.id).eq('due_at',job.due_at).select('id').maybeSingle()
    if(error) throw error
    if(!claim) return
    const start=Date.parse(job.started_at)
    const {slot,next}=timing(Math.max(0,Math.floor((now-start)/1000)),cfg.interval_sec,cfg.owner_sec)
    const pending=job.kind==='pending-admin'
    const result=await dispatchEvent(job.entity_id,job.kind,pending?slot:job.kind==='test'?start:0,cfg.owner_sec)
    const retry=result.failed && job.attempt<2
    const due=Math.min(retry?now+10000:Infinity,pending?start+next*1000:Infinity)
    const shouldDelete=(result.done&&!retry)||!Number.isFinite(due)
    const change=shouldDelete?jobs().delete():jobs().update({due_at:new Date(due).toISOString(),attempt:retry?job.attempt+1:0})
    const saved=await change.eq('id',job.id).eq('due_at',lease)
    if(saved.error) throw saved.error
  }))
  return new Response(null,{status:results.some(r=>r.status==='rejected')?503:204})
}
