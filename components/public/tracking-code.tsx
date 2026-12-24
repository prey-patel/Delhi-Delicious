'use client'
import {useState} from 'react'
import {Check,Copy} from 'lucide-react'

export default function TrackingCode({code,pl}:{code:string;pl:boolean}){
  const [state,setState]=useState<'ready'|'copied'|'manual'>('ready')
  if(!code)return null
  return <span className="inline-flex items-center gap-2 flex-wrap">
    <strong className="select-all font-mono text-lg tracking-wide">{code}</strong>
    <button type="button" className="inline-flex items-center gap-1 min-h-10 px-2 text-sm font-medium underline underline-offset-4"
      onClick={async()=>{
        try{await navigator.clipboard.writeText(code);setState('copied')}
        catch{setState('manual')}
      }}>
      {state==='copied'?<Check size={15}/>:<Copy size={15}/>}
      <span aria-live="polite">{state==='copied'?(pl?'Skopiowano':'Copied'):state==='manual'?(pl?'Zaznacz i skopiuj kod':'Select and copy the code'):(pl?'Kopiuj kod':'Copy code')}</span>
    </button>
  </span>
}
