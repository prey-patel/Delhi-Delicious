'use client'
import {useEffect,useRef,useState} from 'react'
import {LoaderCircle,LocateFixed} from 'lucide-react'

type Address={street:string;city:string;postal:string;number:boolean}
type Failure='denied'|'imprecise'|'failed'

export async function locateAddress(pl:boolean,signal:AbortSignal):Promise<Address|Failure>{
  try{
    const position=await new Promise<GeolocationPosition>((resolve,reject)=>{
      navigator.geolocation.getCurrentPosition(resolve,reject,{
        enableHighAccuracy:true,maximumAge:0,timeout:12000
      })
    })
    const {latitude,longitude,accuracy}=position.coords
    if(signal.aborted||accuracy>100)return 'imprecise'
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

export function useCurrentLocation(pl:boolean,context:string,choose:(address:Address)=>void){
  const [status,setStatus]=useState<Failure|'busy'|'idle'>('idle')
  const active=useRef<AbortController|null>(null)
  // Manual changes, switching screens or choosing a saved address supersede GPS.
  useEffect(()=>{
    setStatus('idle')
    return ()=>{active.current?.abort();active.current=null}
  },[context,pl])
  async function locate(){
    if(active.current)return
    const controller=new AbortController()
    active.current=controller
    setStatus('busy')
    const result=await locateAddress(pl,controller.signal)
    if(controller.signal.aborted)return
    active.current=null
    if(typeof result==='string')return setStatus(result)
    setStatus('idle')
    choose(result)
  }
  const busy=status==='busy'
  const copy={
    idle:pl?'Po wyrażeniu zgody udostępnisz lokalizację Google Maps w celu ustalenia adresu.':'With your permission, we share your location with Google Maps to find your address.',
    busy:pl?'Ustalanie adresu…':'Finding your address…',
    denied:pl?'Brak zgody na lokalizację. Wpisz adres ręcznie.':'Location access denied. Enter your address manually.',
    imprecise:pl?'Nie udało się dokładnie ustalić adresu. Wpisz go ręcznie.':'We couldn’t pinpoint your address. Enter it manually.',
    failed:pl?'Lokalizacja niedostępna. Spróbuj ponownie lub wpisz adres.':'Location unavailable. Try again or enter your address manually.'
  }
  return {busy,button:<section className="current-location">
    <button type="button" disabled={busy} onClick={locate}>
      {busy?<LoaderCircle size={18} className="animate-spin"/>:<LocateFixed size={18}/>}
      {pl?'Użyj mojej lokalizacji':'Use my current location'}
    </button>
    <small role="status">{copy[status]}</small>
  </section>}
}
