'use client'
import {useEffect,useState,type ReactNode} from 'react'
import Link from 'next/link'
import {Activity,ArrowUpRight,CalendarRange,ChevronRight,Settings2,Plus,Users} from 'lucide-react'
import {workforceOverview,shiftCandidates} from './actions'
import {Dialog,local,monday,nextMonth,add,time,display,roleNames,type Data,type Run,type ModalData,type Translate} from './planner-common'
import './overview.css'

type Report=Awaited<ReturnType<typeof workforceOverview>>
type Launch={panel?:string;modal?:ModalData;date?:string;publish?:boolean}
type Props={data:Data;t:Translate;pl:boolean;busy:boolean;run:Run;navigate:(id:string,options?:Launch)=>void}
type Gap={role:string;start:number;end:number}
const states:Record<string,string>={working:'Working|Pracuje',break:'On break|Przerwa',finished:'Finished|Zakończono',late:'Late|Spóźnienie',absent:'Missing|Brak obecności',due:'Due now|Teraz',upcoming:'Upcoming|Wkrótce'}
const ratio=(a:number,b:number)=>b?(100*a/b).toFixed(1)+'%':'—'
const h=(n:number)=>Math.floor(Math.round(n*60)/60)+'h '+String(Math.round(n*60)%60).padStart(2,'0')+'m'
const day=(n:number)=>local(n).slice(0,10)
const fmt=(n:number)=>display(day(n))+' · '+time(n)
const sum=(values:number[])=>values.reduce((a,b)=>a+b,0)
function Table({heads,children}:{heads:string[];children:ReactNode}){
 return <div className="oi-scroll" tabIndex={0}><table><thead><tr>{heads.map(v=><th key={v}>{v}</th>)}</tr></thead><tbody>{children}</tbody></table></div>
}
export default function Overview({data,t,pl,busy,run,navigate}:Props){
 const {owner,policy:p,rows,people}=data,today=day(data.now),month=today.slice(0,7)+'-01'
 const [range,setRange]=useState(3),[custom,setCustom]=useState([month,today])
 const [from,to]=[[today,today],[add(today,-1),add(today,-1)],[monday(today),today],[month,today],custom][range]
 const [value,setValue]=useState<Report>(),[failed,fail]=useState(false),[person,open]=useState(''),[settings,configure]=useState(false)
 const [gap,find]=useState<Gap>(),[options,choose]=useState<Awaited<ReturnType<typeof shiftCandidates>>>(),[problem,warn]=useState(false)
 const [chart,show]=useState('hours'),[index,inspect]=useState(-1)
 const [teamPeriod,setTeamPeriod]=useState('month'),[teamMonth,setTeamMonth]=useState(''),[dates,setDates]=useState([month,today])
 const [teamValue,saveTeam]=useState<Report>(),[teamError,setTeamError]=useState(false),[invalid,setInvalid]=useState(false)
 const [query,search]=useState(''),[department,filterRole]=useState(''),[inTable,source]=useState(false)
 const first=teamMonth||month
 const [teamFrom,teamTo]=teamPeriod==='custom'?dates:teamPeriod==='month'?[first,first===month?today:add(nextMonth(first,1),-1)]:
   teamPeriod==='week'?[monday(today),today]:teamPeriod==='yesterday'?[add(today,-1),add(today,-1)]:[today,today]
 const shared=teamFrom===from&&teamTo===to
 useEffect(()=>{
   setTeamError(false)
   if(shared)return
   let active=true
   workforceOverview(teamFrom,teamTo).then(result=>{if(active)saveTeam(result)}).catch(()=>{if(active)setTeamError(true)})
   return ()=>{active=false}
 },[shared,teamFrom,teamTo,data.now])
 const name=(id:string)=>people.find(u=>u.id===id)?.full_name??'—',role=(s:string)=>t(roleNames[s]??s)
 const cash=(v:number|null)=>v==null?'—':(v/100).toLocaleString(pl?'pl-PL':'en-GB',{style:'currency',currency:'PLN'})
 const money=owner&&p.pay
 const plan=(v:Launch={})=>navigate('schedule',v)
 useEffect(()=>{
   let active=true
   fail(false)
   workforceOverview(from,to).then(v=>{if(active)setValue(v)}).catch(()=>{if(active)fail(true)})
   return ()=>{active=false}
 },[from,to,data.now])
 useEffect(()=>{
   if(!gap)return
   let active=true
   warn(false);choose(undefined)
   shiftCandidates(local(gap.start),local(gap.end),gap.role).then(v=>{if(active)choose(v.filter(o=>!value?.live.some(l=>l.id===o.id&&l.clock&&!l.finish&&gap.start<value.now+60000)))}).catch(()=>{if(active)warn(true)})
   return ()=>{active=false}
 },[gap,value])
 const r=value?.from===from&&value.to===to?value:undefined
 const rangeControl=<div className="oi-filter">
  <select aria-label={t('Reporting period|Okres raportu')} value={range} onChange={e=>{setRange(+e.target.value);inspect(-1)}}>
  {['Today|Dzisiaj','Yesterday|Wczoraj','This week|Ten tydzień','This month|Ten miesiąc','Custom dates|Własny okres'].map((l,i)=><option key={i} value={i}>{t(l)}</option>)}</select>
  {range===4&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);setCustom([String(f.get('a')),String(f.get('b'))]);inspect(-1)}}>
   <label>{t('From|Od')}<input type="date" name="a" defaultValue={from} max={today} required/></label>
   <label>{t('Through|Do')}<input type="date" name="b" defaultValue={to} max={today} required/></label>
   <button>{t('Apply|Zastosuj')}</button></form>}
 </div>
 if(!r||failed)return <section className="oi">{rangeControl}<p role="status">{failed?t('Could not load. Select up to 93 days ending today or earlier, then refresh.|Wybierz do 93 dni do dzisiaj i odśwież.'):t('Loading overview…|Wczytywanie…')}</p><button className="sub" onClick={()=>run('reload',{})}>{t('Refresh|Odśwież')}</button></section>
 const {live,team,selected,series}=r
 const count=(test:(l:Report['live'][number])=>boolean)=>new Set(live.filter(test).map(l=>l.id)).size
 const shift=(l:Report['live'][number])=>l.start&&l.end?time(l.start)+'–'+time(l.end)+(day(l.end)!==day(l.start)?' +1':''):t('Unscheduled|Poza grafikiem')
 const metrics:[string,string|number,string?][]=[
  ['Scheduled|W grafiku',count(l=>!!l.start)],['Working|Pracują',count(l=>l.state==='working'),'good'],['On break|Przerwa',count(l=>l.state==='break')],
  ['Late|Spóźnienia',count(l=>l.late||l.state==='late'),'warn'],['Missing|Nieobecni',count(l=>l.state==='absent'),'warn'],
  ['Past shift end|Po zmianie',h(r.today.extra)]]
 if(money)metrics.push(['Labour today|Koszt dzisiaj',cash(r.today.cost)])
 const alerts:{text:string;action:()=>void}[]=[]
 const addAlert=(text:string,action:()=>void)=>alerts.push({text,action})
 const pending=rows.filter(v=>v.kind==='request'&&v.state==='pending'||v.kind==='time'&&v.review).length
 if(pending)addAlert(pending+' · '+t('Requests and attendance to review|Wnioski i obecność do sprawdzenia'),()=>navigate('requests'))
 for(const l of live){
   if(['absent','late'].includes(l.state))addAlert(name(l.id)+' · '+t(states[l.state])+' · '+shift(l),()=>open(l.id))
   if(l.clock&&!l.finish&&l.end&&r.now>l.end)addAlert(name(l.id)+' · '+t('Still clocked in|Nadal w pracy')+' +'+h((r.now-l.end)/3600000),()=>open(l.id))
 }
 const replace=(s:Gap)=>find({...s,start:Math.max(s.start,Math.ceil(r.now/60000)*60000)})
 if(p.planning){
   for(const d of r.departments)if(d.required>d.working)addAlert(role(d.role)+' · '+t('Short by|Brakuje')+' '+(d.required-d.working),()=>replace({...d,start:r.now}))
   for(const g of r.outlook[0].gaps)addAlert(role(g.role)+' · '+fmt(g.start)+'–'+time(g.end)+' · −'+g.missing,()=>replace(g))
   const unconfirmed=new Set(rows.filter(v=>v.kind==='plan_notice'&&!v.confirmed&&v.created>=r.now-7*86400000).map(v=>v.employee))
   const missing=people.filter(u=>u.is_active&&!rows.some(v=>v.kind==='availability'&&!v.disabled&&v.employee===u.id&&(!v.date||v.date>=add(monday(today),7)&&v.date<=add(monday(today),13))))
   if(unconfirmed.size)addAlert(t('Unconfirmed schedules · last 7 days|Niepotwierdzone grafiki · 7 dni')+' · '+Array.from(unconfirmed,id=>name(id!)).join(', '),()=>plan())
   if(missing.length)addAlert(t('No availability for next week|Brak dostępności na kolejny tydzień')+' · '+missing.map(u=>u.full_name).join(', '),()=>plan({panel:'availability'}))
   for(const [kind,panel,label] of [['av_change','availability','Availability requests|Wnioski o dostępność'],['open_claim','open','Open shift requests|Zgłoszenia na zmiany']]){
     const n=rows.filter(v=>v.kind===kind&&v.state==='pending').length
     if(n)addAlert(n+' · '+t(label),()=>plan({panel}))
   }
 }
 if(money&&r.today.sales&&r.today.cost!==null&&100*r.today.cost/r.today.sales>p.labourTarget)addAlert(t('Today’s labour exceeds target|Koszty pracy powyżej celu')+' · '+ratio(r.today.cost,r.today.sales),()=>navigate('money'))
 const draft=rows.find(v=>v.kind==='plan_draft')?.changes?.length
 const chartNames:Record<string,string>={hours:'Planned / worked hours|Godziny planowane / pracy',attendance:'Attendance %|Frekwencja %',extra:'Hours past shift end|Godziny po zmianie',orders:'Orders by hour|Zamówienia wg godziny',staff:'Scheduled / attended shifts|Zmiany planowane / z obecnością',...(money?{sales:'Sales / labour · PLN|Sprzedaż / praca · PLN',cost:'Labour by department · PLN|Praca wg działu · PLN'}:{})}
 const bars:{label:string;a:number|null;b?:number|null}[]=chart==='orders'?r.hours.map((a,i)=>({label:i+':00',a:r.ordersReady?a:null})):chart==='cost'?r.departments.map(d=>{
   const members=team.filter(u=>u.role===d.role)
   return {label:role(d.role),a:members.some(u=>u.cost===null)?null:sum(members.map(u=>u.cost!))/100}
 }):series.map(d=>({label:display(d.date).slice(0,5),...(
   chart==='sales'?{a:d.sales===null?null:d.sales/100,b:d.cost===null?null:d.cost/100}:chart==='attendance'?{a:d.due?100*d.present/d.due:null}:chart==='extra'?{a:d.extra}:chart==='staff'?{a:d.scheduled,b:d.present}:{a:d.planned,b:d.worked})}))
 const max=Math.max(1,...bars.flatMap(v=>[v.a??0,v.b??0]))
 const focus=bars[index]??(chart==='orders'?bars.find(b=>b.a===Math.max(...r.hours)):bars.at(-1))
 const explain=(v:typeof bars[number])=>v.label+' · '+(v.a?.toFixed(2)??'—')+(v.b!==undefined?' / '+(v.b?.toFixed(2)??'—'):'')
 const teamReport=shared?r:!teamError&&teamValue?.from===teamFrom&&teamValue.to===teamTo?teamValue:undefined
 const filtered=(teamReport?.team??[]).filter(u=>(!department||department===u.role)&&name(u.id).toLowerCase().includes(query.trim().toLowerCase()))
 const profile=(inTable?teamReport?.team:team)?.find(u=>u.id===person)
 const detailFrom=inTable?teamFrom:from,detailTo=inTable?teamTo:to
 const current=rows.filter(v=>v.kind==='time'&&v.employee===person&&day(v.start)<=detailTo&&day((v.end??r.now)-1)>=detailFrom)
 const payroll=()=>{const csv=[['Employee','Hours','Base PLN','Past shift hours'],...filtered.map(u=>[name(u.id),u.worked.toFixed(2),u.cost==null?'':(u.cost/100).toFixed(2),u.extra.toFixed(2)])].map(line=>line.map(v=>'"'+v.replace(/^[\s=+@-]+/,'').replaceAll('"','""')+'"').join(';')).join('\r\n')
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+csv],{type:'text/csv;charset=utf-8'}));a.download='labour-'+teamFrom+'-'+teamTo+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000)}
 return <div className="oi">
 <section className="oi-hero"><header><div><small><i/> {t('LIVE OPERATIONS|NA ŻYWO')} · {fmt(r.now)}</small><h2>{t('Today at a glance|Dzisiaj')}</h2></div>
 <div className="oi-tools">{owner&&<button className="sub" onClick={()=>{warn(false);configure(true)}}><Settings2 size={16}/>{t('Preferences|Preferencje')}</button>}
 {p.planning&&<button onClick={()=>plan({modal:{date:today}})}><Plus size={16}/>{t('Create shift|Dodaj zmianę')}</button>}</div></header>
 <div className="oi-metrics">{metrics.map(([label,n,tone])=><div key={label}><small>{t(label)}</small><strong className={n?tone:''}>{n}</strong></div>)}</div>
 <div className="oi-tools">
 {p.planning&&<><button className="sub" onClick={()=>replace({role:'kitchen',start:r.now,end:r.now+2*3600000})}>{t('Find replacement|Znajdź zastępstwo')}</button>
 <button className="sub" onClick={()=>plan({publish:!!draft})}>{draft?t('Publish schedule|Opublikuj grafik'):t('Plan schedule|Planuj grafik')}</button>
 <button className="sub" onClick={()=>plan({panel:'availability'})}>{t('Availability|Dostępność')}</button></>}
 <button className="sub" onClick={()=>navigate('requests')}>{t('Review requests|Wnioski')} · {pending}</button>
 <button className="sub" onClick={()=>navigate('team')}>{t('Attendance|Obecność')}</button>
 {owner&&<Link href="/admin/users">{t('Add employee|Dodaj pracownika')} <ArrowUpRight size={14}/></Link>}</div></section>
 <div className="oi-pair"><section><h2><Activity/>{t('Action centre|Do sprawdzenia')} · {alerts.length}</h2>
 <div className="oi-alerts">{alerts.map((a,i)=><button key={i} onClick={a.action}>{a.text}<ChevronRight size={16}/></button>)}</div>
 {!alerts.length&&<p>{t('Nothing awaiting review.|Brak spraw do sprawdzenia.')}</p>}
 {p.planning&&r.outlook[0].required!==null&&!r.outlook[0].gaps.length&&<p className="good">{t('Tomorrow’s configured shifts are covered.|Jutrzejsza obsada spełnia ustawione wymagania.')}</p>}</section>
 <section><h2>{t('Staffing now|Obecna obsada')}</h2>
 <Table heads={['Department|Dział','Need|Minimum','Working|Pracuje','Gap|Braki'].map(t)}>{r.departments.map(v=><tr key={v.role}><th>{role(v.role)}</th><td>{v.required}</td><td>{v.working}</td><td>{v.required>v.working&&p.planning?<button className="sub" onClick={()=>replace({...v,start:r.now})}>−{v.required-v.working} ↗</button>:Math.max(0,v.required-v.working)}</td></tr>)}</Table>
 <small>{t('Uses coverage windows, then department minimums or scheduled staff.|Według reguł obsady, minimum działu lub grafiku.')}</small></section></div>
 <section><h2><Users/>{t('Live employee status|Status pracowników')}</h2>
 <Table heads={['Employee|Pracownik','Department|Dział','Shift|Zmiana','In / out|Wejście / wyjście','Status'].map(t)}>{live.map((l,i)=><tr key={i}><th><button onClick={()=>open(l.id)}>{name(l.id)} ↗</button></th><td>{role(l.role)}</td><td>{shift(l)}</td><td>{l.clock?time(l.clock):'—'} / {l.finish?time(l.finish):'—'}</td><td><span className={'oi-tag '+l.state}>{t(states[l.state])}</span>{l.late&&' · '+t(states.late)}</td></tr>)}</Table>
 {!live.length&&<p>{t('No shifts or open time records today.|Brak zmian i otwartych rejestracji.')}</p>}
 <small>{t('Missing indicates an unrecorded arrival or marked absence. Verify before payroll.|Sprawdź brak rejestracji lub oznaczoną nieobecność przed rozliczeniem.')}</small></section>
 <header><div><h2>{t('Performance|Wyniki')}</h2><small>{display(from)} – {display(to)}</small></div>{rangeControl}</header>
 {(!r.ordersReady||!r.eventsReady)&&<aside>{t('Some order data is unavailable. A dash indicates missing data.|Część danych zamówień niedostępna. Kreska oznacza brak danych.')}</aside>}
 {money&&<section><header><h2>{t('Sales & labour|Sprzedaż i koszty pracy')}</h2><button className="sub" onClick={()=>navigate('money')}>{t('Payroll & adjustments|Rozliczenia')} ↗</button></header>
 <Table heads={['Metric|Wskaźnik','Today|Dzisiaj','Month to date|Od początku miesiąca','Selected|Wybrany okres'].map(t)}>
 {['Paid sales|Opłacona sprzedaż','Scheduled base pay|Planowany koszt','Clocked base pay|Koszt wg obecności','Labour / sales|Praca / sprzedaż','Sales per paid hour|Sprzedaż na godzinę','Past shift end|Po zmianie','Extra time base cost|Koszt dodatkowych godzin','Sales less base pay|Sprzedaż minus płaca podstawowa'].map((l,i)=><tr key={l}><th>{t(l)}</th>{[r.today,r.month,selected].map((v,j)=><td key={j} className={i===3&&v.sales&&v.cost!==null&&100*v.cost/v.sales>p.labourTarget?'warn':''}>{[cash(v.sales),cash(v.plannedCost),cash(v.cost),v.cost===null?'—':ratio(v.cost,v.sales??0),cash(v.worked&&v.sales!==null?v.sales/v.worked:null),h(v.extra),cash(v.extraCost),cash(v.sales!==null&&v.cost!==null?v.sales-v.cost:null)][i]}</td>)}</tr>)}
 </Table>
 {selected.sales!==null&&selected.sales>0&&selected.cost!==null&&selected.cost*100>p.labourTarget*selected.sales&&<aside>{t('Above labour target|Przekroczony cel')} · {p.labourTarget}%</aside>}
 {(selected.cost===null||selected.plannedCost===null)&&<aside>{t('Missing rates. Add rates in Earnings to complete the estimates.|Uzupełnij stawki w Wynagrodzeniach.')}</aside>}
 <p>{t('Monthly overtime premiums entered separately|Oddzielne dodatki za nadgodziny w miesiącu')} · {cash(r.premiums)}</p>
 <small>{t('Estimates include open clocks, unpaid break deductions and daily salary allocation. Extra time counts linked hours after shift end. Excludes premiums, taxes and other expenses. Sales less pay is not net profit.|Szacunki obejmują otwarte rejestracje, odjęte przerwy bezpłatne i dzienną część pensji. Dodatkowy czas po zmianie bez dodatków, podatków i innych kosztów. Różnica nie jest zyskiem netto.')}</small></section>}
 <section><header><h2>{t('Trends|Trendy')}</h2><select aria-label={t('Chart|Wykres')} value={chart} onChange={e=>{show(e.target.value);inspect(-1)}}>{Object.entries(chartNames).map(([k,v])=><option key={k} value={k}>{t(v)}</option>)}</select></header>
 <p className="oi-key">{t(chartNames[chart]).split(' / ').map(s=><span key={s}>{s}</span>)} <strong aria-live="polite">{focus&&explain(focus)}</strong></p>
 <div className="oi-chart">{bars.map((v,i)=><button key={i} title={explain(v)} aria-label={explain(v)} aria-pressed={focus===v} onFocus={()=>inspect(i)} onClick={()=>inspect(i)} onPointerEnter={()=>inspect(i)}>
 <span>{[v.a,v.b].map((n,j)=>n!=null&&<i key={j} style={{height:100*n/max+'%'}}/>)}</span><small>{v.label}</small></button>)}</div>
 {r.ordersReady&&Math.max(...r.hours)>0&&<p>{t('Peak order hour|Szczyt zamówień')} · {r.hours.indexOf(Math.max(...r.hours))}:00 · {Math.max(...r.hours)} {t('orders|zamówień')}</p>}</section>
 <section><header><div><h2>{t('Team performance|Wyniki zespołu')}</h2>
 <small>{display(teamFrom)} – {display(teamTo)}</small></div>
 {money&&<button className="sub" disabled={!filtered.length} onClick={payroll}>{t('Export base pay|Eksport płac podstawowych')} · CSV</button>}</header>
 <div className="line">
 <label>{t('Team period|Okres zespołu')}<select value={teamPeriod} onChange={e=>{setTeamPeriod(e.target.value);setTeamMonth('');setInvalid(false)}}>
 {Object.entries({today:'Today|Dzisiaj',yesterday:'Yesterday|Wczoraj',week:'This week|Ten tydzień',month:'Month|Miesiąc',custom:'Custom dates|Własny okres'}).map(([v,l])=><option key={v} value={v}>{t(l)}</option>)}
 </select></label>
 {teamPeriod==='month'&&<div className="oi-tools" style={{flexBasis:245}}>
 <button className="sub" aria-label={t('Previous month|Poprzedni miesiąc')} onClick={()=>setTeamMonth(nextMonth(first,-1))}>‹</button>
 <label style={{flex:1,minWidth:130}}>{t('Month|Miesiąc')}<input type="month" value={first.slice(0,7)} max={month.slice(0,7)} onChange={e=>{if(e.target.value&&e.target.validity.valid)setTeamMonth(e.target.value+'-01')}}/></label>
 <button className="sub" aria-label={t('Next month|Następny miesiąc')} disabled={first>=month} onClick={()=>setTeamMonth(nextMonth(first,1))}>›</button>
 </div>}
 <label>{t('Department|Dział')}<select value={department} onChange={e=>filterRole(e.target.value)}><option value="">{t('All departments|Wszystkie działy')}</option>{r.departments.map(d=><option key={d.role} value={d.role}>{role(d.role)}</option>)}</select></label>
 <label>{t('Employee|Pracownik')}<input type="search" placeholder={t('Search by name|Szukaj po nazwisku')} value={query} onChange={e=>search(e.target.value)}/></label>
 </div>
 {teamPeriod==='custom'&&<form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget),a=String(f.get('a')),b=String(f.get('b'))
 if(a>b||b>today||a<add(b,-92)){setInvalid(true);return}
 setInvalid(false);setDates([a,b])}}>
 <label>{t('From|Od')}<input type="date" name="a" defaultValue={dates[0]} max={today} required/></label>
 <label>{t('Through|Do')}<input type="date" name="b" defaultValue={dates[1]} max={today} required/></label>
 <button>{t('Apply dates|Zastosuj daty')}</button></form>}
 {invalid&&<p role="alert">{t('Select up to 93 days in chronological order.|Wybierz do 93 dni w kolejności chronologicznej.')}</p>}
 {!teamReport?<p role="status">{teamError?t('Could not load team data. Refresh to retry.|Nie udało się pobrać danych. Odśwież stronę.'):t('Loading team data…|Wczytywanie danych…')}</p>:!filtered.length?<p>{t('No matching employees.|Brak pasujących pracowników.')}</p>:<>
 {(!teamReport.ordersReady||!teamReport.eventsReady)&&<p>{t('Some order details are unavailable.|Brak części danych zamówień.')}</p>}
 <Table heads={['Employee|Pracownik','Attendance|Obecność','On time|Punktualnie','Avg late|Śr. spóźnienie','Missing|Nieobecni','Planned|Plan','Worked|Praca','Breaks|Przerwy','Extra|Dodatkowo','Orders|Zamówienia','Deliveries|Dostawy'].map(t)}>
 {filtered.map(u=><tr key={u.id}><th><button onClick={()=>{source(true);open(u.id)}}>{name(u.id)} ↗</button></th><td>{ratio(u.present,u.due)}</td><td>{ratio(u.present-u.late,u.present)}</td><td>{u.late?Math.round(u.delay)+' min':'—'}</td><td>{u.due-u.present}</td><td>{h(u.planned)}</td><td>{h(u.worked)}</td><td>{h(u.breaks)}</td><td>{h(u.extra)}</td><td>{u.orders??'—'}</td><td>{u.deliveries??'—'}</td></tr>)}</Table>
 <small>{t('Orders count unique orders with recorded status changes by each person. Deliveries count completed orders assigned to the driver.|Unikalne zamówienia ze zmianą statusu przez pracownika oraz ukończone dostawy przypisane kierowcy.')}</small></>}</section>
 {p.planning&&<section><header><h2><CalendarRange/>{t('Next seven days|Kolejne siedem dni')}</h2><button className="sub" onClick={()=>plan({panel:'staffing'})}>{t('Coverage rules|Reguły obsady')}</button></header>
 <Table heads={['Date|Data',...(owner?['Expected sales|Prognoza sprzedaży']:[]),'Required|Wymagane','Scheduled|W grafiku','Coverage|Obsada'].map(t)}>
 {r.outlook.map(d=><tr key={d.date}><th><button onClick={()=>plan({date:d.date})}>{display(d.date)} ↗</button></th>{owner&&<td>{cash(d.sales)} <small>({d.samples}/8)</small></td>}<td>{d.required??'—'}</td><td>{d.scheduled}</td><td>{d.gaps.length?d.gaps.map((g,i)=><button className="sub" key={i} onClick={()=>replace(g)}>{role(g.role)} · {time(g.start)}–{time(g.end)} · −{g.missing} ↗</button>):d.required===null?t('Set coverage|Ustaw obsadę'):t('Covered|Obsada pełna')}</td></tr>)}</Table>
 <small>{owner&&t('Sales average at least four trading days with paid sales from the last eight matching weekdays. |Średnia z minimum czterech dni z opłaconą sprzedażą z ośmiu takich samych dni tygodnia. ')}{t('Required sums department peaks. Scheduled counts distinct people. Coverage checks each time window.|Wymagana liczba to suma szczytów działów. Grafik liczy osoby. Obsada uwzględnia przedziały czasowe.')}</small></section>}
 {settings&&owner&&<Dialog close={()=>configure(false)} title={t('Restaurant preferences|Preferencje restauracji')} t={t}><form onSubmit={async e=>{e.preventDefault();if(await run('overview',Object.fromEntries(new FormData(e.currentTarget))))configure(false);else warn(true)}}>
 <label>{t('Restaurant name|Nazwa restauracji')}<input name="restaurantName" required maxLength={80} defaultValue={p.restaurantName||data.siteLabel}/></label>
 <label>{t('Labour target %|Cel kosztów pracy %')}<input type="number" step=".1" min=".1" max="100" required name="labourTarget" defaultValue={p.labourTarget}/></label>
 <button disabled={busy}>{t('Save|Zapisz')}</button></form>{problem&&<p>{t('Unable to save. Refresh and retry.|Odśwież i spróbuj ponownie.')}</p>}</Dialog>}
 {profile&&<Dialog title={name(person)} close={()=>{source(false);open('')}} t={t}><p>{role(profile.role)} · {display(detailFrom)} – {display(detailTo)}</p>
 <h2>{h(profile.worked)} / {h(profile.planned)}</h2><p>{t('Attendance|Obecność')} · {ratio(profile.present,profile.due)} · {t('Breaks|Przerwy')} {h(profile.breaks)}</p>
 {live.filter(l=>l.id===person).map((l,i)=><article key={i}>{t('Today|Dzisiaj')} · {shift(l)} · {t(states[l.state])}</article>)}
 {rows.filter(v=>v.employee===person&&v.kind==='shift'&&!v.cancelled&&day(v.end-1)>=detailFrom&&day(v.start)<=detailTo).map(v=><p key={v.id}>{t('Shift|Zmiana')} · {fmt(v.start)} – {time(v.end)}</p>)}
 {current.map(v=><p key={v.id}>{t('Clock|Rejestracja')} · {fmt(v.start)} – {v.end?fmt(v.end):'…'}</p>)}
 <button onClick={()=>navigate('team')}>{t('Review attendance|Sprawdź obecność')}</button></Dialog>}
 {gap&&<Dialog title={t('Find replacement|Znajdź zastępstwo')} t={t} close={()=>find(undefined)}>
 <form onSubmit={e=>{e.preventDefault();const f=new FormData(e.currentTarget);find({...gap,role:String(f.get('role'))})}}>
 <label>{t('Department|Dział')}<select name="role" defaultValue={gap.role}>{r.departments.map(v=><option key={v.role} value={v.role}>{role(v.role)}</option>)}</select></label>
 <button>{t('Search|Szukaj')}</button></form>
 <p>{role(gap.role)} · {fmt(gap.start)} – {fmt(gap.end)}</p>
 <small>{t('Includes people without submitted hours. Verify availability before publishing.|Uwzględnia osoby bez zgłoszenia. Potwierdź dostępność przed publikacją.')}</small>
 {problem?<p>{t('Check the shift times.|Sprawdź godziny.')}</p>:!options?<p>…</p>:!options.length?<p>{t('No matching staff.|Brak pasujących pracowników.')}</p>:options.map(o=><article key={o.id}><button className="sub" onClick={()=>plan({date:day(gap.start),modal:{date:day(gap.start),employee:o.id,from:local(gap.start),to:local(gap.end)}})}>{name(o.id)} {o.shortRest?t('· Short rest|· Krótki odpoczynek'):''} ↗</button></article>)}
 <button onClick={()=>plan({modal:{date:day(gap.start),from:local(gap.start),to:local(gap.end)}})}>{t('Edit hours in planner|Edytuj godziny w grafiku')}</button></Dialog>}
 </div>
}
