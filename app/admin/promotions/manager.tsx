'use client'
import {useState,useTransition} from 'react'
import {useRouter} from 'next/navigation'
import {channels,kinds,localClock,occurs,overlaps,status,type Campaign,type Promo} from '@/lib/promotions'
import {savePromotion} from './actions'
import './manager.css'
type Choice={id:string;name:string}
type Metric={campaign:string;sales:number;savings:number;orders_count:number;views:number}
const labels=['Editorial feature','Percentage off','Amount off','Special unit price','Meal combination','Free product','Free delivery']
const days=['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
const money=(n:number)=>Number(n).toFixed(2)+' zł'
function fresh():Promo{
 const {day}=localClock()
 return {en:'',pl:'',descEn:'',descPl:'',photo:'',badge:'',kind:'feature',code:'',start:day,end:day,from:'00:00',until:'24:00',days:['1','2','3','4','5','6','7'],dates:[],channels:['delivery','takeaway'],dishes:[],categories:[],gift:'',buy:1,minimum:0,value:0,cap:0,priority:1,first:false,limit:0,daily:0,perPerson:0,cost:0}
}
export default function Manager({rows,history,metrics,dishes,categories,photos}:{rows:Campaign[];history:{promotion_id:string;revision:number;editor:string;spec:Promo;changed_at:string;state:string}[];metrics:Metric[];dishes:(Choice&{price:number})[];categories:Choice[];photos:(Choice&{src:string})[]}){
 const router=useRouter()
 const [edit,setEdit]=useState<Campaign|null>(null),[busy,start]=useTransition(),[message,say]=useState(''),[month,calendar]=useState(localClock().day.slice(0,7)),[date,setDate]=useState('')
 const s=edit?.spec||fresh()
 function patch(v:Partial<Promo>){if(edit)setEdit({...edit,spec:{...s,...v}})}
 function open(spec:Promo,c?:Campaign){say('');setEdit(c?{...c,spec}:{id:'',revision:0,editor:'',updated_at:'',state:'draft',spec});window.scrollTo(0,0)}
 function save(c:Campaign,state:string){
  say('')
  start(async()=>{
   try{
    const r=await savePromotion({...c,id:c.id||undefined,state})
    if(r.error){say(r.error);return}
    setEdit(null);say('Campaign saved · '+state);router.refresh()
   }catch{say('Unable to save. Check your connection.')}
  })
 }
 function field(k:keyof Promo,label:string,type='text',scale=1){
  const value=s[k]
  return <label>{label}<input type={type} min={type==='number'?0:undefined} step={scale===100?'0.01':undefined} value={typeof value==='number'?value/scale:String(value)} onChange={e=>patch({[k]:type==='number'?Math.round(Number(e.target.value)*scale):e.target.value})}/></label>
 }
 function choices(k:'days'|'channels'|'dishes'|'categories',list:Choice[]){
  const values:string[]=s[k]
  return <div className="pc-options">{list.map(v=><label key={v.id}><input type="checkbox" checked={values.includes(v.id)} onChange={()=>patch({[k]:values.includes(v.id)?values.filter(id=>id!==v.id):[...values,v.id]})}/>{v.name}</label>)}</div>
 }
 const conflict=rows.filter(c=>c.id!==edit?.id&&c.state==='published'&&overlaps(c.spec,s))
 const photo=photos.find(p=>p.id===s.photo)
 const net=s.kind==='combo'||s.kind==='price'?s.value/100:null
 const monthDays=month?new Date(Date.UTC(+month.slice(0,4),+month.slice(5),0)).getUTCDate():0
 return <main className="pc-manager">
 <header><div><small>Owner · Europe/Warsaw</small><h1>Promotions & specials</h1></div>
 <button className="pc-main" disabled={busy} onClick={()=>edit?setEdit(null):open(fresh())}>{edit?'Close editor':'+ New promotion'}</button></header>
 <p role="status">{message}</p>
 {edit?<fieldset disabled={busy}>
 <h2>Offer details</h2>
 <div className="pc-grid">{field('en','English title')}{field('pl','Polish title')}{field('descEn','English description')}{field('descPl','Polish description')}{field('badge','Badge')}{field('priority','Priority')}
 <label>Photo · Settings → Gallery<select value={s.photo} onChange={e=>patch({photo:e.target.value})}><option value="">Default image</option>{photos.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
 <label>Offer type<select value={s.kind} onChange={e=>patch({kind:e.target.value as Promo['kind'],value:0,cap:0,gift:'',categories:[],...(e.target.value==='delivery'?{channels:['delivery'] as Promo['channels']}:{})})}>{kinds.map((k,i)=><option value={k} key={k}>{labels[i]}</option>)}</select></label></div>
 <h2>Schedule</h2><p>End date included. Use 24:00 for midnight. Selected dates override weekdays.</p>
 <div className="pc-grid">{field('start','Start','date')}{field('end','End','date')}{field('from','From','time')}{field('until','Until · HH:mm')}</div>
 {choices('days',days.map((name,i)=>({id:String(i+1),name})))}
 <div className="pc-actions"><input aria-label="Specific date" type="date" value={date} onChange={e=>setDate(e.target.value)}/><button onClick={()=>date&&patch({dates:Array.from(new Set([...s.dates,date])).sort()})}>Add date</button>{s.dates.map(d=><button key={d} onClick={()=>patch({dates:s.dates.filter(x=>x!==d)})}>{d} ×</button>)}</div>
 <h2>Channels & dishes</h2>{choices('channels',channels.map(id=>({id,name:id.replaceAll('_',' ')})))}
 <details><summary>Dishes · {s.dishes.length} selected</summary>{choices('dishes',dishes)}</details>
 {!['combo','price','gift'].includes(s.kind)&&<details><summary>Categories · {s.categories.length} selected</summary>{choices('categories',categories)}</details>}
 <p>{s.kind==='combo'?'One of each checked dish, once per order.':s.kind==='gift'?'Select qualifying dishes above. Customers must also add the free item.':'With no selection, the entire food basket qualifies.'}</p>
 {s.kind!=='feature'&&<><h2>Pricing & limits</h2><p>Amounts in PLN. Zero limits mean unlimited. Codes are case insensitive. Leave blank for automatic pricing. The highest eligible saving wins.</p>
 <div className="pc-grid">{s.kind==='gift'?<>{field('buy','Buy quantity','number')}<label>Free product<select value={s.gift} onChange={e=>patch({gift:e.target.value})}><option value="">Select</option>{dishes.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label></>:s.kind!=='delivery'&&field('value',s.kind==='percent'?'Discount %':labels[kinds.indexOf(s.kind)]+' · PLN','number',s.kind==='percent'?1:100)}
 {field('minimum','Minimum food subtotal','number',100)}{['percent','fixed'].includes(s.kind)&&field('cap','Maximum saving','number',100)}
 {field('code','Optional code')}{field('limit','Total uses','number')}{field('daily','Daily uses','number')}{field('perPerson','Uses per phone','number')}{net!==null&&field('cost','Estimated cost per deal','number',100)}</div>
 <label><input type="checkbox" checked={s.first} onChange={e=>patch({first:e.target.checked})}/> First order per phone number</label>
 <p>Phone limits use the number entered at checkout. QR orders cannot use them.</p>
 {net!==null&&s.cost>0&&<p role="alert">Estimated gross margin per deal {money(net-s.cost/100)} {net*100<=s.cost?'· At or below cost':''}</p>}</>}
 {conflict.length>0&&<p role="alert">Overlapping schedules · {conflict.map(c=>c.spec.en).join(', ')}. Discounts never stack.</p>}
 <h2>Preview</h2><div className="pc-preview" style={{backgroundImage:'linear-gradient(90deg,#211003ed,transparent),url("'+(photo?.src||'/images/chicken_biryani.webp')+'")'}}><small>{s.badge}</small><h2>{s.en||'English title'}</h2><p>{s.descEn}</p><h2>{s.pl||'Polish title'}</h2><p>{s.descPl}</p><b>{s.from}–{s.until}</b></div>
 <div className="pc-actions">{edit.state!=='published'&&<button onClick={()=>save(edit,'draft')}>Save draft</button>}<button className="pc-main" onClick={()=>save(edit,'published')}>Publish schedule</button><button onClick={()=>setEdit(null)}>Cancel</button></div>
 {message&&<p role="alert">{message}</p>}
 </fieldset>:<>
 <p>Discounts apply once per order. Sales exclude rejected and cancelled orders. Views count visible promotion banners.</p>
 {!rows.length&&<article>No campaigns yet. Create a draft to preview your first special.</article>}
 {rows.map(c=>{
 const m=metrics.find(v=>v.campaign===c.id)
 return <article key={c.id}><header><div><small>{status(c)} · {c.spec.start} – {c.spec.end} · {c.spec.from}–{c.spec.until}</small><h2>{c.spec.en}</h2>{c.spec.pl}</div>
 <div className="pc-actions"><button onClick={()=>open(c.spec,c)}>Edit</button><button onClick={()=>open(c.spec)}>Duplicate</button>
 {c.state==='published'&&<button disabled={busy} onClick={()=>save(c,'paused')}>Pause now</button>}
 {c.state==='paused'&&<button disabled={busy} onClick={()=>save(c,'published')}>Resume</button>}
 {c.state!=='archived'&&<button disabled={busy} onClick={()=>save(c,'archived')}>Archive</button>}</div></header>
 {m&&<p>{m.views} views · {m.orders_count} orders · {money(m.sales)} sales · {money(m.savings)} saved · {+m.orders_count?money(+m.sales/+m.orders_count):'—'} average · {+m.views?(100*+m.orders_count/+m.views).toFixed(1)+'%':'—'} orders per view</p>}
 <details><summary>Version history</summary>{history.filter(h=>h.promotion_id===c.id).map(h=><p key={h.revision}>v{h.revision} · {h.state} · {new Date(h.changed_at).toLocaleString()} · {h.editor} <button onClick={()=>open(h.spec,c)}>Review & restore</button></p>)}</details></article>
 })}
 <h2>Campaign calendar</h2><input aria-label="Month" type="month" value={month} onChange={e=>calendar(e.target.value)}/>
 <div className="pc-calendar">{Array.from({length:monthDays},(_,i)=>{const day=month+'-'+String(i+1).padStart(2,'0');return <div key={day}><b>{day.slice(-2)} {days[(new Date(day+'T12:00Z').getUTCDay()+6)%7]}</b>{rows.filter(c=>c.state==='published'&&occurs(c.spec,day)).map(c=><p key={c.id}>{c.spec.en} · {c.spec.from}</p>)}</div>})}</div></>}
 </main>
}