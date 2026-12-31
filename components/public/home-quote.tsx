'use client'
import {useState,useRef,useEffect} from 'react'
import {StreetInput} from './order/street-input'
import {Link} from '@/i18n/routing'
export default function HomeQuote({pl,minimum,phone,city}:{pl:boolean;minimum:number;phone:string;city:string}){
 const [a,set]=useState({street:'',postal:'',city}),[state,status]=useState(''),[quote,show]=useState<{fee:number;distanceKm:number;durationMinutes:number;action:string;geocodedAddress:string}>()
 const request=useRef<AbortController|null>(null)
 useEffect(()=>()=>request.current?.abort(),[])
 function update(next:typeof a){request.current?.abort();set(next);status('');show(undefined)}
 return <><form onSubmit={async e=>{
 e.preventDefault();request.current?.abort();const controller=new AbortController();request.current=controller;status('busy');show(undefined)
 try{const response=await fetch('/api/delivery-fee',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({street:a.street,postalCode:a.postal,city:a.city,includeWalking:false}),signal:controller.signal})
 const q=await response.json();if(controller.signal.aborted)return
 if(q.code==='NO_ZONE'){status('outside');return}
 if(!response.ok||!q.success)throw Error()
 show(q);status('')
 }catch{if(!controller.signal.aborted)status('error')}
 }}>
 <label>{pl?'Ulica i numer':'Street and building number'}<StreetInput value={a.street} enabled pl={pl} choose={update} required minLength={3} onChange={e=>update({...a,street:e.target.value})}/></label>
 <label>{pl?'Miasto':'City'}<input value={a.city} required minLength={2} onChange={e=>update({...a,city:e.target.value})}/></label>
 <label>{pl?'Kod pocztowy':'Postcode'}<input value={a.postal} placeholder="05-091" pattern="[0-9]{2}-?[0-9]{3}" onChange={e=>update({...a,postal:e.target.value})}/></label>
 <button className="fe-btn" disabled={state==='busy'}>{state==='busy'?'…':pl?'Sprawdź dostawę':'Check delivery'}</button></form>
 <div role="status">{state==='outside'&&<p>{pl?'Adres poza strefą dostawy.':'This address is outside the delivery area.'}</p>}{state==='error'&&<p>{pl?'Sprawdź adres lub zadzwoń.':'Check your address or call us.'}</p>}
 {quote&&<p>{quote.geocodedAddress} · {quote.distanceKm} km · {quote.action==='allow'?
 <>{pl?'Dostawa':'Delivery'} {Number(quote.fee).toFixed(2)} zł · {pl?'Minimum':'Minimum'} {minimum} zł {quote.durationMinutes>0&&<>· {pl?'Przejazd bez przygotowania':'Drive time excluding preparation'} {quote.durationMinutes} min</>}</>:quote.action==='block'?(pl?'Poza strefą':'Outside delivery area'):(pl?'Potwierdź telefonicznie':'Call to confirm')}</p>}</div>
 {quote?.action==='allow'?<Link className="fe-btn" href="/order?mode=delivery&quote=home" onClick={()=>{try{sessionStorage.setItem('home-delivery',JSON.stringify({street:a.street,city:a.city,postal:a.postal,at:Date.now()}))}catch{}}}>{pl?'Zamów online':'Start ordering'} →</Link>:<a href={'tel:'+phone.replace(/\s/g,'')}>{phone}</a>} · <Link href="/delivery">{pl?'Strefy i ceny':'Areas and fees'}</Link></>
}
