'use client'

import {useEffect,useRef} from 'react'
import {usePathname} from 'next/navigation'

type Sample='admin'|'storefront'|'error'
const key='dd.session.performance.v1'
function record(kind:Sample,ms=0){
  try{
    const previous=readSamples()
    sessionStorage.setItem(key,JSON.stringify([...previous.slice(-99),{kind,ms}]))
  }catch{ /* Storage can be disabled. */ }
}
function readSamples():Array<{kind:Sample,ms:number}>{
  try{
    const values=JSON.parse(sessionStorage.getItem(key)||'[]')
    return Array.isArray(values)?values.filter(s=>s && Number.isFinite(s.ms)):[]
  }catch{return []}
}
export function sessionHealth(){
  const samples=readSamples()
  const nav=samples.filter(s=>s.kind==='admin').map(s=>s.ms).sort((a,b)=>a-b)
  return {count:nav.length,p95:nav[Math.ceil(nav.length*.95)-1]??null,
    errors:samples.filter(s=>s.kind==='error').length}
}
export default function ExperienceMonitor(){
  const path=usePathname()
  const started=useRef<{path:string;at:number}|null>(null)
  useEffect(()=>{
    function click(event:MouseEvent){
      if(event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return
      const link=event.target instanceof Element?event.target.closest('a[href]'):null
      if(!(link instanceof HTMLAnchorElement)||link.target||link.origin!==location.origin||link.pathname===location.pathname)return
      started.current={path:link.pathname,at:performance.now()}
    }
    function failure(){record('error')}
    document.addEventListener('click',click,true)
    window.addEventListener('error',failure)
    window.addEventListener('unhandledrejection',failure)
    return ()=>{
      document.removeEventListener('click',click,true)
      window.removeEventListener('error',failure)
      window.removeEventListener('unhandledrejection',failure)
    }
  },[])
  useEffect(()=>{
    const action=started.current
    started.current=null
    if(!action||action.path!==path)return
    const ms=Math.round(performance.now()-action.at)
    if(ms>=0 && ms<60000)record(path.startsWith('/admin')?'admin':'storefront',ms)
  },[path])
  return null
}
