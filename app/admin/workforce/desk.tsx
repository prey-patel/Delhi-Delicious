'use client'
import Link from 'next/link'
import {useEffect,useRef,useState,type ReactNode} from 'react'
import {useLocale} from 'next-intl'
import {CalendarDays,Clock3,ArrowRight,RefreshCw,Users} from 'lucide-react'
import {change,loadDesk} from './actions'
import Overview from './overview'
import type {ModalData} from './planner-common'
import Schedule from './schedule'
import {registerPlugin,Capacitor} from '@capacitor/core'

const Location=registerPlugin<{locate:()=>Promise<{lat:number,lon:number,accuracy:number,mock:boolean}>}>('Attendance')
type Data=Awaited<ReturnType<typeof loadDesk>>
type Input=Record<string,any>
const local=(t:number)=>new Date(t).toLocaleString('sv-SE',{timeZone:'Europe/Warsaw',hourCycle:'h23'}).slice(0,16).replace(' ','T')
const offlineKey='dd-punch-review-'
const labels:Record<string,string>={
 in:'Rozpocznij pracę',out:'Zakończ pracę',pause:'Przerwa',resume:'Wróć do pracy',leave:'Urlop / nieobecność',swap:'Zamiana zmiany',remote:'Wyjście kierowcy',correction:'Korekta',departure:'Wcześniejsze wyjście',
 pending:'Oczekuje',approved:'Zatwierdzono',rejected:'Odrzucono',bonus:'Premia',tips:'Napiwki',advance:'Zaliczka',payment:'Wypłata',overtime:'Nadgodziny',hourly:'Stawka godzinowa',monthly:'Miesięcznie',
 owner:'Właściciel',waiter:'Kelner',kitchen:'Kuchnia',manager:'Kierownik',driver:'Kierowca',custom:'Własna rola',
 policy:'Ustawienia',shift:'Zmiana',review:'Weryfikacja',rate:'Stawka',entry:'Rozliczenie',profile:'Profil',request:'Wniosek',post:'Ogłoszenie',task:'Zadanie',close:'Zamknięcie',reopen:'Otwarcie',cancel:'Odwołanie',ack:'Potwierdzenie',
 preparing:'W przygotowaniu',ready:'Gotowe',completed:'Zakończone',dispatched:'Wysłane',served:'Podane'
}
const alertText:Record<string,string>={avupdate:'Team availability updated · Schedule → Availability|Zmiana dostępności zespołu · Grafik → Dostępność',avdecision:'Availability reviewed · Schedule → Availability|Rozpatrzono dostępność · Grafik → Dostępność',soon:'Shift starts soon|Wkrótce początek zmiany',late:'Missing clock-in|Brak rozpoczęcia pracy',finish:'Time to clock out?|Koniec zmiany?',again:'Check your clock-out|Sprawdź zakończenie pracy',absent:'Check missing attendance|Sprawdź nieobecność',missing:'Open shift needs review|Sprawdź otwartą zmianę',break:'Check your break|Sprawdź przerwę',expiry:'Check document expiry|Sprawdź ważność dokumentów',decision:'Request updated|Zaktualizowano wniosek',change:'Schedule updated|Zmieniono grafik',publish:'New schedule published|Opublikowano nowy grafik'}
const errors:Record<string,string>={conflict:'Data changed. Refresh and retry.|Dane zmienione. Odśwież i spróbuj ponownie.',gps:'Location uncertain or outside the site. Use the kiosk.|Niepewna lokalizacja lub poza lokalem. Użyj kiosku.',qr:'Scan the latest QR again.|Zeskanuj aktualny kod QR.',locked:'This month is locked.|Ten miesiąc jest zamknięty.',schedule:'No scheduled shift. Send a correction request.|Brak zmiany. Wyślij korektę.',overlap:'Conflicting shift, leave or hours. Reschedule first.|Konflikt godzin lub urlopu. Najpierw zmień grafik.',open:'Resolve open shifts, missing punches and pending reviews first.|Najpierw wyjaśnij braki i otwarte zmiany.',resume:'Finish or review the open break.|Zakończ lub sprawdź przerwę.',self:'A different manager must review this.|Wymagana inna osoba zatwierdzająca.',dst:'Nonexistent or ambiguous Warsaw time.|Nieistniejąca lub niejednoznaczna godzina.',rate:'Missing pay rate.|Brak stawki.',storage:'Could not save. Refresh before retrying.|Błąd zapisu. Najpierw odśwież.'}
Object.assign(errors,{permission:'Only owners and managers can schedule shifts.|Tylko właściciel i kierownik mogą planować zmiany.',planning:'Shift planning is disabled.|Planowanie zmian jest wyłączone.',historical:'Only the owner may change a shift that has started.|Tylko właściciel może zmienić rozpoczętą zmianę.',reason:'Enter a reason for changing historical shifts.|Podaj powód zmiany historycznej.',attendance:'This shift has linked attendance or a confirmed absence. Use attendance corrections instead.|Zmiana ma wpis obecności lub potwierdzoną nieobecność. Użyj korekty obecności.',duration:'End must follow start; maximum shift duration is 24 hours.|Koniec musi być po początku; zmiana do 24 godzin.',shiftmissing:'The shift no longer exists or was cancelled.|Zmiana nie istnieje lub została anulowana.',inactive:'An employee is inactive.|Pracownik jest nieaktywny.',repeatlimit:'Choose a valid repeat end within 366 days.|Wybierz koniec powtarzania w ciągu 366 dni.',emptyrepeat:'No matching dates in the recurrence.|Brak terminów w wybranym zakresie.',batchlimit:'Maximum 500 shifts per operation.|Maksymalnie 500 zmian na operację.',weekstart:'Choose two different Mondays.|Wybierz dwa różne poniedziałki.',emptyweek:'No shifts to copy in the source week.|Brak zmian do skopiowania.',invalid:'Check the entered values and required fields.|Sprawdź wprowadzone dane i wymagane pola.'})
Object.assign(errors,{deadline:'Choose a future deadline before the period starts.|Wybierz przyszły termin przed początkiem okresu.',pending:'Review the pending availability change first.|Najpierw rozpatrz zmianę dostępności.'})
Object.assign(errors,{availability:'Employee availability does not cover this shift.|Dostępność pracownika nie obejmuje tej zmiany.',planconflict:'Published shifts changed since this draft was created. Discard or review the draft before publishing.|Opublikowany grafik zmienił się. Sprawdź lub usuń wersję roboczą.',emptyplan:'No eligible changes to save or publish.|Brak zmian do zapisania lub publikacji.',draftactive:'Publish or discard the current draft first.|Opublikuj lub usuń bieżący szkic.',staffing:'Configure staffing requirements before auto-scheduling.|Najpierw skonfiguruj wymagania kadrowe.'})
export default function Desk({initial}:{initial:Data}){
 const pl=useLocale()==='pl',t=(s:string)=>s.split('|')[pl?1:0]||s.split('|')[0]
 const label=(s:string)=>pl&&labels[s]?labels[s]:({in:'Clock in',out:'Clock out',resume:'End break',pause:'Start break',remote:'Driver clock-out'} as Record<string,string>)[s]||s.replaceAll('_',' ')
 const [d,set]=useState(initial),[tab,go]=useState(initial.enabled&&initial.manager?'overview':'home'),[launch,launchWith]=useState<{panel?:string;modal?:ModalData;date?:string;publish?:boolean}>({}),[busy,wait]=useState(false),[msg,say]=useState(''),[pair,key]=useState('')
 const {me,owner,manager,enabled,people,rows,policy:p,month}=d
 const [qr,scan]=useState(''),[draft,remember]=useState(''),date=local(initial.now).slice(0,10)
 const [type,choose]=useState('correction'),[subject,select]=useState(me)
 const guard=useRef(false)
 useEffect(()=>{
   if(initial.enabled&&initial.policy.planning&&new URLSearchParams(location.search).get('tab')==='schedule')go('schedule')
 },[initial.enabled,initial.policy.planning])
 useEffect(()=>{
   scan(location.hash.slice(1));if(location.hash)history.replaceState(null,'',location.pathname)
   remember(localStorage.getItem(offlineKey+me)||'')
 },[me])
 useEffect(()=>{
   if(!enabled||!['home','team','overview'].includes(tab))return
   let current=true
   const refresh=async()=>{
     if(guard.current||document.hidden||document.activeElement?.matches('input,select,textarea')||document.querySelector('.wf details[open]'))return
     try{
       const next=await loadDesk(month)
       if(current&&!guard.current)set(prev=>prev.revision<=next.revision?next:prev)
     }catch{if(current)say(pl?'Błąd odświeżania':'Refresh failed')}
   }
   const timer=setInterval(refresh,60000)
   document.addEventListener('visibilitychange',refresh)
   return ()=>{current=false;clearInterval(timer);document.removeEventListener('visibilitychange',refresh)}
 },[enabled,tab,month,pl])
 const today=local(d.now).slice(0,10)
 const name=(id:string)=>people.find(u=>u.id===id)?.full_name||'—'
 const all=(k:string)=>rows.filter(r=>r.kind===k)
 const times=all('time'),shifts=all('shift').filter(r=>!r.cancelled),requests=all('request')
 const active=(id:string)=>times.find(r=>r.employee===id&&!r.end)
 const mine=active(me),br=mine?.breaks.at(-1),paused=br&&!br.end
 const stamp=(n:number)=>{const s=local(n);return s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4)+' '+s.slice(11)}
 const cash=(v:number)=>(v/100).toLocaleString(pl?'pl-PL':'en-GB',{minimumFractionDigits:2,maximumFractionDigits:2})+' zł'
 async function run(op:string,x:Input={},form?:HTMLFormElement){
   if(guard.current)return
   guard.current=true;wait(true);say('')
   try{
     if(op==='reload'){set(await loadDesk(x.month||month));return}
     if(['in','out','pause','resume'].includes(op)){
       if(!navigator.onLine){const v=label(op)+' · '+local(Date.now());localStorage.setItem(offlineKey+me,v);remember(v);go('requests');return}
       if(p.gps){
         try{
           const pos=Capacitor.isNativePlatform()?await Location.locate():await new Promise((ok,no)=>navigator.geolocation.getCurrentPosition(v=>ok({lat:v.coords.latitude,lon:v.coords.longitude,accuracy:v.coords.accuracy}),no,{enableHighAccuracy:true,maximumAge:0,timeout:12000}))
           Object.assign(x,pos)
         }catch{say(t(errors.gps));return}
       }
       x.code=qr.trim()
     }
     const res=await change(op,x,d.revision)
     if(res.error){say(t(errors[res.error]||'Check the details and permissions.|Sprawdź dane i uprawnienia.'));return false}
     if(res.key)key(location.origin+'/clock#'+res.key)
     if(op==='revoke')key('')
     if(op==='request'&&draft&&type==='correction'){localStorage.removeItem(offlineKey+me);remember('')}
     form?.reset();scan('');set(await loadDesk(month));say(t('Saved|Zapisano'));return true
   }catch{say(t('Connection lost. Refresh to confirm the result.|Utracono połączenie. Odśwież, aby sprawdzić wynik.'))}
   finally{guard.current=false;wait(false)}
 }
 const input=(key:string,title:string,kind='text',value?:string|number,required=true)=><label>{t(title)}<input name={key} type={kind} defaultValue={value} required={required} step={kind==='number'?'any':undefined} maxLength={500}/></label>
 const who=(key='employee',id?:string)=><label>{t('Employee|Pracownik')}<select required name={key} defaultValue={id||''}><option value="">—</option>{people.filter(u=>u.is_active&&(key!=='target'||u.id!==me)).map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}</select></label>
 const pick=(key:string,opts:string[])=><label>{t('Type|Rodzaj')}<select name={key}>{opts.map(v=><option key={v} value={v}>{label(v)}</option>)}</select></label>
 const form=(op:string,children:ReactNode,extra:Input={},title='Save|Zapisz')=><form onSubmit={e=>{e.preventDefault();const el=e.currentTarget;void run(op,{...Object.fromEntries(new FormData(el)),...extra},el)}}>{children}<button disabled={busy}>{t(title)} <ArrowRight size={15}/></button></form>
 const reason=input('reason','Reason • no medical details|Powód • bez danych medycznych')
 const when=(r?:Input)=><>{input('start','From|Od','datetime-local',r?local(r.start):date+'T10:00')}{input('end','Until|Do','datetime-local',r?local(r.end):date+'T18:00')}</>
 const tabs={overview:'Overview|Przegląd',home:'My shift|Moja zmiana',schedule:'Schedule|Grafik',requests:'Requests|Wnioski',board:'Team board|Tablica',team:'Employees|Pracownicy',money:'Earnings|Wynagrodzenia',settings:'Settings|Ustawienia',audit:'History|Historia'}
 const flags={enabled:'Enable workforce|Włącz czas pracy',planning:'Shift planning|Grafiki',gps:'Check location|Sprawdzaj lokalizację',qr:'Rotating QR|Zmienny kod QR',kiosk:'Tablet clock|Kiosk',unscheduled:'Allow unscheduled starts|Zezwól na pracę poza grafikiem',paid:'Paid breaks|Płatne przerwy',swap:'Shift swaps|Zamiany',driver:'Driver remote requests|Wnioski kierowców',earnings:'Show own earnings|Pokaż własne zarobki',pay:'Pay estimates|Szacunki płac',scheduleEmail:'Email employees when schedules are published|Wysyłaj grafik e-mailem po publikacji',notify:'Push reminders|Powiadomienia',tasks:'Checklists|Listy zadań'}
 const fields={lat:'Latitude|Szerokość',lon:'Longitude|Długość',radius:'Radius (m)|Promień (m)',early:'Early start (min)|Wcześniej (min)',late:'Late alert (min)|Spóźnienie (min)',missed:'Escalation (min)|Eskalacja (min)',breakLimit:'Break reminder (min)|Przerwa (min)',minKitchen:'Min. kitchen|Min. kuchnia',minWaiter:'Min. waiters|Min. kelnerzy',minDriver:'Min. drivers|Min. kierowcy'}
 const pending=[...requests.filter(r=>r.state==='pending'),...times.filter(r=>r.review)]

 return <main className="wf">
 <header><div><small>{p.restaurantName||d.siteLabel} · Europe/Warsaw</small><h1>{t('Workforce|Czas pracy')}</h1></div><button className="sub" disabled={busy} onClick={()=>run('reload')}><RefreshCw size={16}/> {stamp(d.now)}</button></header>
 <nav>{Object.entries(tabs).filter(([id])=>enabled?(!['team','overview'].includes(id)||manager)&&(!['audit','settings'].includes(id)||owner)&&(id!=='money'||d.pay.length)&&(id!=='schedule'||p.planning):id==='home'||owner&&id==='settings').map(([id,title])=><button key={id} aria-pressed={tab===id} onClick={()=>{launchWith({});go(id);say('')}}>{t(title)} {id==='requests'&&pending.length||''}</button>)}</nav>
 {tab!=='schedule'&&(busy||msg)&&<aside role="status" className="wf-notice"><span>{busy?t('Please wait.|Prosze czekac.'):msg}</span>{!busy&&<button type="button" className="sub" onClick={()=>say('')} aria-label={t('Dismiss|Zamknij')}>×</button>}</aside>}
 {!enabled&&<section><h2>{t('Workforce is off|Moduł wyłączony')}</h2>{t('The owner must confirm the site location and attendance rules in Settings.|Właściciel musi potwierdzić lokalizację i zasady w ustawieniach.')}</section>}
 {enabled&&manager&&tab==='overview'&&<Overview data={d} t={t} pl={pl} run={run} busy={busy} navigate={(id,options={})=>{launchWith(options);go(id);say('');window.scrollTo(0,0)}}/>}
 {enabled&&tab==='home'&&<>
 <div className="duo"><section><small>{name(me)}</small><h2><Clock3/> {mine?paused?t('On break|Przerwa'):t('Working|W pracy'):t('Off shift|Poza zmianą')}</h2>
 {mine&&<p>{stamp(mine.start)}</p>}
 {p.gps&&<p>{t('Location is checked only when you tap an attendance button. Coordinates are not saved.|Lokalizację sprawdzamy tylko przy rejestracji czasu pracy. Nie zapisujemy współrzędnych.')}</p>}
 {p.qr&&<label>{t('Scan the tablet QR with your camera or enter its code|Zeskanuj kod QR kiosku aparatem lub wpisz kod')}<input value={qr} onChange={e=>scan(e.target.value)} autoComplete="off"/></label>}
 <div className="line">{(mine?paused?['resume']:['pause','out']:['in']).map(op=><button disabled={busy} key={op} onClick={()=>run(op)}>{label(op)}</button>)}</div>
 <button className="sub" onClick={()=>go('requests')}>{t('Forgot to clock in or out?|Brak wpisu?')}</button>
 </section><section><h2><CalendarDays/>{t('Upcoming shifts|Najbliższe zmiany')}</h2>
 {shifts.filter(r=>r.employee===me&&r.end>d.now).sort((a,b)=>a.start-b.start).slice(0,4).map(r=><p key={r.id}>{stamp(r.start)} – {stamp(r.end)}</p>)}
 {Array.from(new Set(d.alerts)).map(a=><aside key={a}>{t(alertText[a]||label(a))}</aside>)}
 {p.kiosk&&<details><summary>{t('Set kiosk PIN|Ustaw PIN kiosku')}</summary>{form('pin',<label>PIN<input type="password" inputMode="numeric" name="pin" pattern="[0-9]{4}" required autoComplete="new-password"/></label>)}</details>}</section></div>
 <section><h2>{t('My attendance|Moja obecność')}</h2>{times.filter(r=>r.employee===me).sort((a,b)=>b.start-a.start).slice(0,31).map(r=><p key={r.id}>{stamp(r.start)} — {r.end?stamp(r.end):'…'} · {r.breaks.length} {t('breaks|przerw')} {r.review&&label('pending')}</p>)}</section></>}
 {enabled&&tab==='schedule'&&<Schedule launch={launch} data={d} run={run} busy={busy} pl={pl} message={msg} dismiss={()=>say('')}/>}

 {enabled&&tab==='requests'&&<>
 <section><h2>{t('New request|Nowy wniosek')}</h2>
 {draft&&<aside>{t('Offline note only. Verify and submit a correction.|Notatka offline. Sprawdź i wyślij korektę.')} {draft}</aside>}
 <div className="line"><select value={type} onChange={e=>{choose(e.target.value);select(me)}}>{['correction','leave','departure',...(p.swap?['swap']:[]),...(p.driver&&mine&&people.find(u=>u.id===me)?.role==='driver'?['remote']:[])].map(v=><option key={v} value={v}>{label(v)}</option>)}</select>
 {manager&&type==='correction'&&<select value={subject} onChange={e=>select(e.target.value)}>{people.filter(u=>u.is_active).map(u=><option key={u.id} value={u.id}>{u.full_name}</option>)}</select>}</div>
 <div key={type+subject}>{form('request',<>
 {type!=='leave'&&type!=='swap'&&times.some(r=>r.employee===subject&&r.breaks.some((b:Input)=>!b.end))&&input('breakEnd','Actual end of open break|Faktyczny koniec przerwy','datetime-local',undefined,false)}
 {type==='swap'?<><select required name="id">{shifts.filter(r=>r.employee===me&&r.start>d.now).map(r=><option key={r.id} value={r.id}>{stamp(r.start)}</option>)}</select>{who('target')}</>:type!=='remote'&&<>
 {type!=='leave'&&<label>{t('Attendance record|Wpis')}<select name="id"><option value="">{t('Missing shift|Brakująca zmiana')}</option>{times.filter(r=>r.employee===subject).sort((a,b)=>b.start-a.start).map(r=><option key={r.id} value={r.id}>{stamp(r.start)}</option>)}</select></label>}{when()}</>}{reason}</>,{type,employee:subject,...(type==='remote'?{id:mine?.id}:{})},'Submit|Wyślij')}</div></section>
 <section>{manager&&shifts.filter(r=>r.employee!==me&&!r.absent&&r.end<=d.now&&!times.some(v=>v.employee===r.employee&&v.start<r.end&&(v.end??Infinity)>r.start)).map(r=><details key={r.id}><summary>{name(r.employee!)} · {stamp(r.start)} · {t('No attendance|Brak obecności')}</summary>{form('absence',reason,{id:r.id},'Confirm absence|Potwierdź nieobecność')}</details>)}<h2>{t('Review queue|Do weryfikacji')}</h2>{pending.length===0&&'—'}
 {pending.map(r=><article key={r.id}><b>{name(r.employee!)} · {label(r.type||'overtime')}</b><p>{stamp(r.start)} – {stamp(r.end)} {r.target&&' → '+name(r.target)}</p>{r.reason} {r.breakEnd&&stamp(r.breakEnd)}
 {r.target===me&&!r.accepted?<div className="line">{[true,false].map(v=><button key={String(v)} onClick={()=>run('review',{id:r.id,approve:v})}>{v?t('Accept|Przyjmij'):t('Decline|Odrzuć')}</button>)}</div>:manager&&r.employee!==me&&r.by!==me&&r.target!==me&&<>
 {(!r.target||r.accepted)&&form('review',input('note','Review reason|Uzasadnienie'),{id:r.id,approve:true},'Approve|Zatwierdź')}
 {r.kind==='request'&&form('review',input('note','Reason|Powód'),{id:r.id,approve:false},'Reject|Odrzuć')}</>}</article>)}
 {requests.filter(r=>r.state!=='pending').map(r=><p key={r.id}>{name(r.employee!)} · {label(r.type)} · {stamp(r.start)} — {stamp(r.end)} · {label(r.state)} · {r.note}</p>)}</section></>}
 {enabled&&tab==='board'&&<section><h2>{t('Announcements & duties|Ogłoszenia i obowiązki')}</h2>
 {manager&&<>{form('post',input('message','Announcement|Ogłoszenie'),{},'Publish|Opublikuj')}{p.tasks&&form('task',<>{who()}{input('date','Date|Data','date',today)}{input('message','Opening or closing task|Zadanie')}</>,{},'Assign|Przydziel')}</>}
 {rows.filter(r=>r.kind==='post'||p.tasks&&r.kind==='task').sort((a,b)=>b.created-a.created).map(r=><article key={r.id}><small>{r.date} · {r.employee?name(r.employee):label(r.kind)}</small><p>{r.message}</p>
 {all('ack').filter(a=>a.ref===r.id).map(a=><b key={a.id}>✓ {name(a.employee!)} </b>)}
 {(!r.employee||r.employee===me)&&!all('ack').some(a=>a.ref===r.id&&a.employee===me)&&<button onClick={()=>run('ack',{id:r.id})}>{t('Confirm|Potwierdź')}</button>}</article>)}</section>}
 {enabled&&manager&&tab==='team'&&<section><h2><Users/>{t('Team attendance|Obecność zespołu')}</h2>
 {owner&&<Link href="/admin/users">{t('Accounts, permissions & suspension|Konta, uprawnienia i blokady')} →</Link>}
 {people.map(u=>{const a=active(u.id),profile=all('profile').find(r=>r.employee===u.id),events=d.stats?.find(r=>r.id===u.id)?.events??[]
 return <details key={u.id}><summary>{u.full_name} · {label(u.role)} · {!u.is_active?t('Inactive|Nieaktywny'):a?(a.breaks.at(-1)&&!a.breaks.at(-1).end?label('pause'):t('Working|W pracy'))+' '+stamp(a.start):t('Off shift|Poza zmianą')}</summary>
 {owner&&u.is_active&&form('profile',<>{input('position','Position|Stanowisko','text',profile?.position)}{input('joined','Start date|Od','date',profile?.joined)}{input('expiry','Document expiry|Ważność dokumentu','date',profile?.expiry,false)}</>,{employee:u.id})}
 <p>{t('Recorded order actions|Zarejestrowane operacje')} · {month} · {d.stats?events.length:'—'}</p>
 {Array.from(new Set(events)).map(v=><span key={v}>{label(v)} × {events.filter(e=>e===v).length} · </span>)}
 {times.filter(r=>r.employee===u.id&&local(r.start).startsWith(month)).map(r=><p key={r.id}>{stamp(r.start)} — {r.end?stamp(r.end):'…'} · {r.method}</p>)}</details>})}</section>}
 {enabled&&tab==='money'&&<><section><h2>{t('Estimated earnings|Szacowane wynagrodzenie')}</h2>
 <p>{t('Internal estimates only. Closed shifts include hours awaiting review. Overtime premiums are entered separately. Monthly rates are prorated by calendar day.|Szacunki wewnętrzne. Zakończone zmiany obejmują godziny do weryfikacji. Dodatki za nadgodziny wpisz oddzielnie. Stawka miesięczna proporcjonalnie do dni kalendarzowych.')}</p>
 <input type="month" value={month} onChange={e=>e.target.value&&run('reload',{month:e.target.value})}/>
 {owner&&<aside>{t('Labour / paid sales|Koszt pracy / opłacona sprzedaż')} · {d.sales&&!d.pay.some(u=>u.missing)?(d.pay.reduce((n,u)=>n+u.gross,0)/Number(d.sales)).toFixed(1)+'%':'—'}</aside>}
 <button className="sub" onClick={()=>{
 const safe=(s:string)=>'"'+s.replace(/^[\s=+@-]+/,'').replaceAll('"','""')+'"'
 const lines=[t('Employee;Hours;Estimated PLN;Paid PLN;Balance PLN|Pracownik;Godziny;Szacunek PLN;Wypłacono PLN;Saldo PLN'),...d.pay.map(u=>[safe(name(u.id)),u.hours.toFixed(2),u.missing?'':(u.gross/100).toFixed(2),(u.paid/100).toFixed(2),u.missing?'':(u.balance/100).toFixed(2)].join(';'))]
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));a.download='team-'+month+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)
 }}>CSV · {month}</button>
 {d.pay.map(u=><article key={u.id}><strong>{name(u.id)} · {u.hours.toFixed(2)} h · {u.missing?t(errors.rate):cash(u.gross)}</strong>
 <p>{t('Paid|Wypłacono')} {cash(u.paid)} · {t('Balance|Saldo')} {u.missing?'—':cash(u.balance)}</p>
 {rows.filter(r=>r.employee===u.id&&(r.kind==='rate'||r.kind==='entry'&&r.month===month)).map(r=><small key={r.id}>{r.start?local(r.start).slice(0,10):month} · {label(r.unit)} · {cash(r.amount)} {r.reason}</small>)}</article>)}</section>
 {owner&&<section><h2>{t('Rates & adjustments|Stawki i rozliczenia')}</h2>
 {form('rate',<>{who()}{pick('unit',['hourly','monthly'])}{input('amount','PLN','number')}{input('date','Effective from|Od','date',today)}</>)}
 {form('entry',<>{who()}{pick('unit',['advance','payment','tips','bonus','overtime'])}{input('amount','PLN','number')}{reason}</>,{month},'Record|Zaksięguj')}
 {all('period').some(r=>r.month===month&&r.locked)?form('reopen',reason,{month},'Reopen month|Otwórz miesiąc'):form('close',reason,{month},'Lock month|Zamknij miesiąc')}</section>}</>}
 {tab==='settings'&&owner&&<section key={d.revision}><h2>{t('Attendance policy|Zasady obecności')}</h2>
 <p>{t('Confirm coordinates, employment terms and staff privacy arrangements before enabling. Keep GPS and QR on together for stronger verification.|Przed włączeniem potwierdź współrzędne, warunki zatrudnienia i zasady prywatności. Używaj GPS i QR razem.')}</p>
 <button className="sub" onClick={e=>{
 const form=e.currentTarget.nextElementSibling as HTMLFormElement
 navigator.geolocation.getCurrentPosition(v=>{
  if(v.coords.accuracy>75){say(t(errors.gps));return}
  ;(form.elements.namedItem('lat') as HTMLInputElement).value=String(v.coords.latitude)
  ;(form.elements.namedItem('lon') as HTMLInputElement).value=String(v.coords.longitude)
 },()=>say(t(errors.gps)),{enableHighAccuracy:true,timeout:12000})
 }}>{t('Use this location • only while at the restaurant|Użyj lokalizacji • tylko w restauracji')}</button>
 <form onSubmit={e=>{e.preventDefault();const fd=new FormData(e.currentTarget);void run('policy',{...Object.fromEntries(fd),...Object.fromEntries(Object.keys(flags).map(k=>[k,fd.has(k)]))})}}>
 {Object.entries(fields).map(([k,v])=><div key={k}>{input(k,v,'number',p[k as keyof typeof fields])}</div>)}
 {Object.entries(flags).map(([k,v])=><label className="check" key={k}><input type="checkbox" name={k} defaultChecked={p[k as keyof typeof flags]}/>{t(v)}</label>)}
 <button disabled={busy}>{t('Save settings|Zapisz ustawienia')}</button></form>
 {enabled&&p.kiosk&&<><h2>{t('Shared clock|Kiosk')}</h2><p>{t('Open the one-time link in a separate signed-out tablet browser within 5 minutes. Pairing replaces the old device.|Otwórz jednorazowy link w wylogowanej przeglądarce tabletu w ciągu 5 minut. Parowanie zastępuje stare urządzenie.')}</p>
 <div className="line"><button onClick={()=>run('pair')}>{t('Pair tablet|Połącz tablet')}</button><button className="sub" onClick={()=>run('revoke')}>{t('Disconnect|Odłącz')}</button></div>{pair&&<code>{pair}</code>}</>}</section>}
 {tab==='audit'&&owner&&<section><h2>{t('Last 100 changes|Ostatnie 100 zmian')}</h2>{d.audit.map(a=><details key={a.revision}><summary>#{a.revision} · {stamp(Date.parse(a.created_at))} · {name(a.actor)} · {label(a.operation)}</summary>{a.shiftChanges.map((r,i)=><div key={i}><p>{name(r.employee)} · {stamp(r.start)} – {stamp(r.end)} {r.cancelled&&t('Cancelled|Anulowano')}</p>{r.previousStart&&<small>{t('Before|Poprzednio')}: {name(r.previousEmployee)} · {stamp(r.previousStart)} – {stamp(r.previousEnd)}</small>}{r.reason&&<p>{t('Reason|Powód')}: {r.reason}</p>}</div>)}</details>)}</section>}
 </main>
}
