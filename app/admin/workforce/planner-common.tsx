'use client'
import {useEffect,useRef,type ReactNode} from 'react'
import type {loadDesk} from './actions'
export type Data=Awaited<ReturnType<typeof loadDesk>>
export type Row=Data['rows'][number]
export type Run=(op:string,input:Record<string,unknown>,form?:HTMLFormElement)=>Promise<boolean|void>
export type Pair={employee:string;date:string}
export type ModalData={date:string;employee?:string;shift?:Row;pairs?:Pair[]}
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
export function Dialog({children,title,close,t}:{children:ReactNode;title:string;close:()=>void;t:Translate}){
 const ref=useRef<HTMLDialogElement>(null)
 useEffect(()=>{const el=ref.current;if(el&&!el.open)el.showModal();return()=>{if(el?.open)el.close()}},[])
 return <dialog ref={ref} className="wf-dialog" onCancel={e=>{e.preventDefault();close()}}><div className="wf-dialog-header"><h2>{title}</h2><button className="sub" type="button" onClick={close} aria-label={t('Close|Zamknij')}>×</button></div>{children}</dialog>
}
