import {z} from 'zod'
export const channels=['delivery','takeaway','qr','pos_delivery','pos_takeaway','pos_dine_in'] as const
export const kinds=['feature','percent','fixed','price','combo','gift','delivery'] as const
const date=z.string().date()
const amount=z.number().int().min(0).max(10000000)
const time=z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/)
const ids=z.array(z.string().uuid()).max(150).refine(a=>a.length===new Set(a).size)
export const promoSchema=z.object({
 en:z.string().trim().min(2).max(85),pl:z.string().trim().min(2).max(85),
 descEn:z.string().trim().max(400),descPl:z.string().trim().max(400),badge:z.string().trim().max(30),
 photo:z.union([z.literal(''),z.string().uuid()]),priority:amount,
 kind:z.enum(kinds),code:z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{0,30}$/),
 start:date,end:date,from:time,until:z.union([time,z.literal('24:00')]),
 days:z.array(z.enum(['1','2','3','4','5','6','7'])).max(7),dates:z.array(date).max(366),
 channels:z.array(z.enum(channels)).min(1),dishes:ids,categories:ids,
 value:amount,minimum:amount,cap:amount,buy:z.number().int().min(1).max(50),
 gift:z.union([z.literal(''),z.string().uuid()]),limit:amount,daily:amount,perPerson:amount,first:z.boolean(),cost:amount
}).superRefine((s,c)=>{
 const issue=(message:string)=>c.addIssue({code:'custom',message})
 if(s.start>s.end||s.until<=s.from||(!s.days.length&&!s.dates.length)||s.dates.some(d=>d<s.start||d>s.end))issue('Check dates, days and times. Split overnight offers at midnight.')
 if(['percent','fixed','price','combo'].includes(s.kind)&&(!s.value||s.kind==='percent'&&s.value>100))issue('Enter a valid discount or price.')
 if(['price','combo','gift'].includes(s.kind)&&(s.dishes.length<(s.kind==='combo'?2:1)||s.categories.length))issue('Choose individual dishes only. Combos need at least two.')
 if(s.kind==='gift'&&!s.gift)issue('Choose a free product.')
 if(s.kind==='delivery'&&s.channels.some(v=>!v.endsWith('delivery')))issue('Choose only delivery channels.')
 if((s.first||s.perPerson)&&s.channels.includes('qr'))issue('QR orders have no verified phone. Remove QR or phone limits.')
 if(s.kind==='feature'&&(s.code||s.minimum||s.perPerson||s.limit||s.first||s.daily))issue('Editorial features have no discount or redemption rules.')
 if(['gift','delivery','combo','price'].includes(s.kind)&&s.cap)issue('Caps are for fixed and percentage discounts only.')
})
export type Promo=z.infer<typeof promoSchema>
export type Campaign={id:string;revision:number;state:string;spec:Promo;updated_at:string;editor:string}
export function localClock(now=new Date()){
 const parts=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(now)
 return {day:parts.slice(0,10),time:parts.slice(-5)}
}
export function occurs(s:Promo,d:string){
 return d>=s.start&&d<=s.end&&(s.dates.length?s.dates.includes(d):s.days.some(v=>Number(v)===(new Date(d+'T12:00Z').getUTCDay()||7)))
}
export function status(p:Campaign,now=localClock()){
 const s=p.spec
 if(p.state!=='published')return p.state
 if(s.end<now.day||s.end===now.day&&s.until<=now.time)return 'expired'
 return occurs(s,now.day)&&s.from<=now.time&&s.until>now.time?'active':'scheduled'
}
export function overlaps(a:Promo,b:Promo){
 if(a.start>b.end||b.start>a.end||a.from>=b.until||b.from>=a.until||!a.channels.some(k=>b.channels.includes(k)))return false
 if(a.dates.length||b.dates.length)return (a.dates.length?a.dates:b.dates).some(d=>occurs(a,d)&&occurs(b,d))
 const d=new Date((a.start>b.start?a.start:b.start)+'T12:00Z')
 for(let i=0;i<7;i++,d.setUTCDate(d.getUTCDate()+1)){
  const day=d.toISOString().slice(0,10)
  if(occurs(a,day)&&occurs(b,day))return true
 }
 return false
}
