'use client'
import {useState} from 'react'
import {edition,regions,scenes,type Edition} from '@/lib/home-edition'
import {publishHome} from './save'
type Choice={id:string;name:string}
export default function Editor({initial,revision,dishes,categories,photos}:{initial:Edition;revision:string|null;dishes:Choice[];categories:Choice[];photos:Choice[]}){
 const [cfg,set]=useState(initial),[rev,stamp]=useState(revision),[live,update]=useState(initial),[busy,wait]=useState(false),[message,say]=useState('')
 const key='home-edition:'+locationKey()
 function locationKey(){return typeof window==='undefined'?'':location.host}
 const field='block w-full border rounded-lg bg-white p-3 mt-1 text-sm text-stone-900'
 function copy(k:string,label:string){
 return <div key={k} className="my-4"><b>{label}</b><div className="grid md:grid-cols-2 gap-3">{(['pl','en'] as const).map(lang=><label key={lang}>{lang.toUpperCase()}<textarea className={field} maxLength={800} value={cfg.text[k]?.[lang]||''} onChange={e=>set({...cfg,text:{...cfg.text,[k]:{pl:cfg.text[k]?.pl||'',en:cfg.text[k]?.en||'',[lang]:e.target.value}}})}/></label>)}</div></div>
 }
 function art(id:string,label:string){
 return <label key={id} className="block my-3">{label}<select className={field} value={cfg.art[id]||''} onChange={e=>set({...cfg,art:{...cfg.art,[id]:e.target.value}})}><option value="">Default image</option>{photos.map((p,i)=><option key={p.id} value={p.id}>{i+1} · {p.name}</option>)}</select></label>
 }
 function select(label:string,options:Choice[],ids:string[],change:(v:string[])=>void){
 return <div className="my-3" key={label}><b>{label}</b>{ids.map((id,i)=><div className="flex items-center justify-between border-b py-2" key={id}>{i+1}. {options.find(d=>d.id===id)?.name||'Unavailable'}<button onClick={()=>change(ids.filter(x=>x!==id))}>Remove</button></div>)}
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
 return <main className="max-w-4xl mx-auto p-5 text-stone-900 bg-white rounded-2xl [&_summary]:cursor-pointer [&_summary]:font-bold [&_details]:py-5 [&_details]:border-b [&_button]:rounded-lg [&_button]:px-3 [&_button]:py-2 [&_button]:bg-orange-50">
 <h1 className="text-3xl font-semibold">Homepage manager</h1>
 <p className="my-3">Blank fields use the original copy. Upload photos in Settings → Gallery. Use approved images with permission.</p>
 <fieldset disabled={busy}>
 <details open><summary>Sections · visibility and order</summary>
 {cfg.order.map((s,i)=><div key={s} className="flex items-center gap-2 my-2 capitalize"><label className="flex-1"><input type="checkbox" checked={!cfg.hidden.includes(s)} onChange={()=>set({...cfg,hidden:cfg.hidden.includes(s)?cfg.hidden.filter(v=>v!==s):[...cfg.hidden,s]})}/> {s}</label>
 {[-1,1].map(n=><button key={n} aria-label={s+(n<0?' up':' down')} disabled={!cfg.order[i+n]} onClick={()=>{const order=cfg.order.slice();order.splice(i,1);order.splice(i+n,0,s);set({...cfg,order})}}>{n<0?'↑':'↓'}</button>)}</div>)}</details>
 <details><summary>Opening film</summary><label><input type="checkbox" checked={cfg.motion} onChange={()=>set({...cfg,motion:!cfg.motion})}/> Scroll animation</label>
 {scenes.map((s,i)=><div key={i}>{art('scene'+i,(i+1)+' · '+s[1])}{copy('title'+i,'Headline')}{copy('caption'+i,'Caption')}</div>)}</details>
 <details><summary>Signature dishes and menu photography</summary>{select('Featured dishes',dishes,cfg.dishes,v=>set({...cfg,dishes:v}))}{dishes.filter(d=>cfg.dishes.includes(d.id)).concat(categories).map(c=>art(c.id,c.name))}</details>
 <details><summary>Regional pairings</summary>{regions.map(r=>select(r.name,dishes,cfg.regions[r.name]||[],v=>set({...cfg,regions:{...cfg.regions,[r.name]:v}})))}</details>
 <details><summary>Chef profile</summary>{art('chef','Portrait')}{['bio','philosophy','favourite','speciality','message'].map(k=>copy(k,k))}{art('signature','Signature')}<label>Kitchen video · /videos/name.mp4 or .webm<input className={field} value={cfg.film} onChange={e=>set({...cfg,film:e.target.value})}/></label></details>
 <details><summary>Gallery, events and location</summary>{select('Gallery photos',photos,cfg.gallery,v=>set({...cfg,gallery:v}))}{copy('events','Event services')}{art('exterior','Exterior photo')}{copy('parking','Parking')}</details>
 <details><summary>FAQ answers</summary>{['Dietary options','Spice','Delivery area','Fees','Bookings','Catering','Allergens','Payment methods'].map((l,i)=>copy('faq'+i,l))}</details>
 <div className="flex flex-wrap gap-2 py-4"><button onClick={()=>{localStorage.setItem(key+'draft',JSON.stringify(cfg));say('Draft saved on this browser.')}}>Save local draft</button><button onClick={()=>restore('draft')}>Load draft</button><button onClick={()=>restore('previous')}>Previous local version</button>
 <button onClick={()=>preview('pl')}>Preview PL</button><button onClick={()=>preview('en')}>Preview EN</button>
 <button style={{background:'#903b12',color:'white'}} onClick={publish}>Publish homepage</button></div></fieldset><p role="status">{message}</p></main>
}
