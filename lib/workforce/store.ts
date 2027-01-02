import 'server-only'
import {createAdminClient} from '@/lib/supabase/admin'
import {check, type Row,type Person} from './model'
export async function snapshot(){
 const db=createAdminClient()
 const {data:site,error}=await db.from('workforce_sites').select('id,revision,enabled,label').single()
 check(!error&&site,'storage')
 const people:Person[]=[]
 for(let offset=0;;offset+=500){
   const {data,error:err}=await db.from('profiles').select('id,role,full_name,is_active')
     .in('role',['owner','manager','waiter','driver','kitchen','custom'])
     .order('id').range(offset,offset+499)
   check(!err&&data,'storage')
   people.push(...data as Person[])
   if(data.length<500)break
 }
 const rows:Row[]=[]
 for(;;){
   const {data:page,error}=await db.from('workforce_records').select('payload').eq('site',site.id).order('id').range(rows.length,rows.length+499)
   check(!error&&page,'storage')
   rows.push(...page.map(r=>r.payload))
   if(page.length<500)break
 }
 if(rows.length>=500){
   const current=await db.from('workforce_sites').select('revision').eq('id',site.id).single()
   check(!current.error&&current.data?.revision===site.revision,'conflict')
 }
 return {site,people,rows,db}
}
export async function commit(s:Awaited<ReturnType<typeof snapshot>>,actor:Person,op:string,changes:Row[]){
 const {error}=await s.db.rpc('workforce_commit',{p_site:s.site.id,p_revision:s.site.revision,p_actor:actor.id,p_role:actor.role,p_action:op,p_rows:changes})
 check(!error,error?.message==='conflict'?'conflict':'storage')
}
