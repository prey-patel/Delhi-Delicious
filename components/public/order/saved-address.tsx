'use client'
import {useEffect,useState} from 'react'

type Address={street:string;city:string;postal:string}
const key='dd-saved-addresses-v1'
function read():Address[]{
  try {
    const data=JSON.parse(localStorage.getItem(key)||'[]')
    return Array.isArray(data)?data.filter(a=>typeof a?.street==='string' && typeof a.city==='string' && typeof a.postal==='string').slice(0,3):[]
  } catch{return []}
}
function normalize(s:string){return s.trim().toLowerCase().replace(/ł/g,'l').normalize('NFD').replace(/[\u0300-\u036f]/g,'')}
export function SavedAddress({pl,street,city,postal,choose}:{pl:boolean;choose:(a:Address)=>void}&Address){
  const [list,setList]=useState<Address[]>([])
  const [error,setError]=useState(false)
  useEffect(()=>setList(read()),[])
  function store(data:Address[]){
    try{localStorage.setItem(key,JSON.stringify(data));setList(data);setError(false)}
    catch{setError(true)}
  }
  const exact=(a:Address)=>a.street===street && a.postal===postal && a.city===city
  const suggestions=list.filter(a=>!exact(a)&&normalize(a.street+' '+a.city+' '+a.postal).includes(normalize(street)))
  return <section className="remember-address">
    {suggestions.map((a,i)=><button type="button" className="repeat-row" key={i} onClick={()=>choose(a)}>
      <span>{a.street}, {a.postal} {a.city}</span><b>{pl?'Wybierz':'Use'}</b>
    </button>)}
    {street.trim().length>=3 && city.trim().length>=2 && /^\d{2}-\d{3}$/.test(postal) && !list.some(exact)&&
      <button type="button" onClick={()=>store([{street,city,postal},...list].slice(0,3))}>{pl?'Zapisz adres na tym urządzeniu':'Save address on this device'}</button>}
    {list.length>0&&<button type="button" onClick={()=>store([])}>{pl?'Usuń zapisane adresy':'Clear saved addresses'}</button>}
    {error&&<p role="status">{pl?'Pamięć przeglądarki niedostępna':'Browser storage unavailable'}</p>}
  </section>
}
