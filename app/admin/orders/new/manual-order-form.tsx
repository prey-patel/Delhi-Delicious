'use client'
import {useEffect,useRef,useState} from 'react'
import {useRouter} from 'next/navigation'
import {useLocale} from 'next-intl'
import {ShoppingBag,Utensils,Phone,Truck,Search,Plus,Minus,X,Pause,Clock3,ChevronRight,Check,SlidersHorizontal,Banknote,CreditCard,Columns2,ShoppingBasket} from 'lucide-react'
import {menuName} from '@/lib/admin/menu-name'
import {blank,addDish,tender,type Draft,type Mode,type Table,type Tender} from './pos'
import {recoverReceipt,listTables,findCustomer,quoteOrder,createManualOrderAction} from './actions'

type Category={id:string;name_en:string;name_pl:string}
type Item=Category&{price:number|string;is_available:boolean;category_id:string}
type Quote=NonNullable<Awaited<ReturnType<typeof quoteOrder>>>
type Panel='tables'|'customer'|'held'|'pay'|'item'|'clear'|null
type Held={draft:Draft;time:number;ticket:string}
const modes=[['takeaway',ShoppingBag,'Takeaway','Na wynos'],['dine_in',Utensils,'Dine-in','Na miejscu'],
  ['phone',Phone,'Telephone','Telefon'],['delivery',Truck,'Delivery','Dostawa']] as const

