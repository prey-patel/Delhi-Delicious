import {z} from 'zod'
import {randomUUID,randomBytes,scryptSync,timingSafeEqual,createHash,createHmac} from 'node:crypto'
export type Person={id:string;role:string;full_name:string|null;is_active:boolean}
export type Row={id:string;kind:string;employee?:string;[k:string]:any}
export const defaults={restaurantName:'',labourTarget:25,reviewAvailability:false,enabled:false,radius:100,early:15,late:10,missed:30,breakLimit:30,paid:false,earnings:true,swap:true,scheduleEmail:true,notify:true,kiosk:true,
  gps:true,qr:true,unscheduled:false,driver:true,planning:true,pay:true,tasks:true,minKitchen:1,minWaiter:1,minDriver:0}
const count=(n:number)=>z.coerce.number().int().min(0).max(n)
const flag=z.boolean()
const policy=z.object({enabled:flag,radius:count(500).min(20),early:count(120),late:count(120),missed:count(240).min(5),breakLimit:count(240).min(1),paid:flag,
 earnings:flag,swap:flag,scheduleEmail:flag.default(true),notify:flag,kiosk:flag,gps:flag,qr:flag,unscheduled:flag,driver:flag,planning:flag,pay:flag,tasks:flag,
 minKitchen:count(50),minWaiter:count(50),minDriver:count(50),lat:z.coerce.number().min(-90).max(90),lon:z.coerce.number().min(-180).max(180)})
const minute=60000
const format=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
export const local=(ts:number)=>format.format(ts).replace(' ','T')
const calendarDay=(s:string,n:number)=>new Date(Date.parse(s+'T12:00Z')+n*86400000).toISOString().slice(0,10)
const weekday=(s:string)=>(new Date(s+'T12:00Z').getUTCDay()+6)%7
const moveLocal=(s:string,n:number)=>calendarDay(s.slice(0,10),n)+s.slice(10)
const clock=z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
const clockMinutes=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3))
const timeRange=(date:string,start:string,end:string)=>[instant(date+'T'+start),instant(calendarDay(date,end<=start?1:0)+'T'+end)]
const isShift=(r:Row)=>r.kind==='shift'&&!r.cancelled
type PlanChange={before:Row|null;after:Row}
const planSignature=(r:Row|null|undefined)=>r?JSON.stringify([r.id,r.employee,r.start,r.end,!!r.cancelled,!!r.absent,r.updated,r.reason,r.breakMinutes,r.template,r.publishId]):'null'
export function plannedRows(rows:Row[]){
 const draft=rows.find(r=>r.kind==='plan_draft')
 const changes:PlanChange[]=draft?.changes??[]
 return [...rows.filter(r=>!changes.some(c=>c.after.id===r.id)),...changes.map(c=>c.after)]
}
export function available(rows:Row[],id:string,start:number,end:number){
 const rules=rows.filter(r=>r.kind==='availability'&&r.employee===id&&!r.disabled)
 if(!rules.length)return true
 for(let date=local(start).slice(0,10);date<=local(end-1).slice(0,10);date=calendarDay(date,1)){
   const dayStart=instant(date+'T00:00'),dayEnd=instant(calendarDay(date,1)+'T00:00')
   const from=Math.max(start,dayStart),to=Math.min(end,dayEnd)
   const specific=rules.filter(r=>r.date===date),regular=rules.filter(r=>!r.date&&r.weekday===weekday(date))
   const selected=specific.length?specific:regular
   if(!selected.length)continue
   if(!selected.some(r=>r.available&&from>=instant(date+'T'+r.from)&&to<=(r.to==='24:00'?dayEnd:instant(date+'T'+r.to))))return false
 }
 return true
}
export function coverage(rows:Row[],people:Person[],date:string){
 const roles=new Map(people.filter(p=>p.is_active).map(p=>[p.id,p.role]))
 return rows.filter(r=>r.kind==='staffing'&&!r.disabled&&(r.weekday===-1||r.weekday===weekday(date))).map(r=>{
   const [start,end]=timeRange(date,r.from,r.to)
   const shifts=rows.filter(s=>isShift(s)&&roles.get(s.employee!)===r.role&&s.start<end&&s.end>start)
   const edges=[start,...shifts.flatMap(s=>[Math.max(start,s.start),Math.min(end,s.end)]),end].sort((a,b)=>a-b)
   const actual=Math.min(...edges.slice(0,-1).filter((t,i)=>t<edges[i+1]).map(t=>new Set(shifts.filter(s=>s.start<=t&&s.end>t).map(s=>s.employee)).size))
   return {id:r.id,role:r.role,start,end,required:r.minimum,actual,missing:Math.max(0,r.minimum-actual)}
 })
}
export function forecast(rows:Row[],start:number,end:number,activeIds?:string[]){
 let hours=0,hourly=0,monthly=0,unpriced=0
 for(const r of rows.filter(s=>isShift(s)&&s.start<end&&s.end>start)){
   const from=Math.max(start,r.start),to=Math.min(end,r.end),ratio=Math.max(0,1-(r.breakMinutes??0)*minute/(r.end-r.start)),rates=rows.filter(v=>v.kind==='rate'&&v.employee===r.employee).sort((a,b)=>a.start-b.start)
   const edges=[from,...rates.filter(v=>v.start>from&&v.start<to).map(v=>v.start),to]
   for(let i=0;i<edges.length-1;i++){const net=(edges[i+1]-edges[i])/3600000*ratio;hours+=net;const rate=rates.filter(v=>v.start<=edges[i]).at(-1);if(rate?.unit==='hourly')hourly+=net*rate.amount;else if(!rate)unpriced+=net}
 }
 const ids=activeIds??Array.from(new Set(rows.filter(r=>r.kind==='rate').map(r=>r.employee!)))
 for(let date=local(start).slice(0,10);date<local(end).slice(0,10);date=calendarDay(date,1)){
   const dayStart=instant(date+'T00:00'),monthLength=new Date(Date.UTC(+date.slice(0,4),+date.slice(5,7),0)).getUTCDate()
   for(const id of ids){const rate=rows.filter(r=>r.kind==='rate'&&r.employee===id&&r.start<=dayStart).sort((a,b)=>b.start-a.start)[0];if(rate?.unit==='monthly')monthly+=rate.amount/monthLength}
 }
 return {hours,cost:Math.round(hourly+monthly),hourly:Math.round(hourly),monthly:Math.round(monthly),unpriced}
}
export function restWarnings(rows:Row[]){
 const byPerson=new Map<string,Row[]>(),warnings=new Set<string>()
 for(const r of rows)if(r.kind==='shift'&&!r.cancelled&&r.employee){
   const list=byPerson.get(r.employee)??[];list.push(r);byPerson.set(r.employee,list)
 }
 for(const list of byPerson.values()){
   list.sort((a,b)=>a.start-b.start)
   for(let i=1;i<list.length;i++)if(list[i].start-list[i-1].end<11*60*minute){warnings.add(list[i-1].id);warnings.add(list[i].id)}
 }
 return [...warnings]
}
export function check(value:unknown,code='invalid'):asserts value{if(!value)throw Error(code)}
export function instant(s:string){
 check(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s))
 const base=Date.parse(s+'Z')
 check(Number.isFinite(base))
 const candidates=[base-60*minute,base-120*minute].filter(t=>local(t)===s)
 check(candidates.length===1,'dst')
 return candidates[0]
}
const day=(s:string)=>{instant(s+'T00:00');return s}
export const bounds=(m:string)=>{
 const start=instant(m+'-01T00:00')
 return [start,instant(local(start+32*86400000).slice(0,7)+'-01T00:00')]
}
export function net(r:Row,start:number,end:number){
 const clip=(a:number,b:number)=>Math.max(0,Math.min(end,b)-Math.max(start,a))
 return clip(r.start,r.end??end)-r.breaks.reduce((n:number,b:Row)=>n+(b.paid?0:clip(b.start,b.end??end)),0)
}
export function earnings(rows:Row[],id:string,m:string){
 const [a,b]=bounds(m)
 const mine=rows.filter(r=>r.employee===id)
 const rates=mine.filter(r=>r.kind==='rate').sort((x,y)=>x.start-y.start)
 const work=mine.filter(r=>r.kind==='time'&&r.end&&r.start<b&&r.end>a)
 const duration=(s:number,e:number)=>work.reduce((n,r)=>n+net(r,s,e),0)
 const hours=duration(a,b)/3600000
 let base=0,covered=0
 rates.forEach((r,i)=>{
   const s=Math.max(a,r.start),e=Math.min(b,rates[i+1]?.start??b)
   if(e<=s)return
   const ms=duration(s,e)
   covered+=ms
   const days=(t:number)=>Number(local(t).slice(8,10))
   const length=new Date(Date.UTC(+m.slice(0,4),+m.slice(5),0)).getUTCDate()
   base+=r.amount*(r.unit==='monthly'?((e===b?length+1:days(e))-days(s))/length:ms/3600000)
 })
 const amounts=(unit:string)=>mine.filter(r=>r.kind==='entry'&&r.month===m&&r.unit===unit).reduce((n,r)=>n+r.amount,0)
 const gross=Math.round(base)+amounts('bonus')+amounts('tips')+amounts('overtime')
 const paid=amounts('advance')+amounts('payment')
 return {hours,gross,paid,balance:gross-paid,missing:covered!==duration(a,b)}
}
export const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
export const code=(secret:string,now:number)=>createHmac('sha256',secret).update(String(Math.floor(now/30000))).digest('hex').slice(0,16)
export function distance(a:number,b:number,c:number,d:number){
 const f=Math.PI/180
 return 12742000*Math.asin(Math.sqrt(Math.sin((a-c)*f/2)**2+Math.cos(a*f)*Math.cos(c*f)*Math.sin((b-d)*f/2)**2))
}
export function act(rows:Row[],people:Person[],actor:Person,op:string,x:Record<string,any>,now:number,kiosk=false):Row[]{
 const me=actor.id,owner=actor.role==='owner',manager=owner||actor.role==='manager'
 const today=local(now).slice(0,10)
 const find=(kind:string,id?:string)=>rows.find(r=>r.kind===kind&&(kind==='policy'||!!id&&r.id===id))
 const make=(kind:string,fields:Record<string,any>,employee?:string):Row=>({id:randomUUID(),kind,...(employee?{employee}:{}),...fields})
 const p=find('policy')
 const person=(id:string)=>{const a=people.find(u=>u.id===id&&u.is_active);check(a,'inactive');return a}
 const text=(s:unknown)=>z.string().trim().min(1).max(500).parse(s)
 const monthly=(m:string)=>rows.find(r=>r.kind==='period'&&r.month===m)
 const unlocked=(s:number,e:number)=>{check(!rows.some(r=>{if(r.kind!=='period'||!r.locked)return false;const [a,b]=bounds(r.month);return s<b&&e>a}),'locked')}
 const overlaps=(r:Row,s:number,e:number)=>r.start<e&&(r.end??Infinity)>s
 const valid=(id:string,s:number,e:number,skip?:string,attendance=false)=>{
  check(e>s&&e-s<=24*60*minute,'duration')
  unlocked(s,e)
  check(!rows.some(r=>r.employee===id&&r.id!==skip&&!r.cancelled&&overlaps(r,s,e)&&(attendance?r.kind==='time':r.kind==='shift'||(r.kind==='request'&&r.type==='leave'&&r.state==='approved'))),'overlap')
  if(!attendance)check(available(rows,id,s,e),'availability')
 }
 const own=(kind:string)=>rows.find(r=>r.kind===kind&&r.employee===me)
 check(actor.is_active,'inactive')
 if(op==='policy'){
   check(owner)
   const v=policy.parse(x)
   check(!v.enabled||((!v.qr||v.kiosk)&&(v.gps||v.qr)&&(!v.gps||(v.lat!==0&&v.lon!==0))))
   check(v.enabled||!rows.some(r=>r.kind==='time'&&!r.end),'open')
   return [{...make('policy',{}),...p,...v,secret:p?.secret??randomBytes(32).toString('hex'),...(!v.kiosk||!v.enabled?{hash:null,paired:false}:{})}]
 }
 check(p&&p.enabled,'disabled')
 if(op==='pair'||op==='revoke'){
   check(owner&&p.kiosk)
   return [{...p,secret:randomBytes(32).toString('hex'),issuer:me,hash:op==='pair'?digest(z.string().length(64).parse(x.key)):null,until:now+5*minute,paired:false}]
 }
 if(op==='pin'){
   check(!kiosk&&p.kiosk)
   const pin=z.string().regex(/^\d{4}$/).parse(x.pin)
   check(!/^(\d)\1{3}$|^1234$|^4321$/.test(pin))
   const salt=randomBytes(16).toString('hex')
   return [{...make('pin',{},me),...own('pin'),salt,hash:scryptSync(pin,salt,32).toString('hex'),attempts:0,until:0}]
 }
 if(['in','out','pause','resume'].includes(op)){
   const active=rows.find(r=>r.kind==='time'&&r.employee===me&&!r.end)
   const shift=rows.filter(r=>r.kind==='shift'&&!r.cancelled&&r.employee===me&&r.start<=now+p.early*minute&&r.end>now).sort((a,b)=>a.start-b.start)[0]
   const method=kiosk?'kiosk':'device'
   if(kiosk){
     const key=own('pin')
     check(p.kiosk&&key&&key.until<=now,'pin')
     if(!timingSafeEqual(scryptSync(z.string().regex(/^\d{4}$/).parse(x.pin),key.salt,32),Buffer.from(key.hash,'hex'))){
       const attempts=(key.attempts+1)%5
       return [{...key,attempts,until:attempts===0?now+15*minute:0}]
     }
   }else{
     if(p.qr)check(x.code===code(p.secret,now),'qr')
     if(p.gps){
       const pos=z.object({lat:z.number().min(-90).max(90),lon:z.number().min(-180).max(180),accuracy:z.number().positive(),mock:flag.optional()}).parse(x)
       check(!pos.mock&&pos.accuracy<=Math.min(75,p.radius)&&distance(pos.lat,pos.lon,p.lat,p.lon)<=p.radius,'gps')
     }
   }
   const result:Row[]=[]
   if(kiosk&&own('pin')?.attempts)result.push({...own('pin')!,attempts:0})
   if(op==='in'){
     check(!rows.some(r=>r.employee===me&&r.type==='leave'&&r.state==='approved'&&r.start<=now&&now<r.end),'overlap')
     check(!active,'open')
     check(!p.planning||p.unscheduled||shift,'schedule')
     unlocked(now,now+1)
     result.push(make('time',{start:now,breaks:[],method,shift:shift?.id??null},me))
   }else{
     check(active,'closed')
     unlocked(active.start,now)
     const breaks=active.breaks.slice(),last=breaks.at(-1),paused=last&&!last.end
     if(op==='pause'){check(!paused);breaks.push({start:now,paid:p.paid})}
     else if(op==='resume'){check(paused);breaks[breaks.length-1]={...last,end:now}}
     else check(!paused,'resume')
     result.push({...active,breaks,...(op==='out'?{end:now,exit:method,review:!active.shift||now>(find('shift',active.shift)?.end??0)+minute}: {})})
   }
   return result
 }
 check(!kiosk)
 if(op==='template'){
   check(manager&&p.planning,'permission')
   const old=x.id?find('template',x.id):undefined;check(!x.id||old,'invalid')
   if(x.disabled===true){check(old);return [{...old,disabled:true}]}
   const from=clock.parse(x.from),to=clock.parse(x.to);check(from!==to,'duration')
   const length=(clockMinutes(to)-clockMinutes(from)+1440)%1440
   const breakMinutes=count(length-1).parse(x.breakMinutes??0)
   return [{...make('template',{}),...old,name:text(x.name),from,to,breakMinutes,color:z.enum(['saffron','blue','violet','rose','slate','teal']).parse(x.color),disabled:false}]
 }
 if(op==='overview'){
   check(owner,'permission')
   return [{...p,restaurantName:z.string().trim().min(1).max(80).parse(x.restaurantName),labourTarget:z.coerce.number().positive().max(100).parse(x.labourTarget)}]
 }
 if(op==='avpolicy'){
   check(owner,'permission')
   return [{...p,reviewAvailability:flag.parse(x.review)}]
 }
 if(op==='avdeadline'){
   check(manager,'permission')
   if(x.id){
     const r=find('av_deadline',x.id);check(r)
     return [{...r,disabled:true}]
   }
   const start=day(x.start),period=z.enum(['week','month']).parse(x.period)
   check(start>=today&&(period==='week'?weekday(start)===0:start.endsWith('-01')),'invalid')
   const end=period==='week'?calendarDay(start,6):calendarDay(calendarDay(start,32).slice(0,7)+'-01',-1)
   const due=instant(x.due)
   check(due>now&&due<instant(start+'T00:00'),'deadline')
   const old=rows.find(r=>r.kind==='av_deadline'&&r.start===start&&r.period===period)
   return [{...make('av_deadline',{}),...old,start,end,period,due,disabled:false}]
 }
 if(op==='avreview'){
   const r=find('av_change',x.id)
   check(manager&&r?.state==='pending','permission')
   const approve=flag.parse(x.approve)
   if(approve)person(r.employee!)
   return [{...r,state:approve?'approved':'declined',reviewer:me,updated:now},...(approve?[r.proposal]:[])]
 }
 if(op==='availability'){
   const id=person(x.employee??me).id;check(manager||id===me,'permission')
   const submit=(proposal:Row)=>{
     const {date,weekday:wd}=proposal
     const same=(r:Row)=>r.kind==='av_change'&&r.employee===id&&r.proposal.date===date&&r.proposal.weekday===wd
     const pending=rows.find(r=>same(r)&&r.state==='pending')
     check(!pending||!manager,'pending')
     if(manager)return [proposal]
     const late=rows.some(r=>r.kind==='av_deadline'&&!r.disabled&&r.due<=now&&r.end>=today&&(!date||date>=r.start&&date<=r.end))
     const review=late||p.reviewAvailability||!!pending
     const event={...make('av_change',{},id),...pending,proposal,late,updated:now,state:review?'pending':'applied'}
     return review?[event]:[proposal,event]
   }
   if(x.disabled===true){
     const old=find('availability',x.id);check(old?.employee===id&&!old.disabled,'permission')
     return submit({...old,disabled:true})
   }
   const date=x.date?day(x.date):null,weekdayValue=date?null:count(6).parse(x.weekday)
   const from=clock.parse(x.from),to=x.to==='24:00'?'24:00':clock.parse(x.to);check(to>from,'duration')
   const existing=rows.find(r=>r.kind==='availability'&&r.employee===id&&r.date===date&&r.weekday===weekdayValue&&!r.disabled)
   check(!x.id||x.id===existing?.id,'permission')
   check([true,false,'true','false'].includes(x.available),'invalid')
   const yes=x.available===true||x.available==='true'
   return submit({...make('availability',{},id),...existing,employee:id,date,weekday:weekdayValue,from,to,available:yes,preferred:yes&&(x.preferred===true||x.preferred==='true'),disabled:false})
 }
 if(op==='staffing'){
   check(manager&&p.planning,'permission')
   const old=x.id?find('staffing',x.id):undefined;check(!x.id||old,'invalid')
   if(x.disabled===true){check(old);return [{...old,disabled:true}]}
   const from=clock.parse(x.from),to=clock.parse(x.to);check(from!==to,'duration')
   return [{...make('staffing',{}),...old,role:z.enum(['driver','waiter','kitchen']).parse(x.role),weekday:z.coerce.number().int().min(-1).max(6).parse(x.weekday),from,to,minimum:count(50).min(1).parse(x.minimum),disabled:false}]
 }
 if(op==='contracttarget'){
   check(owner,'permission');const id=person(x.employee).id,old=rows.find(r=>r.kind==='contract_target'&&r.employee===id)
   const weekly=z.coerce.number().min(0).max(168).parse(x.weekly),maximum=z.coerce.number().min(weekly).max(168).parse(x.maximum)
   return [{...make('contract_target',{},id),...old,weekly,maximum}]
 }
 if(['planedit','planundo','planredo','plandiscard','planpublish','planrestore','planauto'].includes(op)){
   check(manager&&p.planning,'permission')
   const stored=rows.find(r=>r.kind==='plan_draft')
   const draft:Row=stored??make('plan_draft',{changes:[],undo:[],redo:[]})
   const changes:PlanChange[]=draft.changes??[]
   const effective=plannedRows(rows)
   const next=(v:PlanChange[],undo:PlanChange[][],redo:PlanChange[][])=>({...draft,changes:v,undo:undo.slice(-8),redo:redo.slice(-8),updated:now,by:me})
   const baseFor=(id:string)=>rows.find(r=>r.kind==='shift'&&r.id===id)??null
   const validate=(v:PlanChange[])=>{
     check(v.length<=500,'batchlimit')
     const final=rows.filter(r=>!v.some(c=>c.after.id===r.id)).concat(v.map(c=>c.after))
     for(const {before,after} of v){
       check(planSignature(baseFor(after.id))===planSignature(before),'planconflict')
       if(before){unlocked(before.start,before.end);check(!before.absent&&!rows.some(r=>r.kind==='time'&&r.shift===before.id),'attendance')}
       if(after.start<now||before&&before.start<now){check(owner,'historical');check(typeof after.reason==='string'&&after.reason.trim(),'reason')}
       person(after.employee!);if(after.cancelled)continue
       check(after.end>after.start&&after.end-after.start<=24*60*minute,'duration');unlocked(after.start,after.end)
       check(available(rows,after.employee!,after.start,after.end),'availability')
       check(!final.some(r=>r.id!==after.id&&r.employee===after.employee&&overlaps(r,after.start,after.end)&&(isShift(r)||r.kind==='request'&&r.type==='leave'&&r.state==='approved')),'overlap')
     }
   }
   if(op==='plandiscard')return [next([],[],[])]
   if(op==='planundo'||op==='planredo'){
     const from:PlanChange[][]=op==='planundo'?draft.undo??[]:draft.redo??[],to:PlanChange[][]=op==='planundo'?draft.redo??[]:draft.undo??[]
     check(from.length,'emptyplan');const v=from.at(-1)!;validate(v)
     return [op==='planundo'?next(v,from.slice(0,-1),[...to,changes]):next(v,[...to,changes],from.slice(0,-1))]
   }
   if(op==='planpublish'){
     check(changes.length,'emptyplan');validate(changes)
     const version=make('plan_version',{created:now,by:me,changes:[],count:changes.length})
     const published=changes.map(c=>({...c.after,updated:now,publishId:version.id}))
     version.changes=changes.map((c,i)=>({before:c.before,after:published[i]}))
     const recipients=new Set(changes.flatMap(c=>[c.before?.employee,c.after.employee]).filter((id):id is string=>!!id&&people.some(u=>u.id===id&&u.is_active)))
     return [...published,version,next([],[],[]),...Array.from(recipients,id=>make('plan_notice',{version:version.id,created:now,confirmed:false,emailQueued:p.scheduleEmail!==false},id))]
   }
   if(op==='planrestore'){
     check(!changes.length,'draftactive');const version=find('plan_version',x.id);check(version,'invalid')
     const v:PlanChange[]=version.changes.map((c:PlanChange)=>{
       const current=baseFor(c.after.id);check(planSignature(current)===planSignature(c.after),'planconflict')
       return {before:current,after:c.before?{...c.before,reason:text(x.reason)}:{...current!,cancelled:true,reason:text(x.reason)}}
     });validate(v);return [next(v,[changes],[])]
   }
   let updates:Row[]=[]
   if(op==='planedit'){
     check(['shift','cancel','copyweek','copymonth','batchshift'].includes(x.action),'invalid')
     if(x.action==='batchshift'){
       const pairs=z.array(z.object({employee:z.string(),date:z.string()})).min(1).max(500).parse(x.input.pairs)
       const working=effective.slice(),first=day(x.input.start.slice(0,10));instant(x.input.start);instant(x.input.end)
       for(const pair of pairs){
         const date=day(pair.date),delta=Math.round((Date.parse(date+'T12:00Z')-Date.parse(first+'T12:00Z'))/86400000)
         check(Math.abs(delta)<=366,'repeatlimit')
         const [r]=act(working,people,actor,'shift',{employee:pair.employee,start:moveLocal(x.input.start,delta),end:moveLocal(x.input.end,delta),repeat:'once',reason:x.input.reason,breakMinutes:x.input.breakMinutes,template:x.input.template},now)
         updates.push(r);working.push(r)
       }
     }else updates=act(effective,people,actor,x.action,x.input,now)
   }else{
     const start=day(x.start),end=day(x.end);check(end>=start&&end<=calendarDay(start,30),'repeatlimit');const optimize=x.optimize==='true'||x.optimize===true;check(!optimize||owner,'permission')
     const working=effective.slice(),ruleCount=effective.filter(r=>r.kind==='staffing'&&!r.disabled).length;check(ruleCount,'staffing')
     for(let date=start;date<=end;date=calendarDay(date,1))for(const initial of coverage(working,people,date)){
       const slot=coverage(working,people,date).find(s=>s.id===initial.id)!;if(!slot.missing)continue
       if(slot.start<now)continue
       const week=calendarDay(date,-weekday(date)),weekStart=instant(week+'T00:00'),weekEnd=instant(calendarDay(week,7)+'T00:00')
       const weekly=(id:string)=>working.filter(r=>isShift(r)&&r.employee===id&&r.start<weekEnd&&r.end>weekStart).reduce((n,r)=>n+(Math.min(r.end,weekEnd)-Math.max(r.start,weekStart))/3600000,0)
       const candidates=people.filter(u=>u.is_active&&u.role===slot.role&&available(working,u.id,slot.start,slot.end)&&!working.some(r=>r.employee===u.id&&(isShift(r)||r.kind==='request'&&r.type==='leave'&&r.state==='approved')&&r.start<slot.end+((isShift(r)?11:0)*60*minute)&&(r.end??Infinity)>slot.start-((isShift(r)?11:0)*60*minute))&&weekly(u.id)+(slot.end-slot.start)/3600000<=(working.find(r=>r.kind==='contract_target'&&r.employee===u.id)?.maximum??168))
       const workload=(id:string)=>working.filter(r=>isShift(r)&&r.employee===id&&local(r.start).slice(0,7)===date.slice(0,7)).reduce((n,r)=>n+r.end-r.start,0)
       const weekends=(id:string)=>working.filter(r=>isShift(r)&&r.employee===id&&local(r.start).slice(0,7)===date.slice(0,7)&&weekday(local(r.start).slice(0,10))>=5).length
       const preferred=(id:string)=>Number(working.some(r=>r.kind==='availability'&&!r.disabled&&r.employee===id&&r.preferred&&r.available&&(r.date===date||!r.date&&r.weekday===weekday(date))))
       const incremental=(id:string)=>{const rate=working.filter(r=>r.kind==='rate'&&r.employee===id&&r.start<=slot.start).sort((a,b)=>b.start-a.start)[0];return rate?.unit==='monthly'?0:rate?.unit==='hourly'?rate.amount:1000000000}
       candidates.sort((a,b)=>(weekday(date)>=5?weekends(a.id)-weekends(b.id):0)||preferred(b.id)-preferred(a.id)||(optimize?incremental(a.id)-incremental(b.id):0)||workload(a.id)-workload(b.id)||a.id.localeCompare(b.id))
       for(const u of candidates.slice(0,slot.missing)){
         const [r]=act(working,people,actor,'shift',{employee:u.id,start:local(slot.start),end:local(slot.end),repeat:'once'},now)
         updates.push(r);working.push(r);check(updates.length<=500,'batchlimit')
       }
     }
     check(updates.length,'emptyplan')
   }
   const merged=new Map(changes.map(c=>[c.after.id,c]))
   for(const after of updates){const before=merged.get(after.id)?.before??baseFor(after.id);if(!before&&after.cancelled)merged.delete(after.id);else merged.set(after.id,{before,after})}
   const v=[...merged.values()];validate(v);return [next(v,[...draft.undo??[],changes],[])]
 }
 if(op==='planconfirm'){
   const r=find('plan_notice',x.id);check(r?.employee===me&&!r.confirmed,'permission');return [{...r,confirmed:true,confirmedAt:now}]
 }
 if(op==='openshift'){
   check(manager&&p.planning,'permission')
   const start=instant(x.start),end=instant(x.end);check(start>now&&end>start&&end-start<=24*60*minute,'duration');unlocked(start,end)
   return [make('open_shift',{role:z.enum(['driver','waiter','kitchen']).parse(x.role),start,end,state:'open',created:now,by:me})]
 }
 if(op==='opencancel'){
   check(manager,'permission');const r=find('open_shift',x.id);check(r?.state==='open','invalid');return [{...r,state:'cancelled',reason:text(x.reason),updated:now}]
 }
 if(op==='openclaim'){
   const r=find('open_shift',x.id);check(r?.state==='open'&&r.start>now&&r.role===actor.role,'permission')
   valid(me,r.start,r.end);check(!rows.some(v=>v.kind==='open_claim'&&v.ref===r.id&&v.employee===me&&v.state==='pending'),'open')
   return [make('open_claim',{ref:r.id,state:'pending',created:now},me)]
 }
 if(op==='openreview'){
   check(manager,'permission');const claim=find('open_claim',x.id),slot=find('open_shift',claim?.ref)
   check(claim?.state==='pending'&&slot?.state==='open'&&claim.employee!==me,'permission')
   if(x.approve!==true)return [{...claim,state:'rejected',reviewer:me}]
   check(slot.start>now,'historical');const id=person(claim.employee!).id;check(person(id).role===slot.role,'permission');valid(id,slot.start,slot.end)
   const version=make('plan_version',{created:now,by:me,changes:[],count:1})
   const shift=make('shift',{start:slot.start,end:slot.end,updated:now,publishId:version.id},id);version.changes=[{before:null,after:shift}]
   return [shift,version,{...slot,state:'filled',assigned:id},{...claim,state:'approved',reviewer:me},make('plan_notice',{version:version.id,created:now,confirmed:false,emailQueued:p.scheduleEmail!==false},id)]
 }
 if(op==='shift'||op==='copyweek'||op==='copymonth'){
   check(manager,'permission');check(p.planning,'planning')
   const old=x.id?find('shift',x.id):undefined
   check(!x.id||op==='shift'&&old&&!old.cancelled,'shiftmissing')
   const result:Row[]=[]
   const add=(id:string,start:number,end:number,previous?:Row,copy?:Row)=>{
     check(result.length<500,'batchlimit');person(id)
     const historical=start<now||!!previous&&previous.start<now
     if(historical){check(owner,'historical');check(typeof x.reason==='string'&&x.reason.trim().length>0,'reason')}
     if(previous){
       unlocked(previous.start,previous.end)
       check(!previous.absent&&!rows.some(r=>r.kind==='time'&&r.shift===previous.id),'attendance')
     }
     valid(id,start,end,previous?.id)
     check(!result.some(r=>r.employee===id&&overlaps(r,start,end)),'overlap')
     const template=x.template?find('template',x.template):copy?.template?find('template',copy.template):undefined;check(!x.template||template&&!template.disabled,'invalid')
     const breakMinutes=count(Math.max(0,Math.floor((end-start)/minute)-1)).parse(x.breakMinutes??previous?.breakMinutes??copy?.breakMinutes??0)
     result.push({...make('shift',{},id),...previous,employee:id,start,end,breakMinutes,template:template?.id??null,publishId:null,updated:now,...(historical?{reason:text(x.reason)}:{})})
   }
   if(op==='copyweek'){
     const source=day(x.source),target=day(x.target)
     check(source!==target&&weekday(source)===0&&weekday(target)===0,'weekstart')
     const delta=Math.round((Date.parse(target+'T12:00Z')-Date.parse(source+'T12:00Z'))/86400000)
     const sourceEnd=calendarDay(source,7)
     const list=rows.filter(r=>r.kind==='shift'&&!r.cancelled&&local(r.start).slice(0,10)>=source&&local(r.start).slice(0,10)<sourceEnd)
     check(list.length>0,'emptyweek')
     for(const r of list)add(r.employee!,instant(moveLocal(local(r.start),delta)),instant(moveLocal(local(r.end),delta)),undefined,r)
     return result
   }
   if(op==='copymonth'){
     const source=z.string().regex(/^\d{4}-\d{2}$/).parse(x.source),target=z.string().regex(/^\d{4}-\d{2}$/).parse(x.target)
     check(source!==target,'invalid');bounds(source);bounds(target)
     const list=rows.filter(r=>isShift(r)&&local(r.start).slice(0,7)===source);check(list.length,'emptyweek')
     for(const r of list){const startText=target+local(r.start).slice(7);const newDate=startText.slice(0,10);try{day(newDate)}catch{continue}
       const offset=Math.round((Date.parse(newDate+'T12:00Z')-Date.parse(local(r.start).slice(0,10)+'T12:00Z'))/86400000)
       add(r.employee!,instant(moveLocal(local(r.start),offset)),instant(moveLocal(local(r.end),offset)),undefined,r)
     }check(result.length,'emptyweek');return result
   }
   const ids=z.array(z.string().min(1)).min(1).max(50).parse(x.employees??[x.employee])
   check(new Set(ids).size===ids.length&&(!old||ids.length===1))
   const start=instant(x.start),end=instant(x.end)
   check(end>start&&end-start<=24*60*minute,'duration')
   const mode=old?'once':z.enum(['once','daily','weekly','weekdays','dates']).parse(x.repeat??'weekly')
   const startDay=local(start).slice(0,10),offsets:number[]=[]
   if(mode==='once')offsets.push(0)
   else if(mode==='dates'){
     const dates=z.array(z.string()).min(1).max(366).parse(x.dates)
     check(new Set(dates).size===dates.length,'invalid')
     for(const d of dates){day(d);const offset=Math.round((Date.parse(d+'T12:00Z')-Date.parse(startDay+'T12:00Z'))/86400000);check(Math.abs(offset)<=366,'repeatlimit');offsets.push(offset)}
   }
   else if(x.until){
     const until=day(x.until)
     const span=Math.round((Date.parse(until+'T12:00Z')-Date.parse(startDay+'T12:00Z'))/86400000)
     check(span>=0&&span<=366,'repeatlimit')
     const selected=mode==='weekdays'?z.array(z.number().int().min(0).max(6)).min(1).max(7).parse(x.weekdays):[]
     for(let i=0;i<=span;i++)if(mode==='daily'||mode==='weekly'&&i%7===0||mode==='weekdays'&&selected.includes(weekday(calendarDay(startDay,i))))offsets.push(i)
   }else{
     check(mode==='weekly','repeatlimit')
     for(let i=0;i<count(12).min(1).parse(x.weeks??1);i++)offsets.push(i*7)
   }
   check(offsets.length>0,'emptyrepeat')
   for(const i of offsets)for(const id of ids)add(id,instant(moveLocal(x.start,i)),instant(moveLocal(x.end,i)),old)
   return result
 }
 if(op==='absence'){
   const r=find('shift',x.id)
   check(manager&&r&&r.end<=now&&r.employee!==me&&!r.cancelled&&!r.absent)
   unlocked(r.start,r.end)
   check(!rows.some(v=>v.kind==='time'&&v.employee===r.employee&&overlaps(v,r.start,r.end)))
   return [{...r,absent:true,reason:text(x.reason),updated:now}]
 }
 if(op==='cancel'){
   const r=find('shift',x.id);check(manager,'permission');check(r&&!r.cancelled,'shiftmissing')
   check(r.start>=now||owner,'historical')
   check(!r.absent&&!rows.some(v=>v.kind==='time'&&v.shift===r.id),'attendance')
   unlocked(r.start,r.end)
   return [{...r,cancelled:true,publishId:null,reason:text(x.reason),updated:now}]
 }
 if(op==='request'){
   const type=z.enum(['leave','swap','correction','remote','departure']).parse(x.type)
   const id=manager&&type==='correction'&&x.employee?person(x.employee).id:me
   const reason=text(x.reason)
   let fields:Record<string,any>={}
   if(type==='swap'){
     const r=find('shift',x.id)
     check(p.swap&&r&&r.employee===me&&r.start>now&&!r.cancelled&&person(x.target).id!==me)
     fields={shift:r.id,start:r.start,end:r.end,target:x.target}
   }else if(type==='leave'){
     const start=instant(x.start),end=instant(x.end)
     check(end>start&&end>now&&end-start<=366*86400000)
     unlocked(start,end)
     fields={start,end}
   }else{
     const r=x.id?find('time',x.id):null
     check(!x.id||r&&r.employee===id)
     if(type==='remote')check(id===me&&p.driver&&actor.role==='driver'&&r&&!r.end)
     const start=type==='remote'?r!.start:instant(x.start),end=type==='remote'?now:instant(x.end)
     check(end<=now&&end>start)
     valid(id,start,end,r?.id,true)
     const openBreak=r?.breaks.find((b:Row)=>!b.end)
     const breakEnd=openBreak?instant(x.breakEnd):null
     check(!openBreak||breakEnd&&breakEnd>=openBreak.start&&breakEnd<=end,'resume')
     fields={start,end,breakEnd,record:r?.id??null,version:r?digest(JSON.stringify(r)):null}
   }
   check(!rows.some(r=>r.kind==='request'&&r.state==='pending'&&r.employee===id&&r.type===type&&r.start===fields.start),'open')
   return [make('request',{type,reason,state:'pending',created:now,by:me,...fields},id)]
 }

 if(op==='review'){
   const r=rows.find(v=>v.id===x.id)
   check(r&&r.employee)
   const result:Row[]=[]
   if(r.kind==='request'&&r.type==='swap'&&r.target===me&&!r.accepted&&r.state==='pending'){
     return [{...r,accepted:x.approve===true,state:x.approve===true?'pending':'rejected'}]
   }
   check(manager&&r.employee!==me&&r.by!==me&&r.target!==me,'self')
   const note=text(x.note)
   if(r.kind==='time'){
     check(r.review&&r.end&&x.approve===true)
     unlocked(r.start,r.end)
     return [{...r,review:false,note,reviewer:me}]
   }
   check(r.kind==='request'&&r.state==='pending')
   if(x.approve===true){
     unlocked(r.start,r.end)
     if(r.type==='swap'){
       const shift=find('shift',r.shift)
       check(r.accepted&&shift&&shift.employee===r.employee&&shift.start===r.start&&shift.end===r.end&&r.start>now&&!shift.cancelled)
       valid(person(r.target).id,r.start,r.end)
       result.push({...shift,employee:r.target,publishId:null,updated:now})
     }else if(r.type==='leave'){
       check(!rows.some(v=>v.employee===r.employee&&!v.cancelled&&(v.kind==='shift'||(v.type==='leave'&&v.state==='approved'))&&overlaps(v,r.start,r.end)),'overlap')
     }else{
       const prev=r.record?find('time',r.record):null
       check(!r.record||prev&&digest(JSON.stringify(prev))===r.version,'conflict')
       valid(r.employee,r.start,r.end,prev?.id,true)
       if(prev)unlocked(prev.start,prev.end??now)
       const breaks=(prev?.breaks??[]).map((b:Row)=>b.end?b:{...b,end:r.breakEnd})
       check(breaks.every((b:Row)=>b.end&&b.start>=r.start&&b.end<=r.end),'resume')
       result.push({...make('time',{method:'correction'},r.employee),...prev,start:r.start,end:r.end,breaks,review:false,reviewer:me,note})
     }
   }
   return [...result,{...r,state:x.approve===true?'approved':'rejected',reviewer:me,note,updated:now}]
 }
 if(op==='post'||op==='task'){
   check(manager&&(op==='post'||p.tasks))
   return [make(op,{message:text(x.message),created:now,by:me,date:op==='task'?day(x.date):today},op==='task'?person(x.employee).id:undefined)]
 }
 if(op==='ack'){
   const r=rows.find(v=>v.id===x.id)
   check(r&&(r.kind==='post'||r.kind==='task'&&r.employee===me)&&!rows.some(v=>v.kind==='ack'&&v.ref===r.id&&v.employee===me))
   return [make('ack',{ref:r.id,created:now},me)]
 }
 check(owner)
 if(op==='profile'){
   const id=person(x.employee).id
   return [{...make('profile',{},id),...rows.find(r=>r.kind==='profile'&&r.employee===id),joined:day(x.joined),expiry:x.expiry?day(x.expiry):null,position:text(x.position)}]
 }
 if(op==='close'||op==='reopen'){
   const [a,b]=bounds(x.month),old=monthly(x.month)
   check(op==='close'?!old?.locked&&now>=b:old?.locked)
   if(op==='close'){
     check(!rows.some(r=>overlaps(r,a,b)&&((r.kind==='time'&&(!r.end||r.review))||(r.kind==='request'&&r.state==='pending')||
       (r.kind==='shift'&&!r.cancelled&&!r.absent&&!rows.some(v=>v.kind==='time'&&v.employee===r.employee&&overlaps(v,r.start,r.end))))),'open')
     check(!p.pay||!people.some(u=>earnings(rows,u.id,x.month).missing),'rate')
   }
   return [{...make('period',{}),...old,month:x.month,locked:op==='close',reason:text(x.reason)}]
 }
 check(p.pay)
 const employee=person(x.employee).id
 const amount=Math.round(z.coerce.number().positive().max(1000000).parse(x.amount)*100)
 check(amount>0)
 if(op==='rate'){
   const start=instant(day(x.date)+'T00:00')
   const rates=rows.filter(r=>r.kind==='rate'&&r.employee===employee)
   const next=Math.min(Infinity,...rates.filter(r=>r.start>start).map(r=>r.start))
   unlocked(start,next)
   return [{...make('rate',{},employee),...rates.find(r=>r.start===start),start,amount,unit:z.enum(['hourly','monthly']).parse(x.unit)}]
 }
 check(op==='entry')
 const [a,b]=bounds(x.month);unlocked(a,b)
 return [make('entry',{month:x.month,amount,reason:text(x.reason),unit:z.enum(['advance','payment','tips','bonus','overtime']).parse(x.unit)},employee)]
}

