'use client'
import {useEffect,useState} from 'react'
import {BellRing,GlassWater,ReceiptText,Star,Plus,Check} from 'lucide-react'
import {readVisit,sendService} from '@/app/[locale]/(public)/table/service'
import {calculateBill,money,serviceLabels,singleBill,type Bill,type ServiceKind} from '@/lib/table-service'

type Visit=NonNullable<Awaited<ReturnType<typeof readVisit>>>
type Props={assistanceOnly?:boolean;token:string; id:string|null; pl:boolean; orders:Visit['orders']; update:(visit:Visit)=>void; more:()=>void}
const button='inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-primary/20 bg-white px-3 py-2 text-sm font-semibold text-primary hover:bg-orange-50 disabled:opacity-60'
const submit='rounded-full bg-primary text-white px-5 py-3 text-sm font-semibold disabled:opacity-50'
const icons={waiter:BellRing,water:GlassWater,bill:ReceiptText,feedback:Star}

export default function TableService({token,id,pl,orders,update,more,assistanceOnly}:Props){
  const [requests,setRequests]=useState<Visit['requests']>([])
  const [panel,setPanel]=useState<ServiceKind|null>(null)
  const [bill,setBill]=useState<Bill>(singleBill)
  const [rating,setRating]=useState(0)
  const [note,setNote]=useState('')
  const [busy,setBusy]=useState(false)
  const [closed,setClosed]=useState(false)
  const [offline,setOffline]=useState(false)
  const [message,setMessage]=useState('')
  const t=(en:string,pol:string)=>pl?pol:en
  const check=calculateBill(orders,bill)
  const paidPrior=orders
    .filter(o=>!['cancelled','rejected'].includes(o.status)&&o.payment_status==='paid')
    .reduce((sum,o)=>sum+Math.round(Number(o.total_amount)*100),0)
  const pending=(k:ServiceKind)=>requests.find(r=>r.kind===k&&(r.state!=='done'||k==='feedback'))
  useEffect(()=>{
    let stopped=false,loading=false
    async function refresh(){
      if(loading||document.hidden||closed)return
      loading=true
      try{
        const visit=await readVisit(token,id)
        if(stopped)return
        setOffline(false)
        if(visit){update(visit);setRequests(visit.requests);setMessage('')}
        else if(id){setClosed(true);setPanel('feedback')}
      }catch{if(!stopped)setOffline(true)}
      finally{loading=false}
    }
    void refresh()
    const timer=setInterval(refresh,12000)
    document.addEventListener('visibilitychange',refresh)
    return ()=>{stopped=true;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
  },[token,id,update,closed])

  async function send(kind:ServiceKind){
    setBusy(true)
    setMessage('')
    try{
      const ok=await sendService({token,session:id,kind,...(kind==='feedback'?{rating,note}:{}),
        ...(kind==='bill'?{bill,total:check.total,ids:check.ids}:{})})
      if(ok){
        setPanel(null)
        setMessage(kind==='feedback'?t('Thank you!','Dziękujemy!'):t('Request sent','Prośba wysłana'))
        if(kind==='feedback')setRequests(old=>[...old,{kind,state:'done',created_at:new Date().toISOString()}])
      }else setMessage(t('Could not send. Check the latest status or try again in 30 seconds.','Nie udało się wysłać. Sprawdź status lub spróbuj ponownie za 30 sekund.'))
      if(!closed){
        const visit=await readVisit(token,id)
        if(visit){update(visit);setRequests(visit.requests)}
      }
    }catch{setMessage(t('Check your connection and request status.','Sprawdź połączenie i status prośby.'))}
    finally{setBusy(false)}
  }
  const feedback=panel==='feedback'&&!pending('feedback')&&orders.length>0&&(
    <div className="space-y-3">
      <p>{t('How was your visit? One private review per table.','Jak oceniasz wizytę? Jedna prywatna opinia na stolik.')}</p>
      <div className="flex">{[1,2,3,4,5].map(i=><button type="button" className="p-2 text-primary" key={i} aria-label={i+' / 5'} aria-pressed={i===rating} onClick={()=>setRating(i)}><Star fill={rating>=i?'currentColor':'none'}/></button>)}</div>
      <textarea className="w-full rounded-xl border p-3" maxLength={300} value={note} onChange={e=>setNote(e.target.value)} placeholder={t('Optional comment','Komentarz opcjonalny')}/>
      <button className={submit} disabled={!rating||busy} onClick={()=>send('feedback')}>{t('Send feedback','Wyślij opinię')}</button>
    </div>)
  if(closed)return <div className="fixed inset-0 z-[999] overflow-auto bg-background p-6">
    <div className="mx-auto max-w-md space-y-5 py-16"><h2 className="font-serif text-3xl">{t('Your table is closed','Stolik został zamknięty')}</h2>
      {feedback}<p role="status">{message}</p><a className={button} href={pl?'/pl':'/en'}>{t('Home','Start')}</a></div></div>
  return <section className="space-y-3 rounded-2xl border border-primary/15 bg-[#fff7eb] p-3 sm:p-5 text-left text-sm">
    <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
      {(Object.keys(icons) as ServiceKind[]).map(k=>{
        if(assistanceOnly && k==='water')return null
        if(k==='bill'&&!check.total||k==='feedback'&&!orders.length)return null
        const Icon=icons[k],request=pending(k)
        return <button key={k} className={button} disabled={busy||!!request} aria-expanded={panel===k}
          onClick={()=>{setMessage('');setPanel(panel===k?null:k)}}>
          {request?<Check size={17}/>:<Icon size={17}/>}{serviceLabels[k][pl?1:0]}
        </button>
      })}
      {!assistanceOnly&&!!orders.length&&!pending('bill')&&<button className={button} onClick={more}><Plus size={16}/>{t('Order more','Domów dania')}</button>}
    </div>
    <div role="status" className="space-y-1">
      {requests.filter(r=>r.state!=='done').map(r=><p key={r.kind}>{serviceLabels[r.kind as ServiceKind][pl?1:0]} · {r.state==='accepted'?t('Staff on the way','Obsługa w drodze'):t('Waiting for staff','Oczekuje na obsługę')}</p>)}
      {requests[0]?.state==='done'&&<p>{serviceLabels[requests[0].kind as ServiceKind][pl?1:0]} · {requests[0].kind==='feedback'?t('Thank you!','Dziękujemy!'):t('Completed','Zrealizowano')}</p>}
      {message&&<p>{message}</p>}
      {offline&&<p>{t('Reconnecting…','Ponowne łączenie…')}</p>}
    </div>
    {(panel==='waiter'||panel==='water')&&!pending(panel)&&<button disabled={busy} className={submit} onClick={()=>send(panel)}>{t('Confirm','Potwierdź')} · {serviceLabels[panel][pl?1:0]}</button>}
    {feedback}
    {panel==='bill'&&!pending('bill')&&<div className="space-y-4 rounded-xl bg-white p-4">
      <h3 className="font-serif text-xl">{t('Amount due','Do zapłaty')} · <span translate="no">{money(check.total)}</span></h3>
      {paidPrior>0&&<p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">
        {t(`Already paid earlier: ${money(paidPrior)} (excluded from this bill request).`,`Wcześniej opłacono: ${money(paidPrior)} (pominięto w tym rachunku).`)}
      </p>}
      <div className="flex flex-wrap gap-2">
        {(['together','equal','items'] as const).map((mode,i)=><button key={mode} disabled={mode==='items'&&!check.byItem}
          className={button+' aria-pressed:ring-2 aria-pressed:ring-primary'} aria-pressed={bill.mode===mode}
          onClick={()=>setBill({mode,people:Math.max(2,bill.people),seats:{}})}>
          {(pl?['Razem','Po równo','Według dań']:['Together','Split equally','By dish'])[i]}</button>)}
      </div>
      {bill.mode!=='together'&&<label>{t('Guests','Goście')} <select className={button} value={bill.people} onChange={e=>setBill({...bill,people:+e.target.value,seats:{}})}>{Array.from({length:29},(_,i)=><option key={i}>{i+2}</option>)}</select></label>}
      {bill.mode==='items'&&check.units.map(u=><label key={u.key} className="flex items-center justify-between gap-2 border-b pb-2">
        <span translate="no">{pl?u.pl:u.en} · {money(u.price)}</span>
        <select className={button} value={u.seat} onChange={e=>setBill({...bill,seats:{...bill.seats,[u.key]:+e.target.value}})}>
          {check.shares.map((_,i)=><option value={i} key={i}>{t('Guest','Osoba')} {i+1}</option>)}
        </select></label>)}
      {bill.mode!=='together'&&check.shares.map((v,i)=><p key={i}>{t('Guest','Osoba')} {i+1} · <strong translate="no">{money(v)}</strong></p>)}
      {!check.valid&&<p>{t('Assign at least one dish to each guest.','Przypisz każdej osobie przynajmniej jedno danie.')}</p>}
      <p>{t('Pay with the waiter. New orders pause until staff clear the request.','Zapłać u kelnera. Domówienia będą dostępne po obsłużeniu prośby.')}</p>
      <button className={submit} disabled={busy||!check.valid} onClick={()=>send('bill')}>{t('Send bill request','Wyślij prośbę o rachunek')}</button>
    </div>}
  </section>
}
