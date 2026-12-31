'use client'
import {useEffect,useRef,useState} from 'react'
import Image from 'next/image'
import {Link} from '@/i18n/routing'
import {scenes,type Edition} from '@/lib/home-edition'
import {drawSpices} from './spice-stage'
export default function FoodFilm({pl,city,edition,art}:{pl:boolean;city:string;edition:Edition;art:Record<string,string>}){
 const [step,select]=useState(0),manual=!edition.motion
 const root=useRef<HTMLElement>(null)
 const stage=useRef<HTMLCanvasElement>(null)
 useEffect(()=>{
   const el=root.current!,pref=matchMedia('(prefers-reduced-motion: reduce)')
   if(manual)return
   let frame=0
   function paint(){
     frame=0
     const {top,height}=el.getBoundingClientRect(),distance=height-el.firstElementChild!.clientHeight
     if(distance<10){el.style.removeProperty('--progress');el.style.removeProperty('--travel');return}
     const progress=Math.max(0,Math.min(1,-top/distance))
     const index=Math.round(progress*4)
     el.style.setProperty('--progress',String(pref.matches?index:progress*4))
     select(index)
     el.style.setProperty('--travel',String(pref.matches?0:progress))
     if(!pref.matches&&stage.current&&top<=window.innerHeight&&top+height>=0)drawSpices(stage.current,progress*4)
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
 <div className="fe-photo">{scenes.map((s,i)=><div key={s[4]} aria-hidden style={{opacity:manual?Number(i===step):i===0?1:'clamp(0, (var(--progress,'+step+') - '+(i-.84)+') * 1.47, 1)'}}>
 {(i===0||Math.abs(i-step)<=1||i<step)&&<Image fill priority={i===0} loading={i===0?undefined:'eager'} unoptimized={!!art['scene'+i]} sizes="(max-width:760px) 100vw, 58vw" src={art['scene'+i]||'/images/'+s[4]+'.webp'} alt="" style={{objectFit:'cover',objectPosition:i===2?'50% 28%':'center'}}/>}</div>)}
 {!manual&&<canvas ref={stage} className="fe-spices" aria-hidden="true"/>}
 </div>
 <div className="fe-copy"><small><span translate="no">{city}</span>　 /　 {pl?'Kuchnia indyjska':'Indian kitchen'}</small>
 <h1 key={title} translate="no">{title}</h1><p>{edition.text['caption'+step]?.[pl?'pl':'en']||scene[pl?2:3]}</p>
 <div className="fe-links"><Link className="fe-btn" href="/order">{pl?'Zamów online':'Order online'} ↗</Link><Link href="/reservations">{pl?'Zarezerwuj stolik':'Book a table'} →</Link></div>
 </div>
 <div className="fe-controls">{scenes.map((s,i)=><button key={i} aria-pressed={i===step} aria-label={s[pl?0:1]} onClick={()=>jump(i)}><span aria-hidden="true"/></button>)}
 {!manual&&<span className="fe-scroll">{pl?'Przewiń':'Scroll'} ↓</span>}
 <a href="#discover">{pl?'Pomiń':'Skip'} ↓</a></div>
 </div></section>
}
