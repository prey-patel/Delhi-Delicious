'use client'

import Link from 'next/link'
import {useLocale} from 'next-intl'
import {useState} from 'react'
import {Bell,Volume2} from 'lucide-react'
import {useDeviceStatus,syncPush,disablePush} from '@/hooks/use-admin-push-register'
import {testDevice} from '@/app/admin/notifications/actions'

interface Props {
  soundEnabled:boolean
  onToggleSound:()=>void
  onUnlockAudio:()=>void
  alertType:'admin'|'kds'
}

export function PushWarning(){
  const state=useDeviceStatus()
  const pl=useLocale()==='pl'
  if(state==='checking'||state==='ready') return null
  return <Link className="block rounded-lg bg-amber-100 p-3 text-sm text-amber-950" href="/admin/settings#notifications">
    {pl?'Powiadomienia w tle nieaktywne. Sprawdź ustawienia →':'Background alerts unavailable. Check settings →'}
  </Link>
}

export default function NotificationPermissionCard({soundEnabled,onToggleSound,onUnlockAudio}:Props){
  const pl=useLocale()==='pl'
  const state=useDeviceStatus()
  const [test,setTest]=useState('')
  const notes={
    checking:pl?'Sprawdzanie…':'Checking…',
    ready:pl?'Urządzenie zarejestrowane':'Registered on this device',
    off:pl?'Powiadomienia w tle wyłączone':'Background alerts are off',
    unsupported:pl?'Użyj HTTPS. Na iPhonie dodaj stronę do ekranu początkowego i uruchom ją z ikony.':'Use HTTPS. On iPhone, add to Home Screen and reopen from the icon.',
    blocked:pl?'Zezwól na powiadomienia w ustawieniach urządzenia i przeglądarki.':'Allow notifications in browser and device settings.',
    configuration:pl?'Brak kluczy VAPID na serwerze.':'Server VAPID keys are missing.',
    offline:pl?'Brak połączenia z internetem':'Offline. Check your internet connection.',
    error:pl?'Nie udało się potwierdzić rejestracji. Spróbuj ponownie.':'Could not verify registration. Try again.'
  }
  async function send(){
    setTest(pl?'Zablokuj ekran teraz…':'Lock your screen now…')
    try{
      await testDevice(localStorage.getItem('dd-push-id')||'')
      setTest(pl?'Test w kolejce. Zablokuj ekran na 15 s.':'Test queued. Lock your screen for 15 seconds.')
    }catch{setTest(pl?'Test nieudany. Spróbuj za 10 s.':'Test failed. Retry in 10 seconds.');void syncPush()}
  }
  const button='inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-semibold'
  return <div className="space-y-3 py-3 text-sm">
    <button type="button" className={button} aria-pressed={soundEnabled} onClick={()=>{if(!soundEnabled) onUnlockAudio();onToggleSound()}}>
      <Volume2 size={16}/>{pl?'Alarm w panelu':'Dashboard alarm'} · {soundEnabled?'ON':'OFF'}
    </button>
    <p role="status" className={state==='ready'?'':'rounded-lg bg-amber-100 p-3 text-amber-950'}>{notes[state]}</p>
    <div className="flex flex-wrap gap-2">
      {state==='ready'?<>
        <button type="button" className={button} onClick={send}>{pl?'Test za 6–15 s':'Send test in 6–15s'}</button>
        <button type="button" className={button} onClick={()=>void disablePush()}>{pl?'Wyłącz powiadomienia':'Disable push'}</button>
      </>:<button type="button" className={button} disabled={['checking','unsupported','offline','configuration'].includes(state)} onClick={()=>void syncPush(true)}>
        <Bell size={16}/>{pl?'Włącz powiadomienia':'Enable background alerts'}
      </button>}
    </div>
    <p role="status">{test}</p>
  </div>
}
