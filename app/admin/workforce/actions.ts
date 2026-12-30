'use server'
import {validateUserAccess} from '@/lib/auth/guards'
import {snapshot,commit} from '@/lib/workforce/store'
import {act,check,bounds,code,defaults,digest,earnings,local,notices,visible,restWarnings} from '@/lib/workforce/model'
import {randomBytes} from 'node:crypto'
import {cookies} from 'next/headers'
import QRCode from 'qrcode'
import {z} from 'zod'

async function context(){
 const user=await validateUserAccess()
 check(user.permissions.length>0)
 const s=await snapshot()
 const actor=s.people.find(u=>u.id===user.userId&&u.is_active&&u.role===user.role)
 check(actor,'inactive')
 return {...s,actor}
}
export async function loadDesk(month?:string){
 const {db,actor,rows,people,site}=await context()
 const now=Date.now(),m=month??local(now).slice(0,7)
 const [start,end]=bounds(m)
 const owner=actor.role==='owner',manager=owner||actor.role==='manager'
 const p=rows.find(r=>r.kind==='policy')
 const enabled=!!p?.enabled
 const location=owner&&!p?await db.from('system_settings').select('key,value').in('key',['restaurant_latitude','restaurant_longitude']):null
 const coord=(key:string)=>Number(location?.data?.find(r=>r.key===key)?.value)||0
 const list=people.filter(u=>manager||u.id===actor.id||enabled&&p.swap&&u.is_active)
 const team=list.map(u=>({...u,full_name:u.full_name||u.id.slice(0,6)}))
 const allowed=visible(rows,actor)
 const pay=enabled&&p.pay&&(owner||p.earnings)?team.filter(u=>owner||u.id===actor.id).map(u=>({id:u.id,...earnings(rows,u.id,m)})):[]
 const range=[new Date(start).toISOString(),new Date(end).toISOString()]
 const [log,sales,stats]=await Promise.all([
 owner?db.from('workforce_audit').select('actor,revision,created_at,operation,changes').eq('site',site.id).order('revision',{ascending:false}).limit(100):null,
 owner&&enabled&&p.pay?db.rpc('dd_sales_summary_v1',{p_start:range[0],p_end:range[1]}):null,
 manager&&enabled?db.from('order_status_events').select('changed_by,new_status',{count:'exact'}).gte('created_at',range[0]).lt('created_at',range[1]).not('changed_by','is',null).limit(1000):null
 ])
 return {me:actor.id,owner,manager,enabled,people:team,revision:site.revision as number,now,month:m,
 rows:allowed,restWarnings:restWarnings(allowed),policy:{...defaults,lat:coord("restaurant_latitude"),lon:coord("restaurant_longitude"),...allowed.find(r=>r.kind==='policy')},pay,
 alerts:notices(rows,people,now).filter(a=>a.recipient===actor.id).map(a=>a.label),
 audit:(log?.data??[]).map(({changes,...entry})=>({...entry,shiftChanges:Array.isArray(changes)?changes.filter(v=>v?.after?.kind==='shift').map(v=>({employee:v.after.employee,start:v.after.start,end:v.after.end,previousStart:v.before?.start,previousEnd:v.before?.end,previousEmployee:v.before?.employee,reason:v.after.reason,cancelled:!!v.after.cancelled})):[]})),sales:sales?.data?.paidRevenue??null,
 stats:stats?.data&&stats.data.length===stats.count?team.map(u=>({id:u.id,events:stats.data.filter(r=>r.changed_by===u.id).map(r=>String(r.new_status))})):null}
}
function failure(e:unknown){
 const msg=e instanceof Error?e.message:'invalid'
 return {error:/^[a-z]{2,14}$/.test(msg)?msg:'invalid',key:''}
}
export async function change(op:string,input:Record<string,unknown>,revision:number){
 try{
   const s=await context()
   check(revision===s.site.revision,'conflict')
   const key=op==='pair'?randomBytes(32).toString('hex'):''
   const changes=act(s.rows,s.people,s.actor,op,{...input,key},Date.now())
   await commit(s,s.actor,op,changes)
   return {error:'',key}
 }catch(e){return failure(e)}
}
const cookie='dd_clock_token'
async function terminal(){
 const token=(await cookies()).get(cookie)?.value
 check(token,'pair')
 const s=await snapshot()
 const p=s.rows.find(r=>r.kind==='policy')
 check(p&&p.enabled&&p.kiosk&&p.paired&&p.hash===digest(token),'pair')
 return {...s,p}
}
export async function pairStation(key:string){
 try{
   const s=await snapshot()
   const p=s.rows.find(r=>r.kind==='policy')
   check(p&&p.enabled&&p.kiosk&&!p.paired&&p.until>Date.now()&&p.hash===digest(z.string().length(64).parse(key)),'pair')
   const owner=s.people.find(u=>u.id===p.issuer&&u.is_active&&u.role==='owner')
   check(owner)
   const token=randomBytes(32).toString('hex')
   await commit(s,owner,'paired',[{...p,hash:digest(token),paired:true}])
   ;(await cookies()).set(cookie,token,{httpOnly:true,sameSite:'strict',secure:process.env.NODE_ENV==='production',maxAge:2592000,path:'/'})
   return true
 }catch{return false}
}
export async function station(){
 try{
   const {people,p}=await terminal()
   const now=Date.now(),value=code(p.secret,now)
   return {people:people.filter(u=>u.is_active).map(u=>({id:u.id,name:u.full_name||u.id.slice(0,6)})),qr:p.qr?await QRCode.toDataURL('https://delhi-delicious.vercel.app/admin/workforce#'+value,{width:320}):'',value,ttl:30000-now%30000}
 }catch{return null}
}
export async function punch(employee:string,pin:string,op:string){
 try{
   check(['in','out','pause','resume'].includes(op))
   const s=await terminal()
   const a=s.people.find(u=>u.id===employee&&u.is_active)
   check(a,'pin')
   const changes=act(s.rows,s.people,a,op,{pin},Date.now(),true)
   const ok=changes.some(r=>r.kind==='time')
   await commit(s,a,ok?'kiosk_'+op:'pin_failed',changes)
   return ok?'':'pin'
 }catch(e){return failure(e).error}
}
