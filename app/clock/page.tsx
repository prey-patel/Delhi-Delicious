'use client'
import Image from 'next/image'
import {useEffect,useState} from 'react'
import {station,pairStation,punch} from '../admin/workforce/actions'
import '../admin/workforce/work.css'

export default function Clock(){
 const [s,set]=useState<Awaited<ReturnType<typeof station>>>(),[msg,say]=useState(''),[busy,wait]=useState(false)
 useEffect(()=>{
   let timer:ReturnType<typeof setTimeout>,alive=true
   async function load(){
     const key=location.hash.slice(1)
     if(key){history.replaceState(null,'','/clock');await pairStation(key).catch(()=>false)}
     const next=await station().catch(()=>null)
     if(alive){set(next);timer=setTimeout(load,(next?.ttl??30000)+100)}
   }
   void load()
   return ()=>{alive=false;clearTimeout(timer)}
 },[])
 return <main className="wf">
 <h1>Delhi Delicious</h1>
 {!s?<p>{s===undefined?'…':'Połącz tablet w ustawieniach · Pair tablet in settings'}</p>:<>
 {s.qr&&<><Image unoptimized width={320} height={320} src={s.qr} alt="QR"/><code>{s.value}</code></>}
 <form onSubmit={async e=>{
   e.preventDefault()
   if(busy)return
   const el=e.currentTarget,fd=new FormData(el),op=(e.nativeEvent as SubmitEvent).submitter?.id
   if(!op)return
   wait(true);say('');el.reset()
   const err=await punch(String(fd.get('employee')),String(fd.get('pin')),op).catch(()=>'connection')
   say(err?'Sprawdź PIN, grafik i status · Check PIN, schedule and shift status':'✓ Zapisano · Recorded')
   wait(false)
 }}>
 <select name="employee" required aria-label="Pracownik / Employee"><option value="">Pracownik / Employee</option>{s.people.map(u=><option key={u.id} value={u.id}>{u.name}</option>)}</select>
 <input name="pin" aria-label="PIN" required type="password" autoComplete="off" placeholder="PIN" inputMode="numeric" pattern="[0-9]{4}" maxLength={4}/>
 <div className="line">{Object.entries({in:'Start / In',pause:'Przerwa / Break',resume:'Powrót / Resume',out:'Koniec / Out'}).map(([id,title])=><button key={id} id={id} disabled={busy}>{title}</button>)}</div>
 </form><p role="status">{msg}</p></>}
 </main>
}
