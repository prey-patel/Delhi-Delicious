import {z} from 'zod'
import {randomUUID,randomBytes,scryptSync,timingSafeEqual,createHash,createHmac} from 'node:crypto'
export type Person={id:string;role:string;full_name:string|null;is_active:boolean}
export type Row={id:string;kind:string;employee?:string;[k:string]:any}
export const defaults={enabled:false,radius:100,early:15,late:10,missed:30,breakLimit:30,paid:false,earnings:true,swap:true,notify:true,kiosk:true,
  gps:true,qr:true,unscheduled:false,driver:true,planning:true,pay:true,tasks:true,minKitchen:1,minWaiter:1,minDriver:0}
const count=(n:number)=>z.coerce.number().int().min(0).max(n)
const flag=z.boolean()
const policy=z.object({enabled:flag,radius:count(500).min(20),early:count(120),late:count(120),missed:count(240).min(5),breakLimit:count(240).min(1),paid:flag,
 earnings:flag,swap:flag,notify:flag,kiosk:flag,gps:flag,qr:flag,unscheduled:flag,driver:flag,planning:flag,pay:flag,tasks:flag,
 minKitchen:count(50),minWaiter:count(50),minDriver:count(50),lat:z.coerce.number().min(-90).max(90),lon:z.coerce.number().min(-180).max(180)})
const minute=60000
const format=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
export const local=(ts:number)=>format.format(ts).replace(' ','T')
const calendarDay=(s:string,n:number)=>new Date(Date.parse(s+'T12:00Z')+n*86400000).toISOString().slice(0,10)
const weekday=(s:string)=>(new Date(s+'T12:00Z').getUTCDay()+6)%7
const moveLocal=(s:string,n:number)=>calendarDay(s.slice(0,10),n)+s.slice(10)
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
 if(op==='shift'||op==='copyweek'){
   check(manager,'permission');check(p.planning,'planning')
   const old=x.id?find('shift',x.id):undefined
   check(!x.id||op==='shift'&&old&&!old.cancelled,'shiftmissing')
   const result:Row[]=[]
   const add=(id:string,start:number,end:number,previous?:Row)=>{
     check(result.length<500,'batchlimit');person(id)
     const historical=start<now||!!previous&&previous.start<now
     if(historical){check(owner,'historical');check(typeof x.reason==='string'&&x.reason.trim().length>0,'reason')}
     if(previous){
       unlocked(previous.start,previous.end)
       check(!previous.absent&&!rows.some(r=>r.kind==='time'&&r.shift===previous.id),'attendance')
     }
     valid(id,start,end,previous?.id)
     check(!result.some(r=>r.employee===id&&overlaps(r,start,end)),'overlap')
     result.push({...make('shift',{},id),...previous,employee:id,start,end,updated:now,...(historical?{reason:text(x.reason)}:{})})
   }
   if(op==='copyweek'){
     const source=day(x.source),target=day(x.target)
     check(source!==target&&weekday(source)===0&&weekday(target)===0,'weekstart')
     const delta=Math.round((Date.parse(target+'T12:00Z')-Date.parse(source+'T12:00Z'))/86400000)
     const sourceEnd=calendarDay(source,7)
     const list=rows.filter(r=>r.kind==='shift'&&!r.cancelled&&local(r.start).slice(0,10)>=source&&local(r.start).slice(0,10)<sourceEnd)
     check(list.length>0,'emptyweek')
     for(const r of list)add(r.employee!,instant(moveLocal(local(r.start),delta)),instant(moveLocal(local(r.end),delta)))
     return result
   }
   const ids=z.array(z.string().min(1)).min(1).max(50).parse(x.employees??[x.employee])
   check(new Set(ids).size===ids.length&&(!old||ids.length===1))
   const start=instant(x.start),end=instant(x.end)
   check(end>start&&end-start<=24*60*minute,'duration')
   const mode=old?'once':z.enum(['once','daily','weekly','weekdays']).parse(x.repeat??'weekly')
   const startDay=local(start).slice(0,10),offsets:number[]=[]
   if(mode==='once')offsets.push(0)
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
   return [{...r,cancelled:true,reason:text(x.reason),updated:now}]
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
       result.push({...shift,employee:r.target,updated:now})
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
   if(['entry','rate'].includes(r.kind))return owner||p.earnings&&p.pay&&actor.id===r.employee
   if(r.kind==='profile')return owner||actor.id===r.employee
   return manager||r.employee===actor.id||r.target===actor.id||['post','period'].includes(r.kind)
 }).map(({secret,hash,salt,...r})=>r)
}
export function notices(rows:Row[],people:Person[],now:number){
 const p=rows.find(r=>r.kind==='policy')
 const result:{recipient:string,key:string,label:string}[]=[]
 if(!p||!p.enabled)return result
 const add=(id:string,r:Row,label:string)=>result.push({recipient:id,key:[r.id,r.updated??r.created??r.expiry??r.start,label].join('-'),label})
 const managers=people.filter(u=>u.is_active&&['owner','manager'].includes(u.role))
 const tell=(r:Row,label:string)=>managers.forEach(u=>add(u.id,r,label))
 for(const r of rows){
   if(r.kind==='post'&&now-r.created<86400000)people.filter(u=>u.is_active&&!rows.some(a=>a.ref===r.id&&a.employee===u.id)).forEach(u=>add(u.id,r,'post'))
   if(!r.employee)continue
   const id=r.employee
   if(r.kind==='request'&&r.state==='pending'){tell(r,'request');if(r.target&&!r.accepted)add(r.target,r,'swap')}
   if(r.kind==='request'&&now-r.updated<86400000)add(id,r,'decision')
   if(r.kind==='profile'&&r.expiry&&instant(r.expiry+'T00:00')-now<30*86400000)people.filter(u=>u.role==='owner').forEach(u=>add(u.id,r,'expiry'))
   if(r.kind==='task'&&r.date===local(now).slice(0,10)&&!rows.some(v=>v.ref===r.id))add(id,r,'task')
   if(r.kind==='shift'){
     if(now-r.updated<86400000)add(id,r,'change')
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
