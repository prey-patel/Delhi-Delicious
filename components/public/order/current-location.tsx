'use client'
import {useEffect,useRef,useState} from 'react'
import {LoaderCircle,LocateFixed,MapPin} from 'lucide-react'

import {LocationMap} from './location-map'
export type Point={latitude:number;longitude:number;accuracy:number}
export type Address={street:string;city:string;postal:string;number:boolean;metres:number}
type Failure='denied'|'imprecise'|'failed'

export async function locateAddress(pl:boolean,signal:AbortSignal,onPoint?:(point:Point)=>void):Promise<Address|Failure>{
  try{
    const position=await new Promise<GeolocationPosition>((resolve,reject)=>{
      navigator.geolocation.getCurrentPosition(resolve,reject,{
        enableHighAccuracy:true,maximumAge:0,timeout:12000
      })
    })
    const {latitude,longitude,accuracy}=position.coords
    if(signal.aborted||!Number.isFinite(accuracy)||accuracy>1000)return 'imprecise'
    onPoint?.({latitude,longitude,accuracy})
    const response=await fetch('/api/address',{
      method:'POST',headers:{'Content-Type':'application/json'},signal,
      body:JSON.stringify({latitude,longitude,locale:pl?'pl':'en'})
    })
    if(!response.ok)return response.status===422?'imprecise':'failed'
    return await response.json()
  }catch(error){
    return (error as {code?:number})?.code===1?'denied':'failed'
  }
}

export function useCurrentLocation(pl:boolean,context:string,choose:(address:Address,source:'google'|'osm')=>void){
  const [mapOpen,setMapOpen]=useState(false)
  const [point,setPoint]=useState<Point|null>(null)
  const [suggestion,setSuggestion]=useState<Address|null>(null)
  const [status,setStatus]=useState<Failure|'busy'|'idle'>('idle')
  const active=useRef<AbortController|null>(null)
  // Manual changes, switching screens or choosing a saved address supersede GPS.
  useEffect(()=>{
    setSuggestion(null);setMapOpen(false);setStatus('idle')
    return ()=>{active.current?.abort();active.current=null}
  },[context,pl])
  async function locate(){
    if(active.current)return
    const controller=new AbortController()
    active.current=controller
    setSuggestion(null);setPoint(null);setStatus('busy')
    const result=await locateAddress(pl,controller.signal,setPoint)
    if(controller.signal.aborted)return
    active.current=null
    if(typeof result==='string')return setStatus(result)
    setStatus('idle')
    setSuggestion(result)
  }
  const busy=status==='busy'
  const copy={
    idle:pl?'Po wyrażeniu zgody udostępnisz lokalizację Google Maps w celu ustalenia adresu.':'With your permission, we share your location with Google Maps to find your address.',
    busy:pl?'Ustalanie adresu…':'Finding your address…',
    denied:pl?'Brak zgody na lokalizację. Wpisz adres ręcznie.':'Location access denied. Enter your address manually.',
    imprecise:pl?'Brak dokładnego adresu. Wskaż budynek na mapie lub wpisz adres.':'No reliable address found. Pick a building on the map or enter it manually.',
    failed:pl?'Lokalizacja niedostępna. Spróbuj ponownie lub wpisz adres.':'Location unavailable. Try again or enter your address manually.'
  }
  return {busy:busy||!!suggestion||mapOpen,button:<section className="current-location">
    <button type="button" disabled={busy} onClick={locate}>
      {busy?<LoaderCircle size={18} className="animate-spin"/>:<LocateFixed size={18}/>}
      {pl?'Użyj mojej lokalizacji':'Use my current location'}
    </button>
    <button type="button" disabled={busy} onClick={()=>setMapOpen(true)}>
      <MapPin size={18}/>{pl?'Wskaż na mapie':'Choose on map'}
    </button>
    {busy&&<button type="button" onClick={()=>{active.current?.abort();active.current=null;setStatus('idle')}}>{pl?'Anuluj':'Cancel'}</button>}
    {suggestion?<section role="status" className="dd-suggestion">
      <small>Google Maps · {pl?'Dokładność urządzenia':'Device accuracy'} ±{Math.ceil(point?.accuracy||0)} m · {pl?'Odległość od punktu':'Distance from point'} {suggestion.metres} m</small>
      <strong>{[suggestion.street,suggestion.postal,suggestion.city].filter(Boolean).join(', ')}</strong>
      <small>{pl?'Sprawdź numer budynku lub wybierz go na mapie.':'Check the building number or choose it on the map.'}</small>
      <button type="button" onClick={()=>{choose(suggestion,'google');setSuggestion(null)}}>{pl?'Użyj adresu':'Use this address'}</button>
      <button type="button" onClick={()=>setSuggestion(null)}>{pl?'Anuluj':'Cancel'}</button>
    </section>:<small role="status">{copy[status]}</small>}
    <small>{pl?'Mapa korzysta z OpenStreetMap.':'Map provided by OpenStreetMap.'}</small>
    {mapOpen&&<LocationMap start={point} pl={pl} close={()=>setMapOpen(false)}
      select={a=>{setMapOpen(false);setSuggestion(null);setStatus('idle');choose(a,'osm')}}/>}
  </section>}
}
