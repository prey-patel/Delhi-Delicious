'use client'
import {useState} from 'react'
import {ChevronLeft,ChevronRight} from 'lucide-react'
import {add,local,monday,display,nextMonth,weekdays,roleNames,type Data,type Row,type Translate,type Run} from './planner-common'

export function availabilityIndex(rows:Row[]){
 const values=new Map<string,Row>()
 for(const r of rows)if(r.kind==='availability'&&!r.disabled)values.set(r.employee+'/'+(r.date??r.weekday),r)
 return (id:string,date:string)=>values.get(id+'/'+date)??values.get(id+'/'+((new Date(date+'T12:00Z').getUTCDay()+6)%7))
}

export function AvailabilityBadge({rule:r,t}:{rule?:Row;t:Translate}){
 const label=!r?t('Not submitted|Brak zgłoszenia'):!r.available?t('Unavailable|Niedostępny'):r.preferred?t('Preferred|Preferowany'):t('Available|Dostępny')
 const color=!r?'#635e57':!r.available?'#9b2932':r.preferred?'#885105':'#146344'
 const background=!r?'#f5f4f2':!r.available?'#fcebed':r.preferred?'#fff1cf':'#e6f6ed'
 const hours=r?.available?r.from+'–'+r.to:''
 return <span title={label} aria-label={label+' '+hours} style={{display:'block',fontSize:12,fontWeight:600,lineHeight:1.55,borderRadius:6,padding:'4px 5px',textAlign:'center',color,background}}>
  {hours?(r?.preferred?'★ ':'')+hours:label}
 </span>
}

export function AvailabilityBoard({data,t,run,busy}:{data:Data;t:Translate;run:Run;busy:boolean}){
 const today=local(data.now).slice(0,10),current=monday(today)
 const [week,setWeek]=useState(current),[period,setPeriod]=useState('week')
 const days=Array.from({length:7},(_,i)=>add(week,i)),lookup=availabilityIndex(data.rows)
 const people=data.people.filter(u=>u.is_active)
 const deadlines=data.rows.filter(r=>r.kind==='av_deadline'&&!r.disabled&&r.end>=today).sort((a,b)=>a.due-b.due)
 const events=data.rows.filter(r=>r.kind==='av_change').sort((a,b)=>b.updated-a.updated)
 const pending=events.filter(r=>r.state==='pending')
 const review=!!data.policy.reviewAvailability
 const describe=(r:Row)=>[data.people.find(u=>u.id===r.employee)?.full_name,r.date?display(r.date):t(weekdays[r.weekday]),r.disabled?t('Remove rule|Usuń regułę'):r.available?(r.preferred?'★ ':'')+r.from+'–'+r.to:t('Unavailable|Niedostępny')].join(' · ')
 const start=period==='week'?add(current,7):nextMonth(today,1)
 const stamp=(n:number)=>display(local(n).slice(0,10))+' '+local(n).slice(11)
 return <div style={{marginBottom:24}}>
 {data.manager&&<>
   <div className="wf-calendar-toolbar"><h2>{t('Team availability|Dostępność zespołu')}</h2>
    <div className="wf-calendar-nav">
     <button className="sub" aria-label={t('Previous week|Poprzedni tydzień')} onClick={()=>setWeek(add(week,-7))}><ChevronLeft size={17}/></button>
     <strong>{display(week)} – {display(days[6])}</strong>
     <button className="sub" aria-label={t('Next week|Następny tydzień')} onClick={()=>setWeek(add(week,7))}><ChevronRight size={17}/></button>
     <button className="sub" onClick={()=>setWeek(current)}>{t('This week|Ten tydzień')}</button>
    </div>
   </div>
   <p>{t('★ Preferred · Counts include submitted available hours only. They do not measure shift coverage.|★ Preferowane · Liczymy tylko zgłoszoną dostępność. To nie jest obsada zmian.')}</p>
   <div className="wf-grid-scroll" key={week} tabIndex={0}><table className="wf-planner-grid">
    <thead><tr><th>{t('Employee|Pracownik')}</th>{days.map((d,i)=><th key={d} className={d===today?'is-today':''}>{t(weekdays[i])} {display(d).slice(0,5)}</th>)}</tr></thead>
    {Array.from(new Set(people.map(u=>u.role))).map(role=>{
      const team=people.filter(u=>u.role===role)
      return <tbody key={role}>
       <tr style={{background:'#faf3e9'}}><th>{t(roleNames[role]??role)}</th>{days.map(d=><td key={d} style={{textAlign:'center'}}><strong>{team.filter(u=>lookup(u.id,d)?.available).length} / {team.length}</strong></td>)}</tr>
       {team.map(u=><tr key={u.id}><th scope="row">{u.full_name}</th>{days.map(d=><td key={d}><AvailabilityBadge rule={lookup(u.id,d)} t={t}/></td>)}</tr>)}
      </tbody>
    })}
   </table></div>
 </>}
 {pending.length>0&&<h3>{t('Awaiting review|Oczekuje na decyzję')} · {pending.length}</h3>}
 {pending.map(r=><article key={r.id} className="wf-rule" style={{flexWrap:'wrap'}}>
   <span>{describe(r.proposal)}<small style={{display:'block'}}>{stamp(r.updated)} {r.late&&t('· After deadline|· Po terminie')}</small></span>
   {data.manager&&<div className="wf-tool-row"><button disabled={busy} onClick={()=>run('avreview',{id:r.id,approve:true})}>{t('Approve|Zatwierdź')}</button><button className="sub" disabled={busy} onClick={()=>run('avreview',{id:r.id,approve:false})}>{t('Decline|Odrzuć')}</button></div>}
 </article>)}
 {events.some(r=>r.state!=='pending')&&<details><summary>{t('Recent updates|Ostatnie zmiany')}</summary>
 {events.filter(r=>r.state!=='pending').slice(0,12).map(r=><article key={r.id} className="wf-rule"><span>{describe(r.proposal)}<small style={{display:'block'}}>{stamp(r.updated)}</small></span><strong>{r.state==='declined'?t('Declined|Odrzucono'):r.state==='approved'?t('Approved|Zatwierdzono'):t('Saved|Zapisano')}</strong></article>)}</details>}
 {deadlines.map(r=><article key={r.id} className="wf-rule"><span>{display(r.start)} – {display(r.end)}<br/><strong>{t('Submit by|Termin')} {stamp(r.due)} · Warsaw</strong></span>
 {data.manager&&<button className="sub" disabled={busy} onClick={()=>run('avdeadline',{id:r.id})}>{t('Remove deadline|Usuń termin')}</button>}</article>)}
 <p>{review?t('Employee changes require approval.|Zmiany pracowników wymagają zatwierdzenia.'):t('Employee changes apply immediately. Late submissions, including recurring changes affecting a closed period, require approval.|Zmiany obowiązują od razu. Po terminie również zmiany cykliczne dotyczące danego okresu wymagają zatwierdzenia.')}</p>
 {data.manager&&<details><summary>{t('Deadlines & approvals|Terminy i zatwierdzanie')}</summary>
 {data.owner&&<label className="check"><input type="checkbox" checked={review} disabled={busy} onChange={()=>run('avpolicy',{review:!review})}/>{t('Require approval for all employee changes|Wymagaj zatwierdzania wszystkich zmian pracowników')}</label>}
 <form onSubmit={e=>{e.preventDefault();void run('avdeadline',{...Object.fromEntries(new FormData(e.currentTarget)),period})}}>
  <label>{t('Period|Okres')}<select value={period} onChange={e=>setPeriod(e.target.value)}><option value="week">{t('Week|Tydzień')}</option><option value="month">{t('Month|Miesiąc')}</option></select></label>
  <label>{period==='week'?t('First Monday|Poniedziałek'):t('First day of month|Pierwszy dzień miesiąca')}<input key={period} type="date" name="start" min={start} step={period==='week'?7:1} defaultValue={start} required/></label>
  <label>{t('Submit by (Warsaw)|Termin (Warszawa)')}<input type="datetime-local" name="due" required/></label>
  <button disabled={busy}>{t('Set deadline|Ustaw termin')}</button>
 </form></details>}
 </div>
}
