'use client'
import {useEffect,useState,useRef,useCallback} from 'react'
import {useRouter} from 'next/navigation'
import {useLocale} from 'next-intl'
import {serviceBoard,handleService} from '@/app/admin/tables/service'
import {money,serviceLabels} from '@/lib/table-service'
import {BellRing,Clock3} from 'lucide-react'

const labels={
  disabled:['Inactive','Nieaktywny'],free:['Available','Wolny'],occupied:['Occupied','Zajęty'],
  reserved:['Reserved','Rezerwacja'],payment:['Payment pending','Czeka na płatność']
}
export default function ServiceBoard(){
  const router=useRouter()
  const previous=useRef<string|null>(null)
  const pl=useLocale()==='pl'
  const t=(en:string,pol:string)=>pl?pol:en
  const [board,setBoard]=useState<Awaited<ReturnType<typeof serviceBoard>>>()
  const [offline,setOffline]=useState(false)
  const [now,setNow]=useState(Date.now)
  const [busy,setBusy]=useState('')
  const version=useRef(0)
  const refresh=useCallback(async()=>{
    if(document.hidden)return
    const seq=++version.current
    try{
      const data=await serviceBoard()
      if(seq===version.current){
        const sessions=JSON.stringify(data.rows.map(row=>[row.id,row.session]))
        if(previous.current!==null&&sessions!==previous.current)router.refresh()
        previous.current=sessions
        setBoard(data);setOffline(false);setNow(Date.now())
      }
    }catch{setOffline(true)}
  },[router])
  useEffect(()=>{
    void refresh()
    const timer=setInterval(refresh,10000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[refresh])
  const minutes=(time:string)=>Math.max(0,Math.floor((now-Date.parse(time))/60000))
  const rows=board?.rows||[]
  const queue=rows.flatMap(row=>row.calls.map(call=>({...call,number:row.number}))).sort((a,b)=>a.created.localeCompare(b.created))
  return <section className="space-y-4 rounded-2xl border bg-white p-4 text-left sm:p-6">
    <h2 className="flex items-center gap-2 font-serif text-2xl font-bold"><BellRing size={22} className="text-primary"/>{t('Table service','Obsługa stolików')} · {queue.length}</h2>
    <p className="text-sm text-muted-foreground">{t('Reservations appear 30 min ahead. Requests turn red after 5 min.','Rezerwacje widać 30 min wcześniej. Po 5 min prośby są oznaczone na czerwono.')}</p>
    {offline&&<p role="alert">{t('Update failed. Retrying…','Błąd odświeżania. Ponawianie…')}</p>}
    {!board&&!offline&&<p>{t('Loading…','Wczytywanie…')}</p>}
    <div aria-live="polite" className="grid gap-3 lg:grid-cols-2">
      {queue.map(r=><article key={r.id} className={'space-y-2 rounded-xl border p-4 '+(minutes(r.created)>=5?'border-red-400 bg-red-50':'border-orange-200 bg-orange-50')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <strong>#{r.number} · {serviceLabels[r.kind][pl?1:0]}</strong>
          <span className="flex items-center gap-1 text-sm"><Clock3 size={15}/>{minutes(r.created)} min</span>
        </div>
        {r.details.shares?.map((value,i)=><p key={i} className="text-sm">
          {t('Guest','Osoba')} {i+1} · <strong>{money(value)}</strong> {r.details.units?.filter(u=>u.seat===i).map(u=>pl?u.pl:u.en).join(', ')}
        </p>)}
        {r.details.total&&<p>{t('Total','Razem')} · {money(r.details.total)}</p>}
        {r.state==='accepted'&&<p className="text-sm">{t('In progress','W realizacji')}</p>}
        <button className="rounded-full bg-primary px-4 py-2 text-sm font-bold text-white" disabled={!!busy}
          onClick={async()=>{
            setBusy(r.id)
            try{await handleService(r.id,r.state==='accepted');await refresh()}
            catch{setOffline(true)}finally{setBusy('')}
          }}>{r.state==='waiting'?t('Accept','Przyjmij'):r.kind==='bill'?t('Clear request · keep table open','Zakończ prośbę · pozostaw stolik otwarty'):t('Done','Gotowe')}</button>
        {r.kind==='bill'&&<p className="text-xs">{t('After payment, a manager closes the session below.','Po płatności menedżer zamyka sesję poniżej.')}</p>}
      </article>)}
    </div>
    <div className="grid grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
      {rows.map(r=><div key={r.id} className={'rounded-xl border p-3 text-sm '+(r.state==='payment'?'bg-orange-100':r.state==='occupied'?'bg-orange-50':'bg-white')}>
        <strong className="text-lg">#{r.number}</strong>
        <p>{labels[r.state][pl?1:0]}</p>
        {r.started&&<small>{minutes(r.started)} min</small>}
        {r.reserved&&r.session&&<p>{labels.reserved[pl?1:0]}</p>}
      </div>)}
    </div>
    {!!board?.feedback.length&&<details><summary className="cursor-pointer font-semibold">{t('Recent feedback','Ostatnie opinie')}</summary>
      {board.feedback.map(f=><p key={f.id} className="break-words border-t py-2 text-sm">#{f.number} · {f.rating}/5 ★ · {new Date(f.created).toLocaleDateString(pl?'pl-PL':'en-GB')} {f.note}</p>)}
    </details>}
  </section>
}
