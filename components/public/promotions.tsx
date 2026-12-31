'use client'
import {useEffect,useRef,useState} from 'react'
import {Link} from '@/i18n/routing'
import type {Promo} from '@/lib/promotions'
import type {OfferQuote} from '@/lib/orders/promotions'
import './promotions.css'
type Card=Pick<Promo,'en'|'pl'|'descEn'|'descPl'|'badge'|'channels'|'until'|'minimum'|'kind'|'value'|'first'|'cap'>&{id:string;photo?:string;dish?:string;codeRequired:boolean}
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
 return <article ref={ref} className="offer-panel" style={{backgroundImage:'linear-gradient(90deg,rgba(26,12,5,.95),rgba(26,12,5,.68) 52%,rgba(26,12,5,.2)),url("'+(c.photo||'/images/chicken_biryani.webp')+'")'}}>
 <div><small>{c.badge||(pl?'Oferta dnia':'Today’s special')}</small>
 <h2>{pl?c.pl:c.en}</h2><p>{pl?c.descPl:c.descEn}</p>
 <strong>{conditions.join(' · ')}</strong>
 {!channel&&<><p>{c.channels.filter(k=>!k.startsWith('pos')).map(k=>k==='qr'?'QR':k==='delivery'?(pl?'Dostawa':'Delivery'):(pl?'Odbiór':'Pickup')).join(' · ')}</p>
 <Link href={{pathname:'/order',query:c.dish?{dish:c.dish}:{}}}>{pl?'Zobacz ofertę':'Explore offer'} ↗</Link></>}</div></article>
}
export function Promotions({pl,channel}:{pl:boolean;channel?:string}){
 const [cards,set]=useState<Card[]>([])
 useEffect(()=>{
  let alive=true
  async function refresh(){
   try{
    const r=await fetch('/api/promotions',{cache:'no-store'})
    const rows=r.ok?await r.json():[]
    if(alive)set(rows)
   }catch{if(alive)set([])}
  }
  void refresh()
  const timer=setInterval(refresh,30000)
  window.addEventListener('focus',refresh)
  return ()=>{alive=false;clearInterval(timer);window.removeEventListener('focus',refresh)}
 },[])
 const visible=cards.filter(c=>channel?c.channels.some(k=>k===channel):c.channels.some(k=>k==='delivery'||k==='takeaway'))
 if(!visible.length)return null
 return <section aria-label={pl?'Oferty specjalne':'Specials and offers'} className={'offer-strip'+(channel?' compact':'')}>{visible.map(c=><Offer key={c.id} card={c} pl={pl} channel={channel}/>)}</section>
}
export function usePromotion(basket:{menuItem:{id:string};quantity:number}[],channel:string,phone:string,fee:number,pl:boolean){
 const [code,type]=useState(''),[quote,set]=useState<{key:string;result:OfferQuote|null}>()
 const key=basket.length?JSON.stringify({channel,phone,code:code.trim(),fee,lines:basket.map(i=>({menu_item_id:i.menuItem.id,quantity:i.quantity}))}):''
 useEffect(()=>{
  if(!key)return
  const ctrl=new AbortController()
  async function refresh(){
   try{
    const r=await post(key,ctrl.signal)
    const result=r.ok?await r.json():null
    if(!ctrl.signal.aborted)set({key,result})
   }catch{if(!ctrl.signal.aborted)set({key,result:null})}
  }
  const timer=setTimeout(refresh,320),retry=setInterval(refresh,30000)
  return ()=>{clearTimeout(timer);clearInterval(retry);ctrl.abort()}
 },[key])
 const current=quote?.key===key?quote?.result:undefined
 const discount=current?.discount||0
 const pending=!!key&&current===undefined
 const invalid=!!code.trim()&&!discount
 const message=pending?(pl?'Sprawdzamy oferty…':'Checking offers…'):current===null?(pl?'Nie można sprawdzić ofert.':'Offer check unavailable.'):discount?(pl?current?.pl:current?.en)+' · −'+cash(discount):invalid?(pl?'Kod nie pasuje do koszyka. Zmień lub usuń kod.':'Code not eligible. Change or remove the code.'):''
 return {discount,code,pending,invalid,message,field:<div className="offer-code"><label>{pl?'Kod promocyjny':'Promo code'}<input value={code} autoComplete="off" maxLength={30} onChange={e=>type(e.target.value.toUpperCase())} placeholder={pl?'Opcjonalnie':'Optional'}/></label><div role="status">{message}</div></div>}
}