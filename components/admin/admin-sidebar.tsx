'use client';

import {useEffect, useRef, useState} from 'react';
import Link, {useLinkStatus} from 'next/link';
import Image from 'next/image';
import {usePathname} from 'next/navigation';
import {useLocale} from 'next-intl';
import AdminTopbar from "./admin-topbar";
import {LoaderCircle, Grid2X2, LayoutDashboard, ShoppingBag, CalendarDays, ChefHat, BookOpen, Settings, Users, ChartNoAxesCombined, Activity, ClipboardList, Truck, Mail, Layers, Star, X, Search, ArrowUpRight} from 'lucide-react';
import {ROUTES} from '@/lib/routes/path';
import {useAdminSidebarBadges} from '@/hooks/use-admin-sidebar-badges';
import { canRoleSeeNavHref, getRoleLandingPage, type UserRole } from '@/lib/auth/roles';

const a = ROUTES.admin;
// Warm only JS on navigation intent. Fetch live records on the actual visit.
const boardModules: Record<string, () => Promise<unknown>> = {
  [a.orders]: () => import('./orders/orders-dashboard'),
  [a.delivery]: () => import('./delivery/delivery-dispatch-board'),
  [a.kds]: () => import('./kds/kds-board'),
};
function warmBoard(href:string) {
  if ((navigator as Navigator & {connection?:{saveData?:boolean}}).connection?.saveData) return;
  void boardModules[href]?.().catch(() => undefined);
}

function NavIcon({icon:Icon}:{icon:typeof Truck}) {
  const {pending}=useLinkStatus();
  return pending ? <LoaderCircle size={19} className="motion-safe:animate-spin" aria-hidden/> : <Icon size={19}/>;
}

const groups = [
  {title:['Service','Obsługa'], items:[
    {href:a.dashboard,icon:LayoutDashboard,label:['Overview','Przegląd']},
    {href:a.orders,icon:ShoppingBag,label:['Orders','Zamówienia']},
    {href:a.kds,icon:ChefHat,label:['Kitchen','Kuchnia']},
    {href:a.delivery,icon:Truck,label:['Delivery','Dostawy']},
    {href:a.reservations,icon:CalendarDays,label:['Reservations','Rezerwacje']},
  ]},
  {title:['Restaurant','Restauracja'],items:[
    {href:a.menu,icon:BookOpen,label:['Menu','Menu']},
    {href:a.tables,icon:Layers,label:['Waiter & Tables','Kelner i stoliki']},
    {href:a.inquiries,icon:Mail,label:['Messages','Wiadomości']},
    {href:a.reviews,icon:Star,label:['Reviews','Opinie']},
  ]},
  {title:['Management','Zarządzanie'],items:[
    {href:a.orderSummary,icon:ClipboardList,label:['Order summary','Podsumowanie']},
    {href:a.analytics,icon:ChartNoAxesCombined,label:['Analytics','Analizy']},
    {href:'/admin/health',icon:Activity,label:['System health','Stan systemu']},
    {href:a.performance,icon:Activity,label:['Performance','Wydajność']},
    {href:'/admin/workforce',icon:CalendarDays,label:['Workforce','Czas pracy']},
    {href:a.users,icon:Users,label:['Team & roles','Zespół i role']},
    {href:'/admin/promotions',icon:Star,label:['Promotions & specials','Promocje']},
    {href:a.settings.root,icon:Settings,label:['Settings','Ustawienia']},
  ]}
];

export default function AdminSidebar({
  isOpen,
  onOpen,
  onClose,
  role = null, permissions = [],
}: {
  isOpen: boolean;
  onOpen: () => void;
  onClose: () => void;
  permissions?: import("@/lib/auth/roles").Permission[];
  role?: UserRole | null;
}) {
  const pathname = usePathname();
  useEffect(()=>{
    if(pathname!==a.orders && pathname!==a.delivery)return;
    const network=(navigator as Navigator & {connection?:{effectiveType?:string}}).connection;
    if(network?.effectiveType?.includes('2g'))return;
    const timer=setTimeout(()=>{if(!document.hidden)warmBoard(pathname===a.orders?a.delivery:a.orders)},750);
    return ()=>clearTimeout(timer);
  },[pathname]);
  const locale = useLocale();
  const i = locale==='pl' ? 1 : 0;
  const {ordersApprovalCount,kdsCount,reservationsCount,deliveryCount,inquiriesCount,role:resolvedRole}=useAdminSidebarBadges(role);
  const activeRole = role ?? resolvedRole;
  const counts:Record<string,number> = {
    [a.orders]:ordersApprovalCount,[a.kds]:kdsCount,[a.reservations]:reservationsCount,
    [a.delivery]:deliveryCount,[a.inquiries]:inquiriesCount
  };
  const dialog=useRef<HTMLDialogElement>(null);
  const [query,setQuery]=useState('');
  useEffect(()=>{
    if(isOpen) dialog.current?.showModal();
    else dialog.current?.close();
  },[isOpen]);
  const active=(href:string)=>pathname===href || (href!==a.dashboard && pathname.startsWith(href+'/'));
  const normalize=(s:string)=>s.toLowerCase().replaceAll('ł','l').normalize('NFD').replace(/[\u0300-\u036f]/g,'');
  const allowedGroups = groups
    .map(group => ({
      ...group,
      items: group.items.filter(item => canRoleSeeNavHref(activeRole, item.href, permissions)),
    }))
    .filter(group => group.items.length > 0);
  const filtered = allowedGroups
    .map(group => ({
      ...group,
      items: group.items.filter(item => normalize(item.label.join(' ')).includes(normalize(query.trim()))),
    }))
    .filter(group => group.items.length > 0);
  const badge=(href:string)=>counts[href]>0 ? <b>{counts[href]}</b> : null;
  const primary = allowedGroups.flatMap(g=>g.items).slice(0,5);
  const landingHref = getRoleLandingPage(activeRole, permissions);
  const more=i?'Wszystkie narzędzia':'All tools';
  useEffect(()=>{
    function shortcut(e:KeyboardEvent){
      if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){
        e.preventDefault();
        if(dialog.current?.open)dialog.current.close();
        else onOpen();
      }
    }
    window.addEventListener('keydown',shortcut);
    return ()=>window.removeEventListener('keydown',shortcut);
  },[onOpen]);
  return <>
    <header className="station">
      <Link href={landingHref} className="station-name">
        <Image src="/images/logo.webp" width={44} height={44} alt=""/>
        <span>Delhi Delicious<small>Ząbki</small></span>
      </Link>
      <nav aria-label={i?'Obsługa':'Service'}>
        {primary.map(({href,label,icon:Icon})=><Link key={href} href={href}
          onPointerDown={()=>warmBoard(href)} onPointerEnter={()=>warmBoard(href)} onFocus={()=>warmBoard(href)}
          aria-current={active(href)?'page':undefined}>
          <NavIcon icon={Icon}/><span>{label[i]}</span>{badge(href)}
        </Link>)}
        {allowedGroups.flatMap(g => g.items).length > primary.length && (
          <button onClick={onOpen} aria-expanded={isOpen} aria-haspopup="dialog" title={more+' (Ctrl K)'}>
            <Grid2X2 size={18}/><span>{i?'Więcej':'More'}</span>
          </button>
        )}
      </nav>
      <AdminTopbar canOrder={permissions.includes('pos') || permissions.includes('pos_table')}/>
    </header>
    <dialog ref={dialog} className="station-launcher" aria-label={more} onClose={()=>{setQuery('');onClose()}} onClick={e=>{if(e.target===dialog.current)onClose()}}>
      <div>
        <div className="station-search"><Search size={20}/><input autoFocus type="search" value={query} onChange={e=>setQuery(e.target.value)}
          onKeyDown={e=>{if(e.key==='Enter')dialog.current?.querySelector<HTMLAnchorElement>('section a')?.click()}}
          placeholder={i?'Szukaj narzędzia…':'Find a tool…'} aria-label={more}/>
          <button onClick={onClose} aria-label={i?'Zamknij':'Close'}><X size={20}/></button>
        </div>
        {filtered.map(group=>group.items.length>0&&<section key={group.title[0]}>
          <h2>{group.title[i]}</h2>
          <div>{group.items.map(({href,icon:Icon,label})=><Link key={href} href={href} onClick={onClose} aria-current={active(href)?'page':undefined}>
            <Icon size={20}/>{label[i]}{badge(href)}
          </Link>)}</div>
        </section>)}
        {!filtered.some(g=>g.items.length>0)&&<p className="p-5">{i?'Brak wyników':'No results'}</p>}
        <Link className="station-site" href={'/'+locale} target="_blank" rel="noopener">{i?'Strona restauracji':'View storefront'} <ArrowUpRight size={17}/></Link>
      </div>
    </dialog>
  </>;
}
