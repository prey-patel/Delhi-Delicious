'use client'
import {useEffect,useId,useRef,useState,type ReactNode} from 'react'
import {AlertCircle,CalendarCheck2,LoaderCircle,Trash2,X} from 'lucide-react'
import type {loadDesk} from './actions'
export type Data=Awaited<ReturnType<typeof loadDesk>>
export type Row=Data['rows'][number]
export type Run=(op:string,input:Record<string,unknown>,form?:HTMLFormElement)=>Promise<boolean|void>
export type Pair={employee:string;date:string}
export type ModalData={date:string;from?:string;to?:string;employee?:string;shift?:Row;pairs?:Pair[]}
export type Translate=(s:string)=>string
export const local=(t:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Warsaw',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(t).replace(' ','T')
export const add=(date:string,n:number)=>new Date(Date.parse(date+'T12:00Z')+n*86400000).toISOString().slice(0,10)
export const monday=(date:string)=>add(date,-((new Date(date+'T12:00Z').getUTCDay()+6)%7))
export const display=(date:string)=>date.slice(8,10)+'/'+date.slice(5,7)+'/'+date.slice(0,4)
export const nextMonth=(date:string,n:number)=>new Date(Date.UTC(+date.slice(0,4),+date.slice(5,7)-1+n,1,12)).toISOString().slice(0,10)
export const weekdays=['Mon|Pon','Tue|Wt','Wed|Śr','Thu|Czw','Fri|Pt','Sat|Sob','Sun|Nd']
export const roleNames:Record<string,string>={owner:'Owner|Właściciel',manager:'Manager|Kierownik',waiter:'Waiter|Kelner',kitchen:'Kitchen|Kuchnia',driver:'Driver|Kierowca',custom:'Custom|Inna'}
export const roles=['driver','waiter','kitchen']
export const colors=['saffron','blue','violet','rose','slate','teal']
export const time=(ts:number)=>local(ts).slice(11)
export const hours=(n:number)=>Number(n.toFixed(2)).toLocaleString('en-GB')+' h'
export const shiftDay=(r:Row)=>local(r.start).slice(0,10)
export function Dialog({children,title,close,t,className='',icon,descriptionId,locked=false}:{children:ReactNode;title:string;close:()=>void;t:Translate;className?:string;icon?:ReactNode;descriptionId?:string;locked?:boolean}){
 const ref=useRef<HTMLDialogElement>(null)
 const titleId=useId()
 useEffect(()=>{const el=ref.current;if(el&&!el.open){el.showModal();el.querySelector<HTMLElement>('[data-dialog-initial]')?.focus()}return()=>{if(el?.open)el.close()}},[])
 return <dialog ref={ref} className={'wf-dialog '+className} aria-labelledby={titleId} aria-describedby={descriptionId} aria-modal="true" onCancel={e=>{e.preventDefault();if(!locked)close()}}><div className="wf-dialog-header"><div className="wf-dialog-heading">{icon}<h2 id={titleId}>{title}</h2></div><button className="wf-dialog-close" type="button" disabled={locked} onClick={close} aria-label={t('Close|Zamknij')}><X size={19}/></button></div>{children}</dialog>
}
export type ConfirmRequest={op:string;input?:Record<string,unknown>;title:string;description:string;accept:string;tone?:'danger'|'primary';reason?:boolean;details?:{label:string;value:string|number}[]}
export function ActionDialog({request,close,run,t,busy,message}:{request:ConfirmRequest;close:()=>void;run:Run;t:Translate;busy:boolean;message?:string}){
 const [reason,setReason]=useState(''),[pending,setPending]=useState(false),[failed,setFailed]=useState(false),guard=useRef(false),descriptionId=useId()
 const locked=pending||busy,danger=request.tone==='danger'
 async function submit(){
   if(guard.current||busy||request.reason&&!reason.trim())return
   guard.current=true;setPending(true);setFailed(false)
   try{const success=await run(request.op,{...request.input,...(request.reason?{reason:reason.trim()}:{})});if(success===true){close();return}setFailed(true)}catch{setFailed(true)}finally{guard.current=false;setPending(false)}
 }
 return <Dialog title={request.title} close={close} t={t} locked={locked} descriptionId={descriptionId} className={'wf-action-dialog'+(danger?' wf-action-danger':'')} icon={<span className="wf-action-icon">{danger?<Trash2 size={24}/>:<CalendarCheck2 size={24}/>}</span>}>
   <p id={descriptionId} className="wf-action-description">{request.description}</p>
   {request.details?.length?<div className="wf-action-details">{request.details.map(d=><div key={d.label}><small>{d.label}</small><strong>{d.value}</strong></div>)}</div>:null}
   <form className="wf-action-form" onSubmit={e=>{e.preventDefault();void submit()}}>
     {request.reason&&<label>{t('Cancellation reason|Powód anulowania')}<textarea value={reason} onChange={e=>setReason(e.target.value)} rows={3} maxLength={500} required disabled={locked} placeholder={t('Enter a short reason…|Wpisz krótki powód…')}/></label>}
     {failed&&!locked&&<div className="wf-action-error" role="alert"><AlertCircle size={18}/><span>{message||t('The action could not be completed. Refresh and try again.|Nie udało się wykonać operacji. Odśwież i spróbuj ponownie.')}</span></div>}
     <div className="wf-action-footer"><button type="button" className="wf-action-cancel" data-dialog-initial disabled={locked} onClick={close}>{t('Cancel|Anuluj')}</button><button type="submit" className="wf-action-submit" disabled={locked||!!request.reason&&!reason.trim()}>{locked&&<LoaderCircle className="wf-action-spinner" size={17}/>} {locked?t('Processing…|Przetwarzanie…'):request.accept}</button></div>
   </form>
 </Dialog>
}
