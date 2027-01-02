'use client'
import {useEffect,useRef,useState} from 'react'
import Image from 'next/image'
import {Link} from '@/i18n/routing'
import type {OfferQuote} from '@/lib/orders/promotions'
import type {PublicOfferCard} from '@/lib/public/promotions'
import './promotions.css'
export type Card=PublicOfferCard
const post=(body:string,signal?:AbortSignal)=>fetch('/api/promotions',{method:'POST',headers:{'Content-Type':'application/json'},body,signal,cache:'no-store'})
const cash=(amount:number)=>(amount/100).toFixed(2)+' zł'
function Offer({card:c,pl,channel}:{card:Card;pl:boolean;channel?:string}){
 const ref=useRef<HTMLElement>(null)
 useEffect(()=>{
  if(!ref.current||typeof IntersectionObserver==='undefined')return
  const observer=new IntersectionObserver(entries=>{
   if(entries.some(v=>v.isIntersecting)){
    observer.disconnect()
    void post(JSON.stringify({view:c.id})).catch(()=>{})
   }
  },{threshold:.5})
  observer.observe(ref.current)
  return ()=>observer.disconnect()
 },[c.id])
 const label=c.kind==='percent'?'−'+c.value+'%':c.kind==='fixed'?'−'+cash(c.value):['combo','price'].includes(c.kind)?cash(c.value):c.kind==='delivery'?(pl?'Darmowa dostawa':'Free delivery'):c.kind==='gift'?(pl?'Gratis':'Free item'):''
 const conditions=[label,c.minimum?(pl?'Od ':'From ')+cash(c.minimum):'',c.cap?(pl?'Maks. ':'Up to ')+cash(c.cap):'',c.first?(pl?'Pierwsze zamówienie':'First order'):'',c.codeRequired?(pl?'Wymagany kod':'Code required'):'',(pl?'Do ':'Until ')+c.until].filter(Boolean)
 const photoSrc=c.photo||'/images/chicken_biryani.webp'
 return <article ref={ref} className="offer-panel">
 <Image src={photoSrc} alt="" fill sizes={channel?'(max-width:760px) 100vw, 480px':'(max-width:760px) 100vw, 88vw'} className="offer-media" unoptimized={photoSrc.endsWith('.avif')}/>
 <div className="offer-scrim" aria-hidden="true"/>
 <div className="offer-inner"><small className="offer-badge">{c.badge||(pl?'Oferta specjalna':'Special offer')}</small>
 <h2>{pl?c.pl:c.en}</h2><p>{pl?c.descPl:c.descEn}</p>
 <div className="offer-tags">{conditions.map(tag=><span key={tag}>{tag}</span>)}</div>
 {!channel&&<div className="offer-foot"><span className="offer-channels">{c.channels.filter(k=>!k.startsWith('pos')).map(k=>k==='qr'?'QR':k==='delivery'?(pl?'Dostawa':'Delivery'):(pl?'Odbiór':'Pickup')).join(' · ')}</span>
 <Link href={{pathname:'/order',query:c.dish?{dish:c.dish}:{}}}>{pl?'Zobacz ofertę':'Explore offer'} ↗</Link></div>}</div></article>
}
export function Promotions({pl,channel,initialOffers}:{pl:boolean;channel?:string;initialOffers?:Card[]}){
 const [cards,set]=useState<Card[]>(initialOffers??[])
 useEffect(()=>{
  let alive=true, loading=false
  const ctrl=new AbortController()
  async function refresh(){
   if(loading||document.hidden)return
   loading=true
   try{
    const r=await fetch('/api/promotions',{cache:'no-store',signal:ctrl.signal})
    const rows=r.ok?await r.json():[]
    if(alive)set(rows)
   }catch{if(alive)set([])}finally{loading=false}
  }
  if(initialOffers===undefined)void refresh()
  window.addEventListener('focus',refresh)
  const timer=setInterval(refresh,60000)
  document.addEventListener('visibilitychange',refresh)
  return ()=>{alive=false;ctrl.abort();clearInterval(timer);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('focus',refresh)}
 },[initialOffers])
 const visible=cards.filter(c=>channel?c.channels.some(k=>k===channel):c.channels.some(k=>k==='delivery'||k==='takeaway'))
 if(!visible.length)return null
 return <section aria-label={pl?'Oferty specjalne':'Specials and offers'} className={'offer-strip'+(channel?' compact':'')}>{visible.map(c=><Offer key={c.id} card={c} pl={pl} channel={channel}/>)}</section>
}
export function usePromotion(basket:{menuItem:{id:string};quantity:number}[],channel:string,phone:string,fee:number,pl:boolean){
 const [code,type]=useState(''),[quote,set]=useState<{key:string;result:OfferQuote|null;stale?:boolean}>()
 const key=basket.length?JSON.stringify({channel,phone,code:code.trim(),fee,lines:basket.map(i=>({menu_item_id:i.menuItem.id,quantity:i.quantity}))}):''
 useEffect(()=>{
  if(!key)return
  const ctrl=new AbortController()
  let busy=false
  async function refresh(){
   if(busy||document.hidden)return
   busy=true
   try{
    const r=await post(key,ctrl.signal)
    if(!r.ok)throw Error('Offer check unavailable')
    const result=await r.json()
    if(!ctrl.signal.aborted)set({key,result})
   }catch{if(!ctrl.signal.aborted)set(prev=>({key,result:prev?.key===key?prev.result:null,stale:true}))}finally{busy=false}
  }
  const timer=setTimeout(refresh,320),retry=setInterval(refresh,30000)
  document.addEventListener('visibilitychange',refresh)
  return ()=>{document.removeEventListener('visibilitychange',refresh);clearTimeout(timer);clearInterval(retry);ctrl.abort()}
 },[key])
 const current=quote?.key===key?quote?.result:undefined
 const discount=current?.discount||0
 const pending=!!key&&current===undefined
 const stale=!!key&&quote?.key===key&&quote.stale===true
 const invalid=(!!code.trim()&&!discount)||(stale&&discount>0)
 const message=stale&&discount>0?(pl?'Ostatni rabat wymaga potwierdzenia. Spróbujemy ponownie.':'Waiting to reconfirm the last discount. Retrying automatically.'):pending?(pl?'Sprawdzamy oferty…':'Checking offers…'):current===null?(pl?'Nie można sprawdzić ofert.':'Offer check unavailable.'):discount?(pl?current?.pl:current?.en)+' · −'+cash(discount):invalid?(pl?'Kod nie pasuje do koszyka. Zmień lub usuń kod.':'Code not eligible. Change or remove the code.'):''
 return {discount,code,pending,invalid,message,field:<div className="offer-code"><label>{pl?'Kod promocyjny':'Promo code'}<input value={code} autoComplete="off" maxLength={30} onChange={e=>type(e.target.value.toUpperCase())} placeholder={pl?'Opcjonalnie':'Optional'}/></label><div role="status">{message}</div></div>}
}
