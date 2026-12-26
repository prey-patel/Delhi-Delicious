'use client';
import Image from 'next/image';
import {Link} from '@/i18n/routing';
import {useLocale} from 'next-intl';
import {ArrowRight,ShoppingBag,MapPin,Play,Pause} from 'lucide-react';
import {useState,useRef,useEffect} from 'react';


const scenes=[
 ['butter_chicken.webp','Chicken Makhani'],
 ['chicken_biryani.webp','Chicken Biryani'],
 ['dal_makhani.webp','Dal Makhani']
];
export default function Cinema({city,title,accent,sub}:{city:string;title?:string;accent?:string;sub?:string}){
 const pl=useLocale()==='pl', [index,show]=useState(0),start=useRef(0);
 const [paused,pause]=useState(false),[reduce,setReduce]=useState(false);
 useEffect(()=>{
   const media=window.matchMedia('(prefers-reduced-motion: reduce)');
   function update(){setReduce(media.matches)}
   update();media.addEventListener('change',update);
   return ()=>media.removeEventListener('change',update)
 },[]);
 const [hidden,setHidden]=useState(false);
 const playing=!paused&&!hidden&&!reduce;
 useEffect(()=>{const update=()=>setHidden(document.hidden);document.addEventListener('visibilitychange',update);return()=>document.removeEventListener('visibilitychange',update)},[]);
 useEffect(()=>{if(!playing)return;const id=setTimeout(()=>show(i=>(i+1)%scenes.length),8500);return()=>clearTimeout(id)},[index,playing]);
 const [firstReady,setFirstReady]=useState(false);
 const [warm,setWarm]=useState(false);
 useEffect(()=>{
   if(!playing||!firstReady||warm)return;
   const conn = (navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection;
   if(conn?.saveData || conn?.effectiveType==='2g' || conn?.effectiveType==='slow-2g') return;
   const timer=setTimeout(()=>setWarm(true),1800);
   return ()=>clearTimeout(timer);
 },[firstReady,playing,warm]);
 const scene=scenes[index];
 return <section className="film" aria-label="Delhi Delicious" onTouchStart={e=>start.current=e.touches[0].clientX} onTouchEnd={e=>{const d=start.current-e.changedTouches[0].clientX;if(Math.abs(d)>70)show(i=>(i+Math.sign(d)+scenes.length)%scenes.length)}}>
 {scenes.map(([file,name],i)=><div key={file} className="still" data-show={index===i} aria-hidden={i!==index}>{(i===0||index===i||warm)&&<Image onLoad={i===0?()=>setFirstReady(true):undefined} fetchPriority={i===index?'high':'low'} src={'/images/'+file} alt={name} fill sizes="100vw" priority={i===0} unoptimized={file.endsWith('avif')}/>}</div>)}
 <div className="dd-wrap">
 <div className="film-text">
 <div className="label"><MapPin size={16}/> {city} &nbsp; / &nbsp; {pl?'Kuchnia indyjska':'Indian kitchen'}</div>
 <h1>{title||(pl?'Z Delhi':'From Delhi')}<em>{accent||(pl?'do Ząbek.':'to Ząbki.')}</em></h1>
 <p>{sub||(pl?'Chlebki z pieca tandoor, długo duszone curry i biryani. Przy naszym stole albo z dostawą do Twoich drzwi.':'Tandoor breads, slow-cooked curries and biryani. At our table or delivered to your door.')}</p>
 <div className="dd-actions"><Link href="/order" className="dd-btn"><ShoppingBag size={19}/>{pl?'Zamów online':'Order online'}</Link><Link href="/reservations">{pl?'Zarezerwuj stolik':'Book a table'} <ArrowRight size={17}/></Link></div>
 </div>
 <div className="reel">
 {!reduce && <button className="play-film" aria-label={paused?(pl?'Odtwórz':'Play'):(pl?'Pauza':'Pause')} onClick={()=>pause(!paused)}>{paused?<Play size={16}/>:<Pause size={16}/>}</button>}
 {scenes.map(([file,name],i)=><button key={file} className="thumb" aria-label={name} aria-pressed={i===index} onClick={()=>show(i)}><Image src={'/images/'+file} alt="" fill sizes="80px" unoptimized={file.endsWith('avif')}/>{index===i&&<i style={{animationPlayState:playing?'running':'paused'}}/>}</button>)}
 <Link className="current-dish" key={index} href={{pathname:'/order',query:{q:scene[1]}}}><span>0{index+1} / 03</span> {scene[1]} <ArrowRight size={16}/></Link>
 </div>
 </div></section>
}