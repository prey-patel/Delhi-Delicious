'use client'
import {useState} from 'react'
import Link from 'next/link'
import {edition,scenes,type Edition} from '@/lib/home-edition'
import {publishHome} from './save'
type Choice={id:string;name:string;src?:string}
export default function Editor({initial,revision,dishes,categories,photos}:{initial:Edition;revision:string|null;dishes:Choice[];categories:Choice[];photos:Choice[]}){
 const [cfg,set]=useState(initial),[rev,stamp]=useState(revision),[live,update]=useState(initial),[busy,wait]=useState(false),[message,say]=useState('')
 const key='home-edition:'+locationKey()
 function locationKey(){return typeof window==='undefined'?'':location.host}
 const field='block w-full border border-stone-200 rounded-lg bg-white p-3 mt-1 text-sm text-stone-900 focus:border-amber-700 focus:outline-none'
 const photoById=(id:string)=>photos.find(p=>p.id===id)
 function copy(k:string,label:string){
 return <div key={k} className="my-4"><b>{label}</b><div className="grid md:grid-cols-2 gap-3 mt-1">{(['pl','en'] as const).map(lang=><label key={lang} className="text-xs font-semibold text-stone-600">{lang.toUpperCase()}<textarea className={field} maxLength={800} value={cfg.text[k]?.[lang]||''} onChange={e=>set({...cfg,text:{...cfg.text,[k]:{pl:cfg.text[k]?.pl||'',en:cfg.text[k]?.en||'',[lang]:e.target.value}}})}/></label>)}</div></div>
 }
 function art(id:string,label:string){
 const chosen=cfg.art[id]?photoById(cfg.art[id]):undefined
 return <div key={id} className="my-3 flex items-center gap-3">
  {chosen?.src&&<img src={chosen.src} alt={chosen.name} className="w-16 h-16 rounded-lg object-cover border border-stone-200 shrink-0"/>}
  <label className="block flex-1 text-sm font-medium">{label}<select className={field} value={cfg.art[id]||''} onChange={e=>set({...cfg,art:{...cfg.art,[id]:e.target.value}})}><option value="">Default image</option>{photos.map((p,i)=><option key={p.id} value={p.id}>{i+1} · {p.name}</option>)}</select></label>
 </div>
 }
 function select(label:string,options:Choice[],ids:string[],change:(v:string[])=>void){
 return <div className="my-3" key={label}><b>{label}</b>{ids.map((id,i)=>{
  const match=options.find(d=>d.id===id)
  return <div className="flex items-center justify-between gap-3 border-b border-stone-100 py-2" key={id}>
   <div className="flex items-center gap-3 min-w-0">
    {match?.src&&<img src={match.src} alt={match.name} className="w-11 h-11 rounded object-cover border border-stone-200 shrink-0"/>}
    <span className="truncate text-sm">{i+1}. {match?.name||'Unavailable'}</span>
   </div>
   <button type="button" onClick={()=>change(ids.filter(x=>x!==id))} className="text-xs font-semibold text-red-700 hover:bg-red-50">Remove</button>
  </div>})}
 <select className={field} value="" disabled={ids.length>=10} onChange={e=>change([...ids,e.target.value])}><option disabled value="">Add in display order…</option>{options.filter(d=>!ids.includes(d.id)).map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
 }
 function preview(lang:string){sessionStorage.setItem('home-preview',JSON.stringify(cfg));window.open('/'+lang+'#home-preview','_blank')}
 function restore(suffix:string){const data=localStorage.getItem(key+suffix);if(data){set(edition(JSON.parse(data)));say('Loaded for review. Publish to apply.')}else say('No saved copy on this browser.')}
 async function publish(){
 wait(true)
 try{const next=await publishHome(cfg,rev)
 if(!next){say('Check the video path and fields, or reload if another owner published changes.');return}
 stamp(next);update(cfg);say('Published.')
 try{localStorage.setItem(key+'previous',JSON.stringify(live))}catch{say('Published. Browser backup unavailable.')}
 }catch{say('Could not confirm publication. Reload to verify.')}finally{wait(false)}
 }
 return <main className="max-w-4xl mx-auto p-6 text-stone-900 bg-white rounded-2xl border border-stone-200 shadow-sm [&_summary]:cursor-pointer [&_summary]:font-bold [&_details]:py-5 [&_details]:border-b [&_details]:border-stone-200 [&_button]:rounded-lg [&_button]:px-3.5 [&_button]:py-2 [&_button]:bg-orange-50 [&_button]:text-sm [&_button]:font-medium">
 <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-stone-200">
  <div><h1 className="text-2xl sm:text-3xl font-semibold">Homepage manager</h1>
  <p className="mt-1 text-sm text-stone-600">Blank fields use the default restaurant copy. Upload new images under Settings → Photo Gallery.</p></div>
  <Link href="/admin/settings" className="text-sm font-semibold text-amber-900 underline underline-offset-4">← Back to Settings</Link>
 </div>
 <fieldset disabled={busy}>
 <details open><summary>Sections · visibility and order</summary>
 {cfg.order.map((s,i)=><div key={s} className="flex items-center gap-2 my-2 capitalize"><label className="flex-1 text-sm"><input type="checkbox" checked={!cfg.hidden.includes(s)} onChange={()=>set({...cfg,hidden:cfg.hidden.includes(s)?cfg.hidden.filter(v=>v!==s):[...cfg.hidden,s]})}/> {s}</label>
 {[-1,1].map(n=><button type="button" key={n} aria-label={s+(n<0?' up':' down')} disabled={!cfg.order[i+n]} onClick={()=>{const order=cfg.order.slice();order.splice(i,1);order.splice(i+n,0,s);set({...cfg,order})}}>{n<0?'↑':'↓'}</button>)}</div>)}</details>
 <details><summary>Opening film (Hero)</summary><label className="block my-2 text-sm"><input type="checkbox" checked={cfg.motion} onChange={()=>set({...cfg,motion:!cfg.motion})}/> Scroll animation</label>
 {scenes.map((s,i)=><div key={i} className="pt-3 border-t border-stone-100 mt-3">{art('scene'+i,(i+1)+' · '+s[1])}{copy('title'+i,'Headline')}{copy('caption'+i,'Caption')}</div>)}</details>
 <details><summary>Signature dishes and menu photography</summary>{select('Featured dishes',dishes,cfg.dishes,v=>set({...cfg,dishes:v}))}{dishes.filter(d=>cfg.dishes.includes(d.id)).concat(categories).map(c=>art(c.id,c.name))}</details>
 <details><summary>Our story</summary>{copy('storyTitle','Headline')}{copy('storyBody','Restaurant story')}{art('story','Dining room')}</details>
 <details><summary>Chef profile</summary>{art('chef','Portrait')}{['bio','philosophy','favourite','speciality','message'].map(k=>copy(k,k))}{art('signature','Signature')}<label className="block text-sm font-medium">Kitchen video · /videos/name.mp4 or .webm<input className={field} value={cfg.film} onChange={e=>set({...cfg,film:e.target.value})}/></label></details>
 <details><summary>Gallery, events and location</summary>{select('Gallery photos',photos,cfg.gallery,v=>set({...cfg,gallery:v}))}{copy('events','Event services')}{art('exterior','Exterior photo')}{copy('parking','Parking')}</details>
 <details><summary>FAQ answers</summary>{['Dietary options','Spice','Delivery area','Fees','Bookings','Catering','Allergens','Payment methods'].map((l,i)=>copy('faq'+i,l))}</details>
 <div className="sticky bottom-2 z-20 flex flex-wrap items-center gap-2 py-3 px-4 mt-4 bg-white/95 backdrop-blur border border-stone-200 rounded-xl shadow-md">
  <button type="button" onClick={()=>{localStorage.setItem(key+'draft',JSON.stringify(cfg));say('Draft saved on this browser.')}}>Save local draft</button>
  <button type="button" onClick={()=>restore('draft')}>Load draft</button>
  <button type="button" onClick={()=>restore('previous')}>Previous local version</button>
  <button type="button" onClick={()=>preview('pl')}>Preview PL</button>
  <button type="button" onClick={()=>preview('en')}>Preview EN</button>
  <button type="button" style={{background:'#903b12',color:'white',marginLeft:'auto'}} onClick={publish}>{busy?'Publishing…':'Publish homepage'}</button>
 </div></fieldset>{message&&<p role="status" className="mt-3 text-sm font-semibold text-amber-900">{message}</p>}</main>
}
