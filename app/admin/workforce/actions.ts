'use server'
import {getSiteUrl} from '@/lib/seo/site-url'
import {report,windowFor,type Sale,type Event} from '@/lib/workforce/overview'
import {validateUserAccess} from '@/lib/auth/guards'
import {snapshot,commit} from '@/lib/workforce/store'
import {act,check,bounds,code,defaults,digest,earnings,local,notices,visible,restWarnings,plannedRows,coverage,forecast,instant,net,available} from '@/lib/workforce/model'
import {randomBytes} from 'node:crypto'
import {after} from 'next/server'
import {dispatchScheduleEmails} from '@/lib/workforce/schedule-mail'
import {cookies} from 'next/headers'
import QRCode from 'qrcode'
import {z} from 'zod'
import {isVoidOrderStatus,normalizeOrderTypeChannel} from '@/lib/orders/financials'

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
 return {siteLabel:site.label as string,me:actor.id,owner,manager,enabled,people:team,revision:site.revision as number,now,month:m,
 rows:allowed,restWarnings:restWarnings(allowed),draftRestWarnings:manager?restWarnings(plannedRows(rows)):[],policy:{...defaults,lat:owner?coord("restaurant_latitude"):0,lon:owner?coord("restaurant_longitude"):0,...allowed.find(r=>r.kind==='policy')},pay,
 alerts:notices(rows,people,now).filter(a=>a.recipient===actor.id).map(a=>a.label),
 audit:(log?.data??[]).map(({changes,...entry})=>({...entry,shiftChanges:Array.isArray(changes)?changes.filter(v=>v?.after?.kind==='shift').map(v=>({employee:v.after.employee,start:v.after.start,end:v.after.end,previousStart:v.before?.start,previousEnd:v.before?.end,previousEmployee:v.before?.employee,reason:v.after.reason,cancelled:!!v.after.cancelled})):[]})),sales:sales?.data?.paidRevenue??null,
 stats:stats?.data&&stats.data.length===stats.count?team.map(u=>({id:u.id,events:stats.data.filter(r=>r.changed_by===u.id).map(r=>String(r.new_status))})):null}
}
export async function plannerMetrics(from:string,to:string,draft:boolean){
 const {actor,rows,people}=await context();check(['owner','manager'].includes(actor.role),'permission')
 const start=instant(from+'T00:00'),end=instant(to+'T00:00');check(end>start&&end-start<=44*86400000,'invalid')
 const working=draft?plannedRows(rows):rows,days=[]
 for(let date=from;date<to;date=new Date(Date.parse(date+'T12:00Z')+86400000).toISOString().slice(0,10)){
   days.push({date,slots:coverage(working,people,date)})
 }
 const totals=forecast(working,start,end,people.filter(u=>u.is_active).map(u=>u.id))
 const actual=rows.filter(r=>r.kind==='time'&&r.end&&r.start<end&&r.end>start).reduce((n,r)=>n+net(r,start,end),0)/3600000
 const targets=working.filter(r=>r.kind==='contract_target').flatMap(r=>{
   const warnings=[];for(let d=from;d<to;d=new Date(Date.parse(d+'T12:00Z')+86400000).toISOString().slice(0,10)){
     if(new Date(d+'T12:00Z').getUTCDay()!==1)continue
     const a=instant(d+'T00:00'),next=new Date(Date.parse(d+'T12:00Z')+7*86400000).toISOString().slice(0,10),b=instant(next+'T00:00')
     const planned=working.filter(s=>s.kind==='shift'&&!s.cancelled&&s.employee===r.employee&&s.start<b&&s.end>a).reduce((n,s)=>n+(Math.min(s.end,b)-Math.max(s.start,a))/3600000,0)
     if(planned>r.maximum)warnings.push({employee:r.employee!,week:d,planned,maximum:r.maximum})
   }return warnings
 })
 return {days,hours:totals.hours,actual,cost:actor.role==='owner'?totals.cost:null,unpriced:actor.role==='owner'?totals.unpriced:null,targets}
}
export async function demandProfile(){
 const {actor,db}=await context();check(['owner','manager'].includes(actor.role),'permission')
 const today=local(Date.now()).slice(0,10),from=new Date(Date.parse(today+'T12:00Z')-28*86400000).toISOString().slice(0,10)
 const start=new Date(instant(from+'T00:00')).toISOString(),end=new Date(instant(today+'T00:00')).toISOString()
 const blocks=new Map<string,{weekday:number;hour:number;orders:number;delivery:number;dineIn:number}>()
 for(let offset=0;offset<10000;offset+=500){
   const {data,error}=await db.from('orders').select('created_at,status,order_type').gte('created_at',start).lt('created_at',end).order('id').range(offset,offset+499);check(!error&&data,'storage')
   for(const r of data){if(isVoidOrderStatus(r.status))continue;const s=local(Date.parse(r.created_at)),weekday=(new Date(s.slice(0,10)+'T12:00Z').getUTCDay()+6)%7,hour=Math.floor(Number(s.slice(11,13))/2)*2,key=weekday+'-'+hour,b=blocks.get(key)??{weekday,hour,orders:0,delivery:0,dineIn:0};b.orders++;const channel=normalizeOrderTypeChannel(r.order_type);if(channel==='delivery')b.delivery++;if(channel==='dine_in')b.dineIn++;blocks.set(key,b)}
   if(data.length<500)return {from,to:today,blocks:[...blocks.values()].map(b=>({...b,orders:b.orders/4,delivery:b.delivery/4,dineIn:b.dineIn/4})).sort((a,b)=>a.weekday-b.weekday||a.hour-b.hour)}
 }
 throw Error('batchlimit')
}
export async function shiftCandidates(startText:string,endText:string,role:string,skip?:string){
 const {actor,rows,people}=await context();check(['owner','manager'].includes(actor.role),'permission')
 const start=instant(startText),end=instant(endText);check(end>start&&end-start<=86400000,'duration')
 const working=plannedRows(rows)
 return people.filter(u=>u.is_active&&(!role||u.role===role)&&available(working,u.id,start,end)&&!working.some(r=>r.id!==skip&&r.employee===u.id&&!r.cancelled&&r.start<end&&r.end>start&&(r.kind==='shift'||r.kind==='request'&&r.type==='leave'&&r.state==='approved'))).map(u=>({id:u.id,shortRest:working.some(r=>r.id!==skip&&r.employee===u.id&&r.kind==='shift'&&!r.cancelled&&r.start<end+11*3600000&&r.end>start-11*3600000)})).sort((a,b)=>Number(a.shortRest)-Number(b.shortRest))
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
   if(changes.some(r=>r.kind==='plan_notice'&&r.emailQueued)&&changes.some(r=>r.kind==='plan_version')){
     after(async()=>{try{await dispatchScheduleEmails(s.db,s.site.id,changes)}catch{console.warn('Schedule email dispatch deferred')}})
   }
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
   return {people:people.filter(u=>u.is_active).map(u=>({id:u.id,name:u.full_name||u.id.slice(0,6)})),qr:p.qr?await QRCode.toDataURL(getSiteUrl()+'/admin/workforce#'+value,{width:320}):'',value,ttl:30000-now%30000}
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

export async function workforceOverview(from:string,to:string){
 const {actor,db,rows,people}=await context()
 const owner=actor.role==='owner'
 check((owner||actor.role==='manager')&&rows.some(r=>r.kind==='policy'&&r.enabled),'permission')
 const now=Date.now(),{recent,begin,until}=windowFor(from,to,now)
 const iso=(n:number)=>new Date(n).toISOString()
 async function collect<T>(read:(offset:number)=>PromiseLike<{data:unknown[]|null;error:unknown}>){
   const list:T[]=[]
   for(let offset=0;offset<=50000;offset+=500){
     const {data,error}=await read(offset)
     if(error||!data)return null
     list.push(...data as T[])
     if(data.length<500)return list
   }
   return null
 }
 const fetchSales=(a:number,b:number)=>collect<Sale>(i=>db.from('orders').select(owner?'id,created_at,status,order_type,assigned_driver_id,payment_status,total_amount':'id,created_at,status,order_type,assigned_driver_id').gte('created_at',iso(a)).lt('created_at',iso(b)).order('id').range(i,i+499))
 const [orders,events]=await Promise.all([
   owner&&until<recent?Promise.all([fetchSales(begin,until),fetchSales(recent,now)]).then(([a,b])=>a&&b?[...a,...b]:null):fetchSales(owner?Math.min(begin,recent):begin,owner?now:Math.min(now,until)),
   collect<Event>(i=>db.from('order_status_events').select('order_id,changed_by').gte('created_at',iso(begin)).lt('created_at',iso(Math.min(now,until))).order('id').range(i,i+499))
 ])
 return {...report(rows,people,now,from,to,orders,events,owner),ordersReady:!!orders,eventsReady:!!events,now,from,to}
}
