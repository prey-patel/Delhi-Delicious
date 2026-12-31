'use client'
import {useEffect,useRef,useState} from 'react'
import Image from 'next/image'
import {Link} from '@/i18n/routing'
import {scenes,type Edition} from '@/lib/home-edition'
import {drawSpices} from './spice-stage'
export default function FoodFilm({pl,city,edition,art}:{pl:boolean;city:string;edition:Edition;art:Record<string,string>}){
 const [step,select]=useState(0),[manual,pause]=useState(!edition.motion)
 const root=useRef<HTMLElement>(null)
 const stage=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
   const el=root.current!,pref=matchMedia('(prefers-reduced-motion: reduce)')
   if(manual)return
   let frame=0
   function paint(){
     frame=0
     const {top,height}=el.getBoundingClientRect(),distance=height-el.firstElementChild!.clientHeight
     if(pref.matches||distance<10){el.style.removeProperty('--progress');el.style.removeProperty('--travel');return}
     const progress=Math.max(0,Math.min(1,-top/distance))
     const index=Math.round(progress*4)
     el.style.setProperty('--progress',String(progress*4))
     select(index)
     el.style.setProperty('--travel',String(progress))
     if(stage.current&&top<=window.innerHeight&&top+height>=0)drawSpices(stage.current,progress*4)
   }
   function schedule(){if(!frame)frame=requestAnimationFrame(paint)}
   paint();window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);pref.addEventListener('change',schedule)
   return ()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);pref.removeEventListener('change',schedule)}
 },[manual])
 function jump(i:number){
   const el=root.current!,distance=el.offsetHeight-el.firstElementChild!.clientHeight
   select(i)
   if(!manual&&distance>10)window.scrollBy({top:el.getBoundingClientRect().top+distance*i/4,behavior:'instant'})
 }
 const scene=scenes[step]
 const title=edition.text['title'+step]?.[pl?'pl':'en']||scene[pl?0:1]
 return <section ref={root} className={'fe-film'+(manual?' manual':'')} aria-label={pl?'Z kuchni na stół':'From kitchen to table'}>
 <div className="fe-frame">
 <div className="fe-photo">{scenes.map((s,i)=><div key={s[4]} aria-hidden style={{opacity:manual?Number(i===step):'clamp(0, 1.6 - max(var(--progress,'+step+') - '+i+', '+i+' - var(--progress,'+step+')) * 2, 1)',transform:'scale('+(i===step?1:1.08)+')'}}>
 {(i===0||Math.abs(i-step)<=1)&&<Image fill priority={i===0} loading={i===0?undefined:'eager'} unoptimized={!!art['scene'+i]} sizes="(max-width:760px) 100vw, 58vw" src={art['scene'+i]||'/images/'+s[4]+'.webp'} alt="" style={{objectFit:'cover',filter:i===3&&!manual&&!art.scene3?'brightness(.55) blur(6px)':undefined,objectPosition:i===2?'50% 28%':'center'}}/>}</div>)}
 {!manual&&<canvas ref={stage} className="fe-spices" aria-hidden="true"/>}
 </div>
 <div className="fe-copy"><small>{city}　 /　 {pl?'Kuchnia indyjska':'Indian kitchen'}</small>
 <h1 key={title}>{title}</h1><p>{edition.text['caption'+step]?.[pl?'pl':'en']||scene[pl?2:3]}</p>
 <div className="fe-links"><Link className="fe-btn" href="/order">{pl?'Zamów online':'Order online'} ↗</Link><Link href="/reservations">{pl?'Zarezerwuj stolik':'Book a table'} →</Link></div>
 </div>
 <div className="fe-controls">{scenes.map((s,i)=><button key={i} aria-pressed={i===step} aria-label={s[pl?0:1]} onClick={()=>jump(i)}>0{i+1}</button>)}
 {edition.motion&&<button className="fe-pause" onClick={()=>{pause(!manual);root.current?.scrollIntoView({behavior:'instant'})}}>{manual?(pl?'Wznów':'Resume'):(pl?'Pauza':'Pause')}</button>}
 <a href="#discover">{pl?'Pomiń':'Skip'} ↓</a></div>
 </div></section>
}