export function visible(rows:Row[],actor:Person){
 const owner=actor.role==='owner',manager=owner||actor.role==='manager'
 const p=rows.find(r=>r.kind==='policy')
 return rows.filter(r=>{
   if(r.kind==='pin')return false
   if(r.kind==='policy')return true
   if(!p?.enabled)return false
   if(r.kind==='av_deadline')return !r.disabled
   if(r.kind==='av_change')return manager||r.employee===actor.id
   if(['entry','rate'].includes(r.kind))return owner||p.earnings&&p.pay&&actor.id===r.employee
   if(r.kind==='profile')return owner||actor.id===r.employee
   if(r.kind==='open_shift')return manager||r.state==='open'&&r.role===actor.role
   if(r.kind==='plan_draft'||r.kind==='plan_version'||r.kind==='staffing'||r.kind==='template')return manager
   return manager||r.employee===actor.id||r.target===actor.id||['post','period'].includes(r.kind)
 }).map(({secret,hash,salt,...r})=>{
   if(!owner&&r.kind==='policy'){
     const {lat,lon,...publicPolicy}=r
     return publicPolicy
   }
   return r
 })
}
export function notices(rows:Row[],people:Person[],now:number){
 const p=rows.find(r=>r.kind==='policy')
 const result:{recipient:string,key:string,label:string}[]=[]
 if(!p||!p.enabled)return result
 const add=(id:string,r:Row,label:string)=>result.push({recipient:id,key:[r.id,r.updated??r.created??r.expiry??r.start,label].join('-'),label})
 const managers=people.filter(u=>u.is_active&&['owner','manager'].includes(u.role))
 const tell=(r:Row,label:string)=>managers.forEach(u=>add(u.id,r,label))
 for(const r of rows){
   if(r.kind==='open_shift'&&r.state==='open'&&r.start>now&&now-r.created<86400000)people.filter(u=>u.is_active&&u.role===r.role).forEach(u=>add(u.id,r,'open_shift'))
   if(r.kind==='post'&&now-r.created<86400000)people.filter(u=>u.is_active&&!rows.some(a=>a.ref===r.id&&a.employee===u.id)).forEach(u=>add(u.id,r,'post'))
   if(!r.employee)continue
   const id=r.employee
   if(r.kind==='av_change'&&now-r.updated<86400000){
     if(r.state==='pending'||r.state==='applied')tell(r,'avupdate')
     else add(id,r,'avdecision')
   }
   if(r.kind==='open_claim'&&r.state==='pending'&&rows.some(v=>v.id===r.ref&&v.state==='open'))tell(r,'open_claim')
   if(r.kind==='plan_notice'&&now-r.created<86400000&&!r.confirmed)add(id,r,'publish')
   if(r.kind==='request'&&r.state==='pending'){tell(r,'request');if(r.target&&!r.accepted)add(r.target,r,'swap')}
   if(r.kind==='request'&&now-r.updated<86400000)add(id,r,'decision')
   if(r.kind==='profile'&&r.expiry&&instant(r.expiry+'T00:00')-now<30*86400000)people.filter(u=>u.role==='owner').forEach(u=>add(u.id,r,'expiry'))
   if(r.kind==='task'&&r.date===local(now).slice(0,10)&&!rows.some(v=>v.ref===r.id))add(id,r,'task')
   if(r.kind==='shift'){
     if(!r.publishId&&now-r.updated<86400000)add(id,r,'change')
     if(r.cancelled||r.absent)continue
     if(now>=r.start-30*minute&&now<r.start)add(id,r,'soon')
     if(now>=r.start+p.late*minute&&!rows.some(v=>v.kind==='time'&&v.employee===id&&v.start<r.end&&(v.end??Infinity)>r.start)){
       if(now<r.end)add(id,r,'late')
       if(now>=r.start+p.missed*minute&&now<r.end+86400000)tell(r,'absent')
     }
   }
   if(r.kind==='time'){
     if(r.review)tell(r,'overtime')
     if(r.end)continue
     const br=r.breaks.at(-1)
     if(br&&!br.end&&now>=br.start+p.breakLimit*minute)add(id,{...r,updated:br.start},'break')
     const end=rows.find(v=>v.id===r.shift)?.end??r.start+8*60*minute
     if(now>=end)add(id,r,now>=end+15*minute?'again':'finish')
     if(now>=end+p.missed*minute)tell(r,'missing')
   }
 }
 return result
}
