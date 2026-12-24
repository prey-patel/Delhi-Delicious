'use client'
import {useEffect,useRef,useState,type InputHTMLAttributes} from 'react'

type Prediction={id:string;text:string}
type Props=InputHTMLAttributes<HTMLInputElement>&{
  value:string;pl:boolean;enabled:boolean
  choose:(a:{street:string;city:string;postal:string})=>void
}
export function StreetInput({value,pl,enabled,choose,onChange,...props}:Props){
  const [results,setResults]=useState<Prediction[]>([])
  const [message,setMessage]=useState('')
  const session=useRef('')
  const input=useRef<HTMLInputElement>(null)
  const controller=useRef<AbortController|null>(null)
  const typing=useRef(false)
  const unavailable=pl?'Wpisz adres ręcznie. Podpowiedzi są niedostępne.':'Suggestions unavailable. Enter your address manually.'
  function cancel(){
    controller.current?.abort()
    setResults([])
    setMessage('')
  }
  async function lookup(query:{input:string}|{place:string},signal:AbortSignal){
    if(!session.current)session.current=crypto.randomUUID()
    const res=await fetch('/api/address',{method:'POST',headers:{'Content-Type':'application/json'},
      signal,body:JSON.stringify({...query,session:session.current,locale:pl?'pl':'en'})})
    if(!res.ok){
      const failure=await res.json().catch(()=>null)
      console.warn('Address suggestions unavailable',failure?.code||res.status)
      throw Error('Address lookup failed')
    }
    return res.json()
  }
  useEffect(()=>{
    cancel()
    const request=new AbortController()
    controller.current=request
    const timer=setTimeout(()=>{
      if(!enabled||!typing.current||value.trim().length<4||document.activeElement!==input.current)return
      lookup({input:value},request.signal).then(data=>{
        if(!request.signal.aborted)setResults(data.suggestions)
      }).catch(()=>{if(!request.signal.aborted)setMessage(unavailable)})
    },425)
    return ()=>{clearTimeout(timer);request.abort();controller.current?.abort()}
  },[value,enabled,pl])
  async function select(place:string){
    typing.current=false
    cancel()
    const request=new AbortController()
    controller.current=request
    setMessage(pl?'Sprawdzanie…':'Checking…')
    try{
      const data=await lookup({place},request.signal)
      if(request.signal.aborted)return
      choose(data)
      setMessage('')
      if(!data.number)input.current?.focus()
    }catch{if(!request.signal.aborted)setMessage(unavailable)}
    finally{session.current=''}
  }
  return <section className="street-suggest" onBlur={e=>{
    if(!e.currentTarget.contains(e.relatedTarget)&&results.length)cancel()
  }} onKeyDown={e=>{if(e.key==='Escape'){cancel();input.current?.focus()}}}>
    <input {...props} ref={input} value={value} onChange={e=>{typing.current=true;cancel();onChange?.(e)}}/>
    {results.length>0&&<section aria-label={pl?'Proponowane adresy':'Address suggestions'}>
      {results.map(r=><button type="button" key={r.id} onMouseDown={e=>e.preventDefault()} onClick={()=>select(r.id)}>{r.text}</button>)}
      <small translate="no">Google Maps</small>
    </section>}
    {message&&<small role="status">{message}</small>}
  </section>
}
