'use client'

import {useCallback,useEffect,useState} from 'react'
import {useLocale} from 'next-intl'
import {getAlertPanel,updateDevice,setSchedule} from '@/app/admin/notifications/actions'
import {useDeviceStatus,syncPush} from '@/hooks/use-admin-push-register'
import {normalize} from '@/lib/push/policy'
import {useAdminAlerts} from './admin-alerts-context'
import NotificationPermissionCard from './notification-permission-card'

type Panel=Awaited<ReturnType<typeof getAlertPanel>>
const button='border rounded-lg px-4 py-2 font-semibold text-sm'
export default function AlertPanel(){
  const pl=useLocale()==='pl'
  const state=useDeviceStatus()
  const {soundEnabled,toggleSound,unlockAudio}=useAdminAlerts()
  const [panel,setPanel]=useState<Panel>()
  const [notice,setNotice]=useState('')
  const [volume,setVolume]=useState(100)
  const [device,setDevice]=useState('')
  const load=useCallback(async()=>{
    try{
      setDevice(localStorage.getItem('dd-push-id')||'')
      setPanel(await getAlertPanel())
    }catch{setNotice(pl?'Sprawdź konfigurację bazy danych.':'Cannot load devices. Check the database setup.')}
  },[pl])
  useEffect(()=>{
    setVolume(Number(localStorage.getItem('dd-alarm-volume')||100))
    void load()
  },[state,load])
  async function save(action:Promise<void>){
    try{
      await action
      setNotice(pl?'Zapisano':'Saved')
      await syncPush()
      await load()
    }catch{setNotice(pl?'Nie udało się zapisać':'Unable to save changes')}
  }
  const current=panel?.devices.find(d=>d.id===device && d.user_id===panel.userId && d.is_active)
  const prefs=normalize(current?.preferences||{})
  const labels={
    orders:pl?'Nowe zamówienia':'New orders',
    cancellations:pl?'Anulowania':'Cancellations',
    reservations:pl?'Rezerwacje':'Reservations',
    vibration:pl?'Wibracje, jeśli dostępne':'Vibrate where supported',
    backup:pl?'Urządzenie zapasowe (po 60 s)':'Backup device (orders after 60s)'
  }
  const fields=Object.keys(labels) as Array<keyof typeof labels>
  const date=(v:string)=>new Date(v).toLocaleString(pl?'pl-PL':'en-GB')
  return <section className="space-y-6 text-sm">
    <h2 className="text-xl font-bold">{pl?'Powiadomienia':'Notifications'}</h2>
    <p>{pl?'Na iPhonie wybierz Udostępnij → Do ekranu początkowego. Na Androidzie wybierz Zainstaluj aplikację. Otwórz ikonę i zezwól na powiadomienia.':'On iPhone choose Share → Add to Home Screen. On Android choose Install app. Open the icon and allow notifications.'}</p>
    <NotificationPermissionCard alertType="admin" soundEnabled={soundEnabled} onToggleSound={toggleSound} onUnlockAudio={unlockAudio}/>
    <label className="block">{pl?'Głośność alarmu w panelu':'Dashboard alarm volume'} · {volume}%
      <input className="block mt-2 w-full" type="range" min="5" max="100" step="5" value={volume} onChange={e=>{
        setVolume(Number(e.target.value));localStorage.setItem('dd-alarm-volume',e.target.value)
      }}/>
    </label>
    <p role="status" className="font-semibold">{notice}</p>
    {current && state==='ready' && <form className="space-y-3 border-t pt-5" key={device} onSubmit={e=>{
      e.preventDefault()
      const f=new FormData(e.currentTarget)
      const next={...prefs}
      for(const field of fields) next[field]=f.has(field)
      void save(updateDevice(device,next,String(f.get('label'))))
    }}>
      <label className="block font-semibold">{pl?'To urządzenie':'This device'}
        <input name="label" required className="mt-2 block w-full border rounded-lg p-2" maxLength={40} defaultValue={current.device_label}/>
      </label>
      {fields.map(k=><label key={k} className="flex items-center gap-2"><input type="checkbox" name={k} defaultChecked={prefs[k]}/>{labels[k]}</label>)}
      <button className={button}>{pl?'Zapisz urządzenie':'Save device'}</button>
    </form>}
    {panel && <>
      <form className="space-y-3 border-t pt-5" onSubmit={e=>{
        e.preventDefault()
        const f=new FormData(e.currentTarget)
        void save(setSchedule(Number(f.get('interval')),Number(f.get('owner'))))
      }}>
        <h3 className="font-bold">{pl?'Przypomnienia dla zespołu':'Team reminders'}</h3>
        <p>{pl?'Powiadomienia od razu, po 15 i 30 s. Urządzenia zapasowe po 60 s.':'Alert immediately, then at 15s and 30s. Backup devices join at 60s.'}</p>
        <label className="block">{pl?'Kolejne co':'Repeat every'} <select className="border rounded-lg p-2" name="interval" disabled={!panel.owner} defaultValue={panel.config.interval_sec}>
          {[30,45,60,120].map(v=><option key={v} value={v}>{v}s</option>)}</select></label>
        <label className="block">{pl?'Pilny alert dla właściciela po':'Urgent owner alert after'} <select className="border rounded-lg p-2" name="owner" disabled={!panel.owner} defaultValue={panel.config.owner_sec}>
          {[60,90,120,180].map(v=><option key={v} value={v}>{v}s</option>)}</select></label>
        {panel.owner && <button className={button}>{pl?'Zapisz harmonogram':'Save schedule'}</button>}
      </form>
      <h3 className="font-bold border-t pt-5">{pl?'Urządzenia':'Devices'} · {panel.devices.length}</h3>
      {panel.devices.map(d=><div key={d.id} className="flex flex-wrap items-center justify-between gap-3">
        <div><strong>{d.device_label} · {d.role}</strong> · {d.id.slice(0,6)}
          <p>{d.is_active?(pl?'Zarejestrowano':'Registered'):d.disabled_reason==='expired'?'Expired':'Disabled'} · {date(d.last_used_at||d.created_at)}</p>
        </div>
        {d.is_active && <button className={button} onClick={()=>{if(confirm(pl?'Wyłączyć powiadomienia na tym urządzeniu?':'Disable alerts on this device?')) void save(updateDevice(d.id,null))}}>{pl?'Wyłącz':'Revoke'}</button>}
      </div>)}
      <div className="flex justify-between items-center border-t pt-5">
        <h3 className="font-bold">{pl?'Ostatnie próby wysłania':'Recent push attempts'}</h3>
        <button className={button} onClick={()=>void load()}>{pl?'Odśwież':'Refresh'}</button>
      </div>
      <p>{pl?'Ostatnie uruchomienie harmonogramu':'Last scheduler run'} · {panel.config.last_run?date(panel.config.last_run):'—'}</p>
      {panel.logs.map(l=><div key={l.id} className="border-b pb-2">
        {date(l.created_at)} · {l.metadata?.kind} · {l.metadata?.subscriptionId?.slice(0,6)} · <b>{l.status}</b> {l.error_message}
      </div>)}
    </>}
  </section>
}
