'use client'
import {useEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import type {Address,Point} from './current-location'

function loadAsset(css:boolean){
  const id=css?'leaflet-css-cdn':'leaflet-js-cdn'
  const existing=document.getElementById(id)
  if(css?(existing as HTMLLinkElement)?.sheet:('L' in window))return Promise.resolve()
  return new Promise<void>((resolve,reject)=>{
    const asset=existing||document.createElement(css?'link':'script')
    asset.id=id
    asset.addEventListener('load',()=>resolve(),{once:true})
    asset.addEventListener('error',()=>{asset.remove();reject()},{once:true})
    if(existing)return
    if(asset instanceof HTMLLinkElement){
      asset.rel='stylesheet'
      asset.href='https://unpkg.com/leaflet@1.9.4/dist/leaflet.css'
    }else if(asset instanceof HTMLScriptElement){
      asset.src='https://unpkg.com/leaflet@1.9.4/dist/leaflet.js'
      asset.integrity='sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo='
      asset.crossOrigin='anonymous'
    }
    document.head.appendChild(asset)
  })
}

type Coords={lat:number;lng:number}
export function LocationMap({pl,start,close,select}:{
  pl:boolean;start:Point|null;close:()=>void;select:(a:Address)=>void
}){
  const dialog=useRef<HTMLDialogElement>(null)
  const canvas=useRef<HTMLDivElement>(null)
  const [point,setPoint]=useState<Coords|null>(null)
  const [address,setAddress]=useState<Address|null>(null)
  const [error,setError]=useState('')
  const [mapError,setMapError]=useState(false)
  const [loading,setLoading]=useState(false)
  const request=useRef<AbortController|null>(null)
  useEffect(()=>{
    const modal=dialog.current!
    modal.showModal()
    let disposed=false
    let cleanup=()=>{}
    const timeout=setTimeout(()=>{if(!disposed)setMapError(true)},12000)
    Promise.all([loadAsset(true),loadAsset(false)]).then(()=>{
      if(disposed||!canvas.current)return
      const L=(window as any).L
      const origin=start?[start.latitude,start.longitude]:[52.29,21.11]
      const map=L.map(canvas.current,{scrollWheelZoom:false}).setView(origin,start?16:13)
      const observer=new ResizeObserver(()=>map.invalidateSize())
      observer.observe(canvas.current)
      cleanup=()=>{observer.disconnect();map.remove()}
      const tiles=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{
        maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      })
      tiles.once('tileload',()=>{clearTimeout(timeout);setMapError(false)})
      tiles.addTo(map)
      const marker=L.marker(origin,{draggable:true,autoPan:true,
        title:pl?'Miejsce dostawy':'Delivery point',
        icon:L.divIcon({className:'dd-pin',iconSize:[32,32],iconAnchor:[16,32]})})
      if(start){marker.addTo(map);setPoint(marker.getLatLng())}
      const reset=()=>{
        request.current?.abort()
        setLoading(false);setAddress(null);setError('');setPoint(null)
      }
      function move(coords:Coords){
        reset()
        marker.setLatLng(coords).addTo(map)
        setPoint(marker.getLatLng())
      }
      marker.on('dragstart',reset)
      marker.on('dragend',()=>move(marker.getLatLng()))
      map.on('click',(e:{latlng:Coords})=>move(e.latlng))
      map.on('keydown',(e:{originalEvent:KeyboardEvent})=>{
        if(e.originalEvent.key==='Enter'){e.originalEvent.preventDefault();move(map.getCenter())}
      })
    }).catch(()=>{if(!disposed)setMapError(true)})
    return ()=>{disposed=true;clearTimeout(timeout);request.current?.abort();cleanup();modal.close()}
  },[pl,start])

  async function lookup(){
    if(!point)return
    request.current?.abort()
    const controller=new AbortController()
    request.current=controller
    setLoading(true);setError('')
    try{
      const response=await fetch('/api/address',{method:'POST',signal:controller.signal,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({latitude:point.lat,longitude:point.lng,pin:true,locale:pl?'pl':'en'})})
      if(response.status===422){
        if(!controller.signal.aborted)setError(pl?'Przesuń pinezkę bliżej budynku lub wpisz adres ręcznie.':'Move the pin closer to the building or enter your address manually.')
        return
      }
      if(!response.ok)throw Error()
      const result=await response.json()
      if(!controller.signal.aborted)setAddress(result)
    }catch{
      if(!controller.signal.aborted)setError(pl?'Wyszukiwanie adresu jest chwilowo niedostępne. Spróbuj ponownie lub wpisz adres ręcznie.':'Address lookup is temporarily unavailable. Try again or enter your address manually.')
    }finally{if(!controller.signal.aborted)setLoading(false)}
  }
  return createPortal(<dialog ref={dialog} className="dd-map-dialog" onCancel={close} aria-labelledby="dd-pin-title">
    <h3 id="dd-pin-title">{pl?'Miejsce dostawy':'Delivery location'}</h3>
    <p>{pl?'Dotknij budynku lub przeciągnij pinezkę. Enter ustawia ją na środku mapy.':'Tap a building or drag the pin. Press Enter on the map to pin the centre.'}</p>
    <div ref={canvas} className="dd-map-canvas"/>
    <section role="status">
      {mapError?(pl?'Mapa niedostępna. Wpisz adres ręcznie.':'Map unavailable. Enter your address manually.'):
       address?<><strong>{[address.street,address.postal,address.city].filter(Boolean).join(', ')}</strong>
       <p>{pl?'Odległość od pinezki':'Distance from pin'} · {address.metres} m</p></>:error||
       (pl?'Wybrany punkt zostanie przesłany do Photon (Komoot) po kliknięciu „Znajdź adres”.':'Find address sends the selected point to Photon (Komoot).')}
    </section>
    <footer>
      <button type="button" onClick={close}>{pl?'Anuluj':'Cancel'}</button>
      <button type="button" disabled={mapError||!point||loading} onClick={()=>address?select(address):lookup()}>
        {loading?'…':address?(pl?'Użyj adresu':'Use this address'):(pl?'Znajdź adres':'Find address')}
      </button>
    </footer>
  </dialog>,document.body)
}
