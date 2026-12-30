import {check,coverage,instant,local,net,type Person,type Row} from './model'
const hour=3600000
export const plus=(d:string,n:number)=>new Date(Date.parse(d+'T12:00Z')+n*86400000).toISOString().slice(0,10)
const midnight=(d:string)=>instant(d+'T00:00')
const sum=<T,>(a:T[],f:(v:T)=>number)=>a.reduce((n,x)=>n+f(x),0)
const unique=(a:unknown[])=>new Set(a).size
export type Sale={id:string;created_at:string;status:string;order_type:string;assigned_driver_id:string|null;payment_status:string|null;total_amount:number|string}
export type Event={order_id:string;changed_by:string|null}
export function windowFor(from:string,to:string,now:number){
 const today=local(now).slice(0,10)
 check(typeof from==='string'&&typeof to==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(from)&&/^\d{4}-\d{2}-\d{2}$/.test(to)&&from<=to&&to<=today&&from>=plus(to,-92),'range')
 midnight(to)
 return {today,recent:midnight(plus(today,-56)),begin:midnight(from),until:midnight(plus(to,1))}
}
export function report(rows:Row[],people:Person[],now:number,from:string,to:string,orders:Sale[]|null,events:Event[]|null,owner:boolean){
 const {today,begin,until}=windowFor(from,to,now)
 const policy=rows.find(r=>r.kind==='policy')!
 const finance=owner&&policy.pay===true
 const shifts=rows.filter(r=>r.kind==='shift'&&!r.cancelled),times=rows.filter(r=>r.kind==='time')
 const rates=rows.filter(r=>r.kind==='rate').sort((a,b)=>b.start-a.start)
 const shiftById=new Map(shifts.map(s=>[s.id,s]))
 const ordersByDate=new Map<string,Sale[]>(),hours=Array(24).fill(0) as number[]
 for(const o of orders??[]){
   if(['cancelled','rejected'].includes(o.status))continue
   const date=local(Date.parse(o.created_at)),key=date.slice(0,10)
   if(!ordersByDate.has(key))ordersByDate.set(key,[])
   ordersByDate.get(key)!.push(o)
   if(key>=from&&key<=to)hours[Number(date.slice(11,13))]++
 }
 const revenue=(d:string)=>orders&&owner?sum(ordersByDate.get(d)??[],o=>o.status==='completed'&&o.payment_status==='paid'?Math.round(Number(o.total_amount)*100):0):null
 const linked=new Map<string,Row>(),unlinked=times.filter(r=>!r.shift)
 for(const r of times)if(r.shift&&shiftById.get(r.shift)?.employee===r.employee&&(!linked.has(r.shift)||!r.end))linked.set(r.shift,r)
 const log=(s:Row)=>linked.get(s.id)??unlinked.find(r=>r.employee===s.employee&&r.start<s.end&&(r.end??now)>s.start)
 const late=(s:Row,r:Row)=>r.start>s.start+policy.late*60000
 const missed=(s:Row)=>s.absent||now>=Math.min(s.end,s.start+policy.missed*60000)
 const start=midnight(today),stop=midnight(plus(today,1))
 const live=people.flatMap(u=>{
   const active=times.find(r=>r.employee===u.id&&!r.end)
   const list=shifts.filter(s=>s.employee===u.id&&s.start<stop&&s.end>start)
   const entries=list.map(s=>({s,r:log(s)})) as {s?:Row;r?:Row}[]
   if(active&&!entries.some(e=>e.r===active))entries.push({r:active})
   return entries.map(({s,r})=>({
     id:u.id,role:u.role,start:s?.start as number|undefined,end:s?.end as number|undefined,clock:r?.start as number|undefined,
     finish:r?.end as number|undefined,late:!!(s&&r&&late(s,r)),
     state:r?r.end?'finished':r.breaks.some((b:Row)=>!b.end)?'break':'working':missed(s!)?'absent':s!.start>now?'upcoming':now>s!.start+policy.late*60000?'late':'due'
   }))
 }).sort((a,b)=>(a.start??0)-(b.start??0))
 const groups=Array.from(new Set([...people.map(u=>u.role),'kitchen','driver','waiter']))
 const min:Record<string,number>={driver:policy.minDriver,waiter:policy.minWaiter,kitchen:policy.minKitchen}
 const coverageRows=rows.filter(r=>r.kind==='staffing'&&!r.disabled||r.kind==='shift'&&!r.absent)
 const slots=(d:string)=>coverage(coverageRows,people,d)
 const current=[...slots(plus(today,-1)),...slots(today)].filter(s=>s.start<=now&&s.end>now)
 const departments=groups.map(role=>{
   const rules=current.filter(s=>s.role===role)
   const scheduled=unique(live.filter(l=>l.role===role&&l.start!<=now&&l.end!>now).map(l=>l.id))
   const required=rules.length?Math.max(...rules.map(s=>s.required)):coverageRows.some(r=>r.kind==='staffing'&&r.role===role)?0:min[role]??scheduled
   const working=unique(live.filter(l=>l.role===role&&l.state==='working').map(l=>l.id))
   return {role,required,working,scheduled,end:rules.length?Math.min(...rules.map(s=>s.end)):now+2*hour}
 })
 const outlook=Array.from({length:7},(_,i)=>{
   const date=plus(today,i+1),rules=slots(date)
   const samples=Array.from({length:8},(_,j)=>revenue(plus(date,-7*(j+(i===6?2:1))))).filter((v):v is number=>v!==null&&v>0)
   const required=sum(groups,role=>Math.max(0,...rules.filter(s=>s.role===role).map(s=>s.required)))
   const a=midnight(date),b=midnight(plus(date,1))
   const scheduled=unique(shifts.filter(s=>!s.absent&&s.start<b&&s.end>a).map(s=>s.employee))
   return {date,required:rules.length?required:null,scheduled,gaps:rules.filter(s=>s.missing),sales:samples.length>=4?Math.round(sum(samples,v=>v)/samples.length):null,samples:samples.length}
 })
 const team=people.map(u=>{
   const list=times.filter(r=>r.employee===u.id),plans=shifts.filter(s=>s.employee===u.id)
   const worked=list.filter(r=>r.start<until&&(r.end??now)>begin)
   const due=plans.filter(s=>s.start>=begin&&s.start<until&&(log(s)||missed(s)))
   const arrivals=due.flatMap(s=>{const r=log(s);return r?[Math.max(0,(r.start-s.start)/60000)]:[]})
   const delays=arrivals.filter(n=>n>policy.late)
   return {id:u.id,role:u.role,due:due.length,present:arrivals.length,late:delays.length,delay:sum(delays,v=>v)/(delays.length||1),
    breaks:sum(worked,r=>sum<Row>(r.breaks,b=>Math.max(0,Math.min(until,b.end??now)-Math.max(begin,b.start))))/hour,
    orders:events?unique(events.filter(e=>e.changed_by===u.id).map(e=>e.order_id)):null,
    deliveries:orders?orders.filter(o=>o.assigned_driver_id===u.id&&o.order_type==='delivery'&&o.status==='completed'&&Date.parse(o.created_at)>=begin&&Date.parse(o.created_at)<until).length:null,
    planned:0,worked:0,extra:0,cost:0,missing:false}
 })
 const cache=new Map<string,ReturnType<typeof calculate>>()
 function calculate(date:string){
   const a=midnight(date),b=midnight(plus(date,1)),cut=Math.min(b,now)
   const day={date,planned:0,worked:0,extra:0,plannedCost:0,cost:0,extraCost:0,missing:false,missingPlan:false,scheduled:0,due:0,present:0,sales:revenue(date)}
   const plans=shifts.filter(s=>s.start<b&&s.end>a),records=times.filter(r=>r.start<cut&&(r.end??now)>a)
   for(const u of team){
     const mine=plans.filter(s=>s.employee===u.id),logs=records.filter(r=>r.employee===u.id)
     const rate=finance?rates.find(r=>r.employee===u.id&&r.start<=a):undefined
     const monthly=rate?.unit==='monthly'?rate.amount/new Date(Date.UTC(+date.slice(0,4),+date.slice(5,7),0)).getUTCDate():0
     const hourly=rate?.unit==='hourly'?rate.amount:0
     const planned=sum(mine,s=>(Math.min(b,s.end)-Math.max(a,s.start))/hour*(1-(s.breakMinutes??0)*60000/(s.end-s.start)))
     const worked=sum(logs,r=>net(r,a,cut))/hour
     const extra=sum(logs,r=>{const s=shiftById.get(r.shift);return s&&s.end<cut?net(r,Math.max(a,s.end),cut)/hour:0})
     const cost=monthly+worked*hourly
     day.planned+=planned;day.worked+=worked;day.extra+=extra;day.cost+=cost;day.plannedCost+=monthly+planned*hourly;day.extraCost+=extra*hourly
     if(!rate&&worked>0)day.missing=true
     if(!rate&&planned>0)day.missingPlan=true
     if(date>=from&&date<=to){u.planned+=planned;u.worked+=worked;u.extra+=extra;u.cost+=cost;u.missing||=!rate&&worked>0}
   }
   day.scheduled=plans.filter(s=>s.start>=a).length
   for(const s of plans)if(s.start>=a&&(log(s)||missed(s))){day.due++;if(log(s))day.present++}
   return {...day,cost:finance&&!day.missing?Math.round(day.cost):null,plannedCost:finance&&!day.missingPlan?Math.round(day.plannedCost):null,extraCost:finance&&!day.missing?Math.round(day.extraCost):null}
 }
 const days=(first:string,last:string)=>{
   const result=[]
   for(let d=first;d<=last;d=plus(d,1)){if(!cache.has(d))cache.set(d,calculate(d));result.push(cache.get(d)!)}
   return result
 }
 const series=days(from,to)
 function total(list:typeof series){
   const value=(key:'cost'|'plannedCost'|'extraCost'|'sales')=>list.some(d=>d[key]===null)?null:sum(list,d=>d[key]!)
   return {cost:value('cost'),plannedCost:value('plannedCost'),extraCost:value('extraCost'),sales:value('sales'),worked:sum(list,d=>d.worked),planned:sum(list,d=>d.planned),extra:sum(list,d=>d.extra)}
 }
 const month=total(days(today.slice(0,7)+'-01',today))
 const premiums=finance?sum(rows.filter(r=>r.kind==='entry'&&r.unit==='overtime'&&r.month===today.slice(0,7)),r=>r.amount):null
 return {live,departments,outlook,series,hours,month,premiums,today:total(days(today,today)),selected:total(series),team:team.map(u=>({...u,cost:finance&&!u.missing?Math.round(u.cost):null})),finance}
}