export default function ManualOrderForm({menu,categories,full,user}:{menu:Item[];categories:Category[];full:boolean;user:string}){
  const locale=useLocale(),pl=locale==='pl'
  const t=(en:string,pol:string)=>pl?pol:en
  const label=(c:Category)=>menuName(locale,c.name_en,c.name_pl)
  const money=(n:number)=>n.toLocaleString(pl?'pl-PL':'en-GB',{minimumFractionDigits:2,maximumFractionDigits:2})+' zł'
  const initial:Mode=full?'takeaway':'dine_in'
  const [d,set]=useState(()=>blank(initial))
  const router=useRouter()
  useEffect(()=>{
    let last=Date.now()
    const refreshMenu=()=>{
      if(!document.hidden&&Date.now()-last>=60000){
        last=Date.now()
        router.refresh()
      }
    }
    const timer=setInterval(refreshMenu,120000)
    window.addEventListener('focus',refreshMenu)
    document.addEventListener('visibilitychange',refreshMenu)
    return ()=>{clearInterval(timer);window.removeEventListener('focus',refreshMenu);document.removeEventListener('visibilitychange',refreshMenu)}
  },[router])
  const ticket=useRef(''), locked=useRef(false)
  const [busy,setBusy]=useState(false),[uncertain,freeze]=useState(false)
  const receiptKey='dd:pending-pos:'+user
  const [lost,setLost]=useState('')
  useEffect(()=>{
    try{setLost(sessionStorage.getItem(receiptKey)||'')}catch{}
  },[receiptKey])
  const [held,hold]=useState<Held[]>([])
  const [panel,show]=useState<Panel>(null),[index,select]=useState(0)
  const [tables,updateTables]=useState<Table[]|null>(null)
  const [category,filter]=useState(''),[search,searchFor]=useState('')
  const [notice,notify]=useState(''),[err,warn]=useState('')
  const [mobile,review]=useState(false)
  const [method,choose]=useState<Tender>('cash'),[portion,split]=useState(''),[received,receive]=useState('')
  const [quote,update]=useState<{key:string;value:Quote|null}|null>(null)
  const [refresh,retry]=useState(0)
  const dialog=useRef<HTMLDialogElement>(null)
  const proof=useRef<string|undefined>(undefined)
  const dine=d.mode==='dine_in',delivery=d.mode==='delivery',phone=d.mode==='phone'
  const patch=(fields:Partial<Draft>)=>{set(old=>({...old,...fields}));warn('');notify('')}
  const count=d.lines.reduce((a,l)=>a+l.quantity,0)
  useEffect(()=>{
    if(!count&&!held.length&&!busy&&!uncertain)return
    function protectDraft(event:BeforeUnloadEvent){event.preventDefault();event.returnValue=true}
    window.addEventListener('beforeunload',protectDraft)
    return ()=>window.removeEventListener('beforeunload',protectDraft)
  },[count,held.length,busy,uncertain])
  const byId=new Map(menu.map(i=>[i.id,i]))
  const items=menu.filter(i=>(!category||i.category_id===category)&&
    (i.name_en+' '+i.name_pl).toLowerCase().includes(search.trim().toLowerCase()))
  const complete=!delivery||(d.street.trim().length>=4&&d.city.trim().length>=2&&/^\d{2}-\d{3}$/.test(d.postalCode))
  const key=count&&complete?JSON.stringify({mode:d.mode,phone:d.phone,promo_code:d.promo_code||'',lines:d.lines.map(({menu_item_id,quantity})=>({menu_item_id,quantity})),
    street:d.street,postalCode:d.postalCode,city:d.city,refresh}):''
  const q=quote?.key===key?quote.value:undefined
  const pay=q?tender(q.total,method,received,portion):null
  useEffect(()=>{
    if(!key)return
    let cancelled=false
    const timer=setTimeout(async()=>{
      const value=await quoteOrder({...JSON.parse(key),proof:proof.current}).catch(()=>null)
      if(!cancelled){proof.current=value?.proof;update({key,value})}
    },delivery?550:110)
    return ()=>{cancelled=true;clearTimeout(timer)}
  },[key,delivery])
  useEffect(()=>{
    if(!panel){dialog.current?.close();return}
    dialog.current?.showModal()
    if(panel!=='tables')return
    let alive=true
    updateTables(null)
    listTables().then(rows=>{if(alive)updateTables(rows)}).catch(()=>{if(alive)warn(t('Cannot load tables','Błąd pobierania stolików'))})
    return ()=>{alive=false}
  },[panel])
  useEffect(()=>{
    if(!notice)return
    const timer=setTimeout(()=>notify(''),6000)
    return ()=>clearTimeout(timer)
  },[notice])
  function open(p:Panel){
    warn('');show(p)
    if(p==='pay'){receive('');split('')}
  }
  function reset(next=blank(initial),id=''){
    set(next);ticket.current=id;choose('cash');split('');receive('');open(null);review(false)
    searchFor('');filter('');proof.current=undefined;update(null)
  }
  function modeLabel(mode:Mode){
    const row=modes.find(m=>m[0]===mode)!
    return t(row[2],row[3])
  }
  function tableLabel(table:Table){return t('Table ','Stolik ')+table.number}
  function lineChange(i:number,qty:number,note=d.lines[i].customer_notes){
    const lines=d.lines.map((l,j)=>i===j?{...l,quantity:qty,customer_notes:note}:l).filter(l=>l.quantity>0)
    const id=d.lines[i].menu_item_id
    if(lines.reduce((n,l)=>n+(l.menu_item_id===id?l.quantity:0),0)>50)return
    patch({lines})
  }
  async function lookup(){
    if(!d.phone)return
    setBusy(true);warn('')
    try{
      const person=await findCustomer(d.phone)
      if(person)patch({name:person.customer_name,...(delivery?{street:person.delivery_address||'',city:person.delivery_city||'',postalCode:person.delivery_postal_code||''}:{})})
      else warn(t('No matching phone number','Nie znaleziono numeru'))
    }catch{warn(t('Lookup unavailable','Wyszukiwanie niedostępne'))}
    finally{setBusy(false)}
  }
  function ready(){
    if(dine&&!d.table){open('tables');return false}
    if(((phone||delivery)&&!d.phone)||(d.phone&&!/^\d{9,15}$/.test(d.phone.replace(/\D/g,'')))||
      (delivery&&(!complete||d.name.trim().length<2))){
      open('customer');warn(t('Check the required fields','Sprawdź wymagane pola'));return false
    }
    return !!q
  }
  async function send(paid:boolean){
    if(lost||locked.current||!ready()||!q||(paid&&!pay))return
    locked.current=true;setBusy(true);warn('')
    ticket.current ||= crypto.randomUUID()
    try{sessionStorage.setItem(receiptKey,ticket.current)}catch{}
    try{
      const res=await createManualOrderAction({...d,ticket:ticket.current,expected:q.total,proof:q.proof,
        paid,method,received,portion})
      if(res.reference||res.error!=='save'){
        try{sessionStorage.removeItem(receiptKey)}catch{}
      }
      freeze(!res.reference&&res.error==='save')
      if(!res.reference){
        if(res.error==='save')warn(t('Save unconfirmed. Retry this same ticket.','Brak potwierdzenia. Ponów ten sam bilet.'))
        else if(res.error==='table'){open('tables');warn(t('Table changed. Select again.','Wybierz stolik ponownie.'))}
        else if(res.error==='price'){router.refresh();open(null);retry(n=>n+1);warn(t('Check the updated total','Sprawdź nową kwotę'))}
        else warn(res.error==='invalid'?t('Check contact details and quantities','Sprawdź dane i ilości'):t('Could not save. Check the order and retry.','Nie zapisano. Sprawdź zamówienie.'))
        return
      }
      reset(blank(d.mode))
      notify(res.reference+' · '+t('Sent to kitchen','Wysłano do kuchni')+(paid&&pay?.change?' · '+t('Change ','Reszta ')+money(pay.change/100):''))
    }catch{freeze(true);warn(t('Connection lost. Retry this same ticket to verify it.','Brak połączenia. Ponów ten sam bilet.'))}
    finally{locked.current=false;setBusy(false)}
  }
  const input=(k:'phone'|'name'|'email'|'street'|'postalCode'|'city'|'notes'|'internal',title:string,required=false)=>
    <label>{title}{required?' *':''}<input type={k==='email'?'email':k==='phone'?'tel':'text'} required={required}
      maxLength={({phone:20,name:100,email:254,street:200,city:100,postalCode:6,notes:500,internal:500})[k]}
      value={d[k]} onChange={e=>patch({[k]:e.target.value})}/></label>
  const line=d.lines[index]
  const paymentOptions=(allowSplit:boolean)=><div className="p-options">
    {([['cash',Banknote,t('Cash','Gotówka')],['card',CreditCard,t('Card','Karta')],['split',Columns2,t('Split','Podziel')]] as const)
      .map(([id,Icon,name])=>(allowSplit||id!=='split')&&<button key={id} aria-pressed={method===id} onClick={()=>{choose(id);receive('')}}><Icon size={16}/>{name}</button>)}
  </div>
  const error=err&&<p role="alert" className="p-error">{err}</p>
  return <section className="pos" data-review={mobile}>
    <header>
      <h1>POS</h1>
      <nav>{modes.map(([id,Icon,en,pol])=>(full||id==='dine_in')&&<button key={id} aria-pressed={d.mode===id}
        disabled={busy||uncertain} onClick={()=>{
          if(id!==d.mode){patch({...blank(id),lines:d.lines,notes:d.notes,internal:d.internal});choose('cash')}
          if(id==='dine_in')open('tables')
          if(id==='phone'||id==='delivery')open('customer')
        }}><Icon size={18}/>{t(en,pol)}</button>)}</nav>
      <button className="p-held" disabled={busy||uncertain} onClick={()=>open('held')}><Clock3 size={17}/>{t('Held','Wstrzymane')} · {held.length}</button>
    </header>
    {lost&&<div role="alert" className="p-error">
      {t('Previous ticket has no confirmed receipt. Check before ordering again.','Poprzednie zamówienie nie ma potwierdzenia. Sprawdź przed ponowieniem.')}
      <button onClick={async()=>{
        const reference=await recoverReceipt(lost).catch(()=>null)
        if(!reference){warn(t('Check the orders board before resubmitting.','Sprawdź listę zamówień przed ponowieniem.'));return}
        try{if(sessionStorage.getItem(receiptKey)===lost)sessionStorage.removeItem(receiptKey)}catch{}
        setLost('');notify(reference+' · '+t('Already submitted','Już wysłano'))
      }}>{t('Check receipt','Sprawdź potwierdzenie')}</button>
      <button onClick={()=>{try{if(sessionStorage.getItem(receiptKey)===lost)sessionStorage.removeItem(receiptKey)}catch{};setLost('')}}>{t('Checked manually','Sprawdzono ręcznie')}</button>
    </div>}
    {notice&&<div className="p-success" role="status"><Check size={18}/>{notice}</div>}
    <div className="p-work">
      <fieldset className="p-catalog" disabled={busy||uncertain}>
        <div className="p-search"><Search size={19}/><input aria-label={t('Find a dish','Szukaj dania')} type="search" placeholder={t('Find a dish…','Szukaj dania…')} value={search} onChange={e=>{searchFor(e.target.value);filter('')}}/></div>
        <div className="p-cats">{[{id:'',name_en:'All dishes',name_pl:'Wszystkie'},...categories.filter(c=>menu.some(i=>i.category_id===c.id))].map(c=>
          <button key={c.id} aria-pressed={category===c.id} onClick={()=>{filter(c.id);searchFor('')}}>{label(c)}</button>)}</div>
        <div className="p-grid">{!items.length&&<p>{t('No matching dishes','Brak dań')}</p>}
          {items.map(i=>{
            const n=d.lines.reduce((a,l)=>a+(l.menu_item_id===i.id?l.quantity:0),0)
            return <button key={i.id} disabled={!i.is_available||n>=50} data-selected={n>0} onClick={()=>patch({lines:addDish(d.lines,i.id)})}>
              <strong>{label(i)}</strong><span>{i.is_available?money(+i.price):t('Sold out','Brak')}<b>{n||<Plus size={16}/>}</b></span>
            </button>
          })}
        </div>
      </fieldset>
      <button className="p-review primary" onClick={()=>review(true)}><ShoppingBasket size={19}/>{t('Ticket','Koszyk')} · {count} {q&&money(q.total/100)} <ChevronRight size={17}/></button>
      <aside>
        <div className="p-row"><h2>{t('Current ticket','Zamówienie')} · {count}</h2>
          <button className="p-review" onClick={()=>review(false)}>{t('Menu','Menu')}</button>
          <button disabled={busy||uncertain||!count} onClick={()=>open('clear')}>{t('Clear','Wyczyść')}</button>
        </div>
        <fieldset disabled={busy||uncertain} className="p-scroll">
          {dine&&<button className="p-wide" onClick={()=>open('tables')}>{d.table?tableLabel(d.table)+' · '+t('Open balance ','Do zapłaty ')+money(d.table.balance/100):t('Select table','Wybierz stolik')} <ChevronRight size={17}/></button>}
          <button className="p-wide" onClick={()=>open('customer')}>{d.name||d.phone||t('Guest & notes','Gość i uwagi')} · {d.eta} min <ChevronRight size={17}/></button>
          {delivery&&<small>{[d.street,d.postalCode,d.city].filter(Boolean).join(', ')}</small>}
          {!count&&<div className="p-empty"><ShoppingBasket size={34} strokeWidth={1.4}/>{t('Tap a dish to begin','Dotknij dania, aby rozpocząć')}</div>}
          {d.lines.map((l,i)=>{
            const item=byId.get(l.menu_item_id)!
            return <div key={i} className="p-line">
              <div className="p-row"><strong>{label(item)}</strong><strong>{money(+item.price*l.quantity)}</strong></div>
              <div className="p-row">
                <button className="p-note" onClick={()=>{select(i);open('item')}}><SlidersHorizontal size={15}/>{l.customer_notes||t('Customise','Dostosuj')}</button>
                <div className="p-qty"><button aria-label={t('Remove one','Odejmij')} onClick={()=>lineChange(i,l.quantity-1)}><Minus size={15}/></button>
                {l.quantity}<button aria-label={t('Add one','Dodaj')} onClick={()=>lineChange(i,l.quantity+1)}><Plus size={15}/></button></div>
              </div></div>
          })}
        </fieldset>
        <footer>
          {!panel&&error}
          {q===null&&<button className="p-error" onClick={()=>retry(n=>n+1)}>{delivery?t('Check delivery area or address · Retry','Sprawdź adres i strefę · Ponów'):t('Check availability · Retry','Sprawdź dostępność · Ponów')}</button>}
          <label>{t('Promo code','Kod promocyjny')}<input maxLength={30} value={d.promo_code||''} onChange={e=>patch({promo_code:e.target.value.toUpperCase()})}/></label>
      {q&&q.discount>0&&<p>{q.offer} · −{money(q.discount/100)}</p>}
      {d.promo_code&&q===null&&<p>{t('Check or remove the promo code','Sprawdź lub usuń kod')}</p>}
      {q&&<div className="p-row"><small>{t('Food','Dania')} {money(q.subtotal)}</small><small>{t('Packaging','Opak.')} {money(q.packaging)}</small>{delivery&&<small>{t('Delivery','Dowóz')} {money(q.fee)}</small>}</div>}
          <div className="p-row p-total">{dine?t('This round','Ta runda'):t('Total','Razem')}<strong>{q?money(q.total/100):count?'—':money(0)}</strong></div>
          <fieldset disabled={busy||uncertain}>{paymentOptions(false)}</fieldset>
          <div className="p-actions">
            <button disabled={!count||busy||uncertain||held.length>=12} onClick={()=>{hold([...held,{draft:d,time:Date.now(),ticket:ticket.current}]);reset(blank(d.mode))}}><Pause size={15}/>{t('Hold','Wstrzymaj')}</button>
            <button disabled={!count||busy||uncertain||!!key&&!q} onClick={()=>{if(ready())open('pay')}}>{t('Pay now','Zapłać')}</button>
          </div>
          <button className="primary" disabled={!count||busy||!!key&&!q} onClick={()=>send(false)}>{busy?t('Saving…','Zapisywanie…'):uncertain?t('Retry','Ponów'):t('Send to kitchen · unpaid','Do kuchni · nieopłacone')}</button>
        </footer>
      </aside>
    </div>
    <dialog ref={dialog} onCancel={e=>{e.preventDefault();if(!busy&&!uncertain){if(panel==='pay')choose('cash');open(null)}}}>
      <div className="p-row"><h2>{panel==='tables'?t('Select table','Wybierz stolik'):panel==='pay'?t('Record payment','Zarejestruj płatność'):panel==='held'?t('Held tickets','Wstrzymane zamówienia'):panel==='item'?label(byId.get(line.menu_item_id)!):panel==='clear'?t('Clear ticket?','Wyczyścić koszyk?'):t('Order details','Szczegóły zamówienia')}</h2>
      <button disabled={busy||uncertain} aria-label={t('Close','Zamknij')} onClick={()=>{if(panel==='pay')choose('cash');open(null)}}><X size={20}/></button></div>
      {error}
      <fieldset disabled={busy||uncertain}>
        {panel==='tables'&&<div className="p-tables">
          {!tables&&!err&&'…'}{tables?.length===0&&t('No active tables','Brak stolików')}
          {tables?.map(tab=><button key={tab.id} aria-pressed={tab.id===d.table?.id}
            onClick={()=>{patch({table:tab});open(null)}}>{tableLabel(tab)}
            <small>{tab.session?t('Open · ','Otwarte · ')+money(tab.balance/100):t('New bill','Nowy rachunek')}</small></button>)}
        </div>}
        {panel==='held'&&<>
          <p>{t('Kept in this tab until you leave the POS. Resuming swaps the current basket with the selected one.','Koszyki są dostępne do opuszczenia POS. Wybrany koszyk zastąpi bieżący, a bieżący trafi na listę.')}</p>
          {!held.length&&<p>{t('No held orders','Brak wstrzymanych zamówień')}</p>}
          {held.map((h,i)=><button key={i} className="p-wide" onClick={()=>{
            const rest=held.filter((_,j)=>i!==j)
            if(count)rest.push({draft:d,time:Date.now(),ticket:ticket.current})
            hold(rest);reset(h.draft,h.ticket)
          }}>{h.draft.table?tableLabel(h.draft.table):modeLabel(h.draft.mode)} · {h.draft.name||label(byId.get(h.draft.lines[0].menu_item_id)!)}
            <small>{new Date(h.time).toLocaleTimeString(locale,{hour:'2-digit',minute:'2-digit'})}</small></button>)}
        </>}
        {panel==='item'&&line&&<>
          <p>{t('Instructions for all units on this line','Uwagi dla całej pozycji')}</p>
          <div className="p-options">{['Mild','Medium','Hot','Extra hot'].map((spice,i)=>
            <button key={spice} onClick={()=>{
              const note=line.customer_notes.replace(/^(Mild|Medium|Hot|Extra hot) · /,'')
              lineChange(index,line.quantity,(spice+' · '+note).slice(0,200))
            }}>{pl?['Łagodne','Średnie','Ostre','Bardzo ostre'][i]:spice}</button>)}</div>
          <label>{t('Kitchen instructions','Uwagi dla kuchni')}<textarea maxLength={200} value={line.customer_notes}
            placeholder={t('Extra coriander, no onions…','Więcej kolendry, bez cebuli…')}
            onChange={e=>lineChange(index,line.quantity,e.target.value)}/></label>
          {line.quantity>1&&<button className="p-wide" onClick={()=>{
            patch({lines:[...d.lines.map((l,i)=>i===index?{...l,quantity:l.quantity-1}:l),{...line,quantity:1}]})
            select(d.lines.length)
          }}>{t('Separate one portion','Wydziel jedną porcję')}</button>}
          <button className="primary" onClick={()=>open(null)}>{t('Done','Gotowe')}</button>
        </>}
        {panel==='clear'&&<button className="primary" onClick={()=>reset(blank(d.mode))}>{t('Clear this basket','Wyczyść ten koszyk')}</button>}
        {panel==='customer'&&<form onSubmit={e=>{e.preventDefault();open(null)}}>
          {!dine&&<>
            <div className="p-row">{input('phone',t('Phone','Telefon'),phone||delivery)}
              <button type="button" disabled={!d.phone} onClick={lookup}><Search size={16}/>{t('Lookup','Szukaj')}</button></div>
            {input('name',t('Name','Imię'),delivery)}
            {delivery&&<>{input('street',t('Street and number','Ulica i numer'),true)}
              <div className="p-row">{input('postalCode','00-000',true)}{input('city',t('City','Miasto'),true)}</div></>}
            {input('email','Email')}
            {d.email&&<div className="p-row"><label><input type="checkbox" checked={d.sendEmail} onChange={e=>patch({sendEmail:e.target.checked})}/> {t('Email confirmation','Wyślij potwierdzenie')}</label>
              <select aria-label="Language" value={d.language} onChange={e=>patch({language:e.target.value})}><option>pl</option><option>en</option></select></div>}
          </>}
          <label>{t('Ready in','Gotowe za')}<select value={d.eta} onChange={e=>patch({eta:Number(e.target.value)})}>{[10,15,20,30,45,60,90,120].map(v=><option key={v} value={v}>{v} min</option>)}</select></label>
          {input('notes',t('Kitchen note','Uwagi dla kuchni'))}{input('internal',t('Staff only','Tylko dla obsługi'))}
          <button type="submit" className="primary">{t('Done','Gotowe')}</button>
        </form>}
        {panel==='pay'&&q&&<>
          <div className="p-row p-total">{dine?t('This round only','Tylko ta runda'):t('Total','Razem')}<strong>{money(q.total/100)}</strong></div>
          {paymentOptions(true)}
          {method==='split'&&<label>{t('Cash portion','Część gotówką')}<input inputMode="decimal" maxLength={12} value={portion} onChange={e=>split(e.target.value)}/></label>}
          {method!=='card'&&<label>{t('Cash received · blank for exact','Otrzymano · puste dla odliczonej kwoty')}<input inputMode="decimal" maxLength={12} placeholder="0,00" value={received} onChange={e=>receive(e.target.value)}/></label>}
          {method!=='card'&&<div className="p-options">{[20,50,100,200].map(n=><button key={n} onClick={()=>receive(String(n))}>{n} zł</button>)}</div>}
          {pay?<><p className="p-row">{t('Cash','Gotówka')}<b>{money(pay.cash/100)}</b></p>
            <p className="p-row">{t('Card','Karta')}<b>{money(pay.card/100)}</b></p>
            <p className="p-row p-total">{t('Change','Reszta')}<b>{money(pay.change/100)}</b></p></>:<p>{t('Check cash amounts','Sprawdź kwotę gotówki')}</p>}
          {method!=='cash'&&<p>{t('Confirm only after the terminal approves the card payment.','Potwierdź dopiero po akceptacji płatności przez terminal.')}</p>}
        </>}
      </fieldset>
      {panel==='pay'&&<button className="primary" disabled={!pay||busy} onClick={()=>send(true)}>{uncertain?t('Retry','Ponów'):t('Confirm paid & send to kitchen','Potwierdź wpłatę i wyślij do kuchni')}</button>}
    </dialog>
  </section>
}
