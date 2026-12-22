'use client';

import React, { useState, useTransition, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useLocale, useTranslations } from 'next-intl';

import {
  updateInquiryStatusAction,
  replyToInquiryAction
} from '@/app/admin/inquiries/actions';
import {
  Mail, MailOpen, Inbox, Search, RefreshCw, X, Archive, Send, ArrowLeft, Phone, CheckCheck, Reply
} from 'lucide-react';

type ContactInquiry = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  subject: string;
  message: string;
  status: 'new' | 'read' | 'replied' | 'archived';
  source_language: string;
  admin_reply: string | null;
  replied_at: string | null;
  replied_by: string | null;
  created_at: string;
  updated_at: string;
};

type Metrics = {
  newCount: number;
  repliedCount: number;
  archivedCount: number;
  totalCount: number;
};

type Props = {
  initialInquiries: ContactInquiry[];
  metrics: Metrics;
  filters: {
    status: string;
    query: string;
  };
};

export default function InquiriesDashboard({ initialInquiries, metrics, filters }: Props) {
  const router = useRouter();
  const t = useTranslations('adminInquiries');
  const [isPending, startTransition] = useTransition();

  const pl=useLocale()==='pl';
  const [search,setSearch]=useState(filters.query);
  const [opened,setOpened]=useState<ContactInquiry|null>(null);
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  const [notice,setNotice]=useState('');
  const selected=initialInquiries.find(row=>row.id===opened?.id) || opened;
  const draft=selected?drafts[selected.id]||'':'';
  const date=(v:string)=>new Date(v).toLocaleString(pl?'pl-PL':'en-GB',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit',timeZone:'Europe/Warsaw'});
  const folders=[
    {key:'all',count:metrics.totalCount,icon:Inbox},
    {key:'new',count:metrics.newCount,icon:Mail},
    {key:'read',count:Math.max(0,metrics.totalCount-metrics.newCount-metrics.repliedCount-metrics.archivedCount),icon:MailOpen},
    {key:'replied',count:metrics.repliedCount,icon:CheckCheck},
    {key:'archived',count:metrics.archivedCount,icon:Archive}
  ];
  useEffect(()=>{
    const db=createClient();
    const channel=db.channel('inbox').on('postgres_changes',{event:'*',schema:'public',table:'contact_inquiries'},event=>{
      if(event.eventType==='DELETE')setOpened(old=>old?.id===event.old.id?null:old);
      if(event.eventType==='UPDATE')setOpened(old=>old && old.id===event.new.id?{...old,...event.new}:old);
      router.refresh();
    }).subscribe();
    return ()=>{db.removeChannel(channel)};
  },[router]);

  useEffect(()=>{setSearch(filters.query)},[filters.query]);
  function browse(status:string,q=search){
    setOpened(null);setNotice('');
    const params=new URLSearchParams({status});
    if(q.trim())params.set('query',q.trim());
    startTransition(()=>router.replace('/admin/inquiries?'+params.toString(),{scroll:false}));
  }
  function openMessage(row:ContactInquiry){
    setOpened(row);setNotice('');
    if(row.status!=='new')return;
    startTransition(async()=>{
      const res=await updateInquiryStatusAction(row.id,'read');
      if(res.success){
        setOpened(old=>old?.id===row.id?{...old,status:'read'}:old);
        router.refresh();
      }else setNotice(res.error|| (pl?'Nie udało się zmienić statusu':'Could not mark as read'));
    });
  }
  function submit(action:'archive'|'reply'){
    if(!selected||isPending)return;
    const id=selected.id;
    setNotice('');
    startTransition(async()=>{
      const res=action==='archive'?await updateInquiryStatusAction(id,'archived'):await replyToInquiryAction(id,draft.trim());
      if(!res.success){
        setNotice(res.error||t(action==='archive'?'notifications.archiveFailed':'notifications.replyFailed'));
        return;
      }
      setDrafts(prev=>({...prev,[id]:''}));
      setOpened(null);
      setNotice(t(action==='archive'?'notifications.archivedSuccess':'notifications.replySentSuccess'));
      router.refresh();
    });
  }

  return <div className="mailroom">
    <div className="station-title">
      <h1>{pl?'Wiadomości':'Inbox'}</h1>
      <button disabled={isPending} onClick={()=>startTransition(()=>router.refresh())}><RefreshCw size={17} className={isPending?'animate-spin':''}/>{pl?'Odśwież':'Refresh'}</button>
    </div>
    {notice&&<div role="status" className="mail-notice">{notice}<button onClick={()=>setNotice('')} aria-label={pl?'Zamknij':'Close'}><X size={16}/></button></div>}
    <div className="mail-shell" data-reading={!!selected}>
      <nav aria-label={pl?'Foldery':'Folders'}>
        {folders.map(({key,count,icon:Icon})=><button key={key} aria-pressed={filters.status===key} disabled={isPending} onClick={()=>browse(key)}>
          <Icon size={17}/>{t('filters.'+key)}<b>{count}</b>
        </button>)}
      </nav>
      <div className="mail-list">
        <form onSubmit={e=>{e.preventDefault();browse(filters.status)}}>
          <button type="submit" aria-label={pl?'Szukaj':'Search'}><Search size={18}/></button>
          <input value={search} onChange={e=>setSearch(e.target.value)} aria-label={t('searchPlaceholder')} placeholder={pl?'Szukaj wiadomości…':'Search messages…'}/>
          {(search||filters.query)&&<button type="button" aria-label={pl?'Wyczyść':'Clear'} onClick={()=>{setSearch('');browse(filters.status,'')}}><X size={17}/></button>}
        </form>
        <div>
          {initialInquiries.map(row=><button className="mail-item" disabled={isPending} key={row.id} aria-pressed={selected?.id===row.id} onClick={()=>openMessage(row)}>
            <span className="mail-avatar">{row.name.slice(0,1).toUpperCase()}</span>
            <span><strong>{row.name}</strong><time>{date(row.created_at)}</time>
              <b>{row.status==='new'&&<i/>}{row.subject}</b>
              <small>{row.message}</small>
            </span>
          </button>)}
          {!initialInquiries.length&&<div className="mail-none">
            <Inbox size={24}/>{filters.query?t('emptyState'):pl?'Ten folder jest pusty':'This folder is empty'}
            {(filters.query||filters.status!=='all')&&<button onClick={()=>browse('all','')}>{pl?'Pokaż wszystkie':'Show all messages'}</button>}
          </div>}
        </div>
      </div>
      {selected?<article className="mail-reader">
        <div className="mail-actions">
          <button onClick={()=>setOpened(null)} aria-label={pl?'Wróć':'Back'}><ArrowLeft size={19}/></button>
          <span>{t('filters.'+selected.status)}</span>
          {selected.status!=='archived'&&<button disabled={isPending} onClick={()=>submit('archive')}><Archive size={16}/>{pl?'Archiwizuj':'Archive'}</button>}
        </div>
        <h2>{selected.subject}</h2>
        <div className="mail-contact"><span className="mail-avatar">{selected.name.slice(0,1).toUpperCase()}</span>
          <div><strong>{selected.name}</strong><br/>{selected.email}</div>
          <time>{date(selected.created_at)} · {selected.source_language?.toUpperCase()}</time>
        </div>
        {selected.phone&&<a href={'tel:'+selected.phone}><Phone size={15}/>{selected.phone}</a>}
        <p>{selected.message}</p>
        {selected.admin_reply&&<blockquote><strong>{pl?'Twoja odpowiedź':'Your reply'} · {selected.replied_at&&date(selected.replied_at)}</strong><p>{selected.admin_reply}</p></blockquote>}
        {['new','read'].includes(selected.status)&&<form onSubmit={e=>{e.preventDefault();submit('reply')}}>
          <label htmlFor="compose"><Reply size={16}/>{t('modal.replyTitle')}</label>
          <textarea id="compose" maxLength={5000} disabled={isPending} rows={4} value={draft} onChange={e=>setDrafts({...drafts,[selected.id]:e.target.value})}/>
          <button disabled={isPending||!draft.trim()}><Send size={16}/>{pl?'Wyślij odpowiedź':'Send reply'}</button>
        </form>}
      </article>:<div className="mail-empty">
        <svg viewBox="0 0 220 166" aria-hidden="true">
          <circle cx="110" cy="82" r="73" fill="#fbe8d6"/>
          <g fill="none" stroke="#be521a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M37 69Q6 54 21 29Q39 9 44 31Q43 51 20 48M179 106Q210 90 211 54" strokeDasharray="3 6"/>
            <path d="M39 99h-14m7-7v14m143-77h12m-6-6v12" />
            <g transform="rotate(-8 108 90)">
              <path d="M54 77L104 36Q110 31 116 36L166 77V135H54Z" fill="#dc7232"/>
              <rect x="69" y="46" width="82" height="76" rx="6" fill="#fffdf7"/>
              <path d="M87 64h45M87 76h31"/>
              <path d="M54 77L110 107L166 77V135H54Z" fill="#ffd7a6"/>
              <path d="M54 135L103 101Q110 96 117 101L166 135Z" fill="#ffebce"/>
              <circle cx="111" cy="107" r="10" fill="#a43e0a"/>
              <path stroke="white" d="M107 107l3 3 6-7"/>
            </g>
          </g>
        </svg>
        <h2>{initialInquiries.length?(pl?'Wybierz wiadomość':'Select a conversation'):(pl?'Brak wiadomości':'No messages here')}</h2>
        <p>{initialInquiries.length?(pl?'Otwórz wiadomość, aby przeczytać ją i odpowiedzieć.':'Choose a message to read and reply.'):(pl?'Zapytania z formularza kontaktowego znajdziesz w skrzynce.':'Customer messages from the contact form arrive in your inbox.')}</p>
      </div>}
    </div>
  </div>
}
