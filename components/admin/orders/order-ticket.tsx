'use client'

import {useEffect,useRef,useState} from 'react'
import {useLocale} from 'next-intl'
import Link from 'next/link'
import {ArrowUpRight, MapPin, Phone, ReceiptText, X} from 'lucide-react'
import {createClient} from '@/lib/supabase/client'
import {menuName} from '@/lib/admin/menu-name'

type Ticket={
  status?:string; id:string; reference_code:string; customer_name:string; customer_phone:string|null
  customer_notes:string|null; items_subtotal:number; packaging_total:number; delivery_fee:number
  total_amount:number; payment_method:string; payment_status:string; order_type:string
  table_number?:number|null; other_charges_total?:number; discount_total?:number
  pos_cash?:number|null; pos_card?:number|null; delivery_address:string|null
  delivery_postal_code:string|null; delivery_city:string|null
}
type Line={id:string;quantity:number;item_name_en:string;item_name_pl:string;unit_price:number;line_total:number;customer_notes:string|null}
export const money=(n:number,pl:boolean)=>Number(n).toLocaleString(pl?'pl-PL':'en-GB',{minimumFractionDigits:2,maximumFractionDigits:2})+' zł'
export const time=(stamp:string)=>new Date(stamp).toLocaleTimeString('en-GB',{timeZone:'Europe/Warsaw',hour:'2-digit',minute:'2-digit'})
export function channel(o:Ticket,pl:boolean){
  if(o.order_type==='dine_in')return (pl?'Stolik ':'Table ')+(o.table_number??'—')
  if(o.order_type==='delivery')return pl?'Dostawa':'Delivery'
  return pl?'Na wynos':'Takeaway'
}
export function tender(o:Ticket,pl:boolean){
  if(!o.payment_method)return '—'
  if(o.payment_method==='split_cash_card')return pl?'Gotówka + karta':'Cash + card'
  if(o.payment_method.startsWith('cash'))return pl?'Gotówka':'Cash'
  if(o.payment_method.startsWith('card'))return pl?'Karta':'Card'
  return o.payment_method.replaceAll('_',' ')
}
export function Payment({order}:{order:Ticket}){
  const pl=useLocale()==='pl'
  return <span className="ot-pay" data-payment={order.payment_status}>
    {order.payment_status==='paid'?(pl?'Opłacone':'Paid'):order.payment_status==='failed'?(pl?'Błąd płatności':'Failed'):(pl?'Nieopłacone':'Unpaid')}
  </span>
}
export function Address({order:o}:{order:Ticket}){
  if(o.order_type!=='delivery'||!o.delivery_address)return null
  const destination=[o.delivery_address,o.delivery_postal_code,o.delivery_city].filter(Boolean).join(', ')
  return <a className="ot-link" href={'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(destination)} target="_blank" rel="noopener noreferrer"><MapPin size={16}/>{destination}<ArrowUpRight size={15}/></a>
}
export function Receipt({order:o,items}:{order:Ticket;items:Line[]|null}){
  const locale=useLocale(),pl=locale==='pl'
  const amount=(n:number)=>money(n,pl)
  const estimated=o.order_type==='delivery' && o.status==='pending' && Number(o.delivery_fee)===0 && o.payment_status!=='paid'
  const fees=[
    [pl?'Opakowania':'Packaging',o.packaging_total],
    [pl?'Dostawa':'Delivery fee',o.delivery_fee],
    [pl?'Pozostałe opłaty':'Other charges',o.other_charges_total??0],
    [pl?'Rabat':'Discount',-Number(o.discount_total??0)]
  ] as const
  return <section className="ot-sheet ot-receipt">
    <h2><ReceiptText size={19}/>{pl?'Pozycje':'Order items'} {items&&<small>· {items.reduce((a,l)=>a+l.quantity,0)}</small>}</h2>
    {!items?<p role="alert">{pl?'Nie udało się pobrać pozycji.':'Could not load items.'}</p>:items.length===0?
      <p>{pl?'Brak pozycji':'No items recorded'}</p>:items.map(l=>
      <div className="ot-line" key={l.id}>
        <b>{l.quantity}×</b>
        <div><strong>{menuName(locale,l.item_name_en,l.item_name_pl)}</strong>
          {l.quantity>1&&<small>{amount(l.unit_price)} / {pl?'szt.':'each'}</small>}
          {l.customer_notes&&<em>{l.customer_notes.replace(/\s*·\s*$/,'')}</em>}
        </div><strong>{amount(l.line_total)}</strong>
      </div>)}
    {o.customer_notes&&<p className="ot-note"><b>{pl?'Uwagi klienta':'Customer note'}</b>{o.customer_notes}</p>}
    <dl>
      <div><dt>{pl?'Dania':'Subtotal'}</dt><dd>{amount(o.items_subtotal)}</dd></div>
      {fees.map(([label,value])=>Number(value)!==0&&<div key={label}><dt>{label}</dt><dd>{amount(value)}</dd></div>)}
      {estimated&&<div><dt>{pl?'Dostawa':'Delivery fee'}</dt><dd>{pl?'Do potwierdzenia':'To confirm'}</dd></div>}
      <div className="ot-total"><dt>{estimated?(pl?'Szacowana kwota':'Estimated total'):(pl?'Razem':'Total')}</dt><dd>{amount(o.total_amount)}</dd></div>
    </dl>
    <div className="ot-row"><span>{tender(o,pl)}</span><Payment order={o}/></div>
    {o.payment_method==='split_cash_card'&&o.pos_cash!=null&&o.pos_card!=null&&<dl>
      <div><dt>{pl?'Gotówka':'Cash'}</dt><dd>{amount(o.pos_cash)}</dd></div>
      <div><dt>{pl?'Karta':'Card'}</dt><dd>{amount(o.pos_card)}</dd></div>
    </dl>}
  </section>
}

export function QuickView({order,status,close}:{order:Ticket;status:string;close:()=>void}){
  const pl=useLocale()==='pl'
  const ref=useRef<HTMLDialogElement>(null)
  const [lines,setLines]=useState<Line[]|null|undefined>(undefined)
  const [retry,request]=useState(0)
  useEffect(()=>{
    const dialog=ref.current!
    dialog.showModal()
    return ()=>dialog.close()
  },[])
  useEffect(()=>{
    const controller=new AbortController()
    setLines(undefined)
    async function read(){
      try{
        const {data,error}=await createClient().from('order_items')
          .select('id,item_name_en,item_name_pl,unit_price,line_total,quantity,customer_notes')
          .eq('order_id',order.id).abortSignal(controller.signal)
        if(!controller.signal.aborted)setLines(error?null:data)
      }catch{if(!controller.signal.aborted)setLines(null)}
    }
    void read()
    return ()=>controller.abort()
  },[order.id,retry])
  return <dialog ref={ref} className="ot-preview" aria-labelledby="preview-title" onCancel={close}
    onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div>
      <header className="ot-row"><h2 id="preview-title">{order.reference_code}</h2>
        <button type="button" className="ot-button" aria-label={pl?'Zamknij':'Close'} onClick={close}><X size={20}/></button>
      </header>
      <section className="ot-guest"><small>{channel(order,pl)} · {status}</small>
        <h2>{order.customer_name}</h2>
        {order.customer_phone&&<a className="ot-link" href={'tel:'+order.customer_phone}><Phone size={16}/>{order.customer_phone}</a>}
        <Address order={order}/>
      </section>
      {lines===undefined?<p role="status">{pl?'Pobieranie pozycji…':'Loading items…'}</p>:<Receipt order={order} items={lines}/>}
      {lines===null&&<button className="ot-button" onClick={()=>request(n=>n+1)}>{pl?'Ponów':'Retry'}</button>}
      <footer><Link className="ot-button solid" href={'/admin/orders/'+order.id}>{pl?'Pełne szczegóły':'Full details'}<ArrowUpRight size={17}/></Link></footer>
    </div>
  </dialog>
}
