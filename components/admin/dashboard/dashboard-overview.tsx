'use client';

import React, { useState, useEffect, useTransition } from 'react';
import Link from 'next/link';
import { useTranslations, useLocale } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { getSingleSignedUrlAction } from '@/app/admin/menu/actions';
import { getDashboardDataAction } from '@/app/admin/actions';
import {DelhiSkyline, QuietState} from '../service-art';
import LineChart from './line-chart';
import { ROUTES } from '@/lib/routes/path';
import {Calendar, CalendarCheck, ShoppingBag, ChefHat, ArrowUpRight, RefreshCw, BookOpen, Settings, ChartNoAxesCombined, Plus, Bike, Store, Clock3} from 'lucide-react';
import type { DashboardData } from '@/lib/admin/dashboard';

interface DashboardOverviewProps {
  initialData: DashboardData;
}

export default function DashboardOverview({ initialData }: DashboardOverviewProps) {
  const t = useTranslations('adminDashboard');
  const locale = useLocale();
  const [data, setData] = useState<DashboardData>(initialData);
  const [isPending, startTransition] = useTransition();
  const [currentTime, setCurrentTime] = useState<string>('');
  const [signedImageUrl, setSignedImageUrl] = useState<string | null>(null);

  // Refresh dashboard data
  const handleRefresh = () => {
    startTransition(async () => {
      try {
        const freshData = await getDashboardDataAction();
        setData(freshData);
      } catch (err) {
        console.error('Failed to refresh dashboard data:', err);
      }
    });
  };

  // Realtime subscription + Polish/Warsaw live clock
  useEffect(() => {
    const supabase = createClient();

    // Live clock in Europe/Warsaw timezone
    const updateClock = () => {
      const now = new Date();
      const timeStr = now.toLocaleTimeString('pl-PL', {
        timeZone: 'Europe/Warsaw',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
      });
      const dateStr = now.toLocaleDateString(locale === 'pl' ? 'pl-PL' : 'en-US', {
        timeZone: 'Europe/Warsaw',
        weekday: 'long',
        year: 'numeric',
        month: 'long',
        day: 'numeric'
      });
      setCurrentTime(`${dateStr}, ${timeStr}`);
    };

    updateClock();
    const clockInterval = setInterval(updateClock, 1000);

    // Realtime listeners for immediate updates on database changes
    const channel = supabase
      .channel('admin-dashboard-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        () => handleRefresh()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reservations' },
        () => handleRefresh()
      )
      .subscribe();

    return () => {
      clearInterval(clockInterval);
      supabase.removeChannel(channel);
    };
  }, [locale]);

  // Load signed URL for popular item image
  useEffect(() => {
    let active = true;

    async function loadItemImage() {
      if (!data.mostPopularItem?.imageUrl) {
        setSignedImageUrl(null);
        return;
      }
      try {
        const url = await getSingleSignedUrlAction(data.mostPopularItem.imageUrl);
        if (active) {
          setSignedImageUrl(url);
        }
      } catch (err) {
        console.error('Error loading popular item image:', err);
        if (active) {
          setSignedImageUrl(null);
        }
      }
    }

    loadItemImage();

    return () => {
      active = false;
    };
  }, [data.mostPopularItem?.imageUrl]);

  // Calculations for KPI differences
  const yesterdayRev = data.yesterdayRevenue;
  const todayRev = data.todayRevenue;
  const revenueDiffPercent = yesterdayRev > 0 ? ((todayRev - yesterdayRev) / yesterdayRev) * 100 : 0;

  // Donut chart calculations
  const totalToday = data.deliveryCount + data.takeawayCount + (data.dineInCount || 0);
  // Helper to format relative time for activity feed
  const formatRelativeTime = (dateStr: string) => {
    const diffMs = new Date().getTime() - new Date(dateStr).getTime();
    const diffMins = Math.floor(diffMs / 60000);

    if (diffMins < 1) return t('recentActivity.justNow');
    if (diffMins < 60) return `${diffMins} ${t('recentActivity.minutesAgo')}`;

    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}${t('recentActivity.hoursAgo')}`;

    const diffDays = Math.floor(diffHours / 24);
    return `${diffDays}${t('recentActivity.daysAgo')}`;
  };

  // Helper to get localized event title from dictionary keys
  const getEventTitle = (iconKey: string, defaultTitle: string) => {
    // Check if the translation key exists
    const key = `recentActivity.${iconKey}`;
    try {
      const translated = t(key);
      if (translated && translated !== key) return translated;
    } catch (_) {}
    return defaultTitle;
  };

  const pl=locale==='pl';
  const [view,setView]=useState<'service'|'sales'>('service');
  const money=(n:number)=>n.toLocaleString(pl?'pl-PL':'en-GB',{minimumFractionDigits:2,maximumFractionDigits:2})+' zł';
  const best=data.salesTrend.reduce((a,b)=>a.revenue>b.revenue?a:b,{date:'',revenue:0});
  const avg=data.salesTrend.reduce((a,b)=>a+b.revenue,0)/Math.max(1,data.salesTrend.length);
  const hours=data.openingStatus;
  const a=ROUTES.admin;
  return <div className="daily">
    <div className="daily-banner">
      <DelhiSkyline/>
      <div>
        <div className="daily-date">{currentTime}<button aria-label={pl?'Odśwież':'Refresh'} onClick={handleRefresh} disabled={isPending}><RefreshCw size={16} className={isPending?'animate-spin':''}/></button></div>
        <h1>{pl?'Dziś w Delhi Delicious':'Today at Delhi Delicious'}</h1>
        <Link className="daily-hours" href={a.settings.root}>
          <b data-open={hours.isOpen}>{hours.isOpen?t('openingStatus.open'):t('openingStatus.closed')}</b>
          {hours.todayOpenTime&&hours.todayCloseTime?<span>{hours.todayOpenTime} – {hours.todayCloseTime}</span>:t('openingStatus.closedToday')}
          {hours.isOpen&&hours.openedSinceMinutes!=null&&<span>{t('openingStatus.openSince')} {Math.floor(hours.openedSinceMinutes/60)}h {hours.openedSinceMinutes%60}m</span>}
        </Link>
      </div>
    </div>
    <div className="daily-actions">
      {[
        {href:'/admin/orders/new',icon:Plus,text:pl?'Nowe zamówienie':'New order'},
        {href:a.menu,icon:BookOpen,text:pl?'Edytuj menu':'Edit menu'},
        {href:a.delivery,icon:Bike,text:pl?'Dostawy':'Dispatch'},
        {href:a.analytics,icon:ChartNoAxesCombined,text:pl?'Analizy':'Analytics'},
        {href:a.settings.root,icon:Settings,text:pl?'Ustawienia':'Settings'}
      ].map(({href,text,icon:Icon})=><Link key={href} href={href}><Icon size={18}/>{text}</Link>)}
    </div>
    <div className="daily-body">
      <aside>
        <button onClick={()=>setView('sales')} className="daily-income">
          <span>{t('revenue.title')} <ArrowUpRight size={18}/></span>
          <strong>{money(todayRev)}</strong>
          {yesterdayRev>0&&<small>{revenueDiffPercent>0?'+':''}{revenueDiffPercent.toFixed(1)}% {t('revenue.vsYesterday')}</small>}
        </button>
        {[
          {href:a.orders,icon:ShoppingBag,label:t('cards.activeOrders'),count:data.activeOrders},
          {href:a.kds,icon:ChefHat,label:t('cards.kitchenOrders'),count:data.kdsQueue},
          {href:a.reservations,icon:Calendar,label:t('cards.pendingReservations'),count:data.pendingReservations},
          {href:a.reservations,icon:CalendarCheck,label:t('cards.todayReservations'),count:data.todayReservations}
        ].map(({href,icon:Icon,label,count})=><Link key={label} href={href}><Icon size={19}/>{label}<b>{count}</b><ArrowUpRight size={15}/></Link>)}
      </aside>
      <section>
        <nav className="folio-tabs">
          <button aria-pressed={view==='service'} onClick={()=>setView('service')}>{pl?'Obsługa':'Service'}</button>
          <button aria-pressed={view==='sales'} onClick={()=>setView('sales')}>{pl?'Sprzedaż':'Sales & trends'}</button>
        </nav>
        {view==='service'?<>
          <div className="daily-row"><h2>{t('upcomingReservations.title')}</h2><Link href={a.reservations}>{t('upcomingReservations.viewAll')} ↗</Link></div>
          {data.upcomingReservations.length===0?<p className="daily-muted"><Calendar size={20}/>{t('upcomingReservations.noReservations')}</p>:data.upcomingReservations.map(r=><div key={r.id} className="daily-booking"><b>{r.time}</b><strong>{r.customerName}</strong><span>{t('upcomingReservations.guests')} · {r.guestsCount}</span><span>{t('upcomingReservations.table')} · {r.tableNumber??'—'}</span><a href={'tel:'+r.customerPhone}>{r.customerPhone}</a></div>)}
          <div className="daily-row"><h2>{t('recentActivity.title')}</h2></div>
          {data.recentActivity.length===0?<p className="daily-muted"><Clock3 size={20}/>{t('recentActivity.noActivity')}</p>:data.recentActivity.map(e=><div className="daily-event" key={e.id}><div><strong>{getEventTitle(e.icon,e.title)}</strong><p>{e.subtitle}</p></div><small>{formatRelativeTime(e.timestamp)}</small></div>)}
        </>:<>
          <div className="daily-row"><h2>{t('salesTrend.title')}</h2><span>{t('salesTrend.last7Days')}</span></div>
          {best.revenue>0?<><LineChart data={data.salesTrend.map(d=>({label:d.date.slice(5),value:d.revenue}))} height={180}/><p>{t('salesTrend.avgDaily')} {money(avg)} · {t('salesTrend.bestDay')} {best.date} · {money(best.revenue)}</p></>:<QuietState scene="reports" title={pl?'Brak sprzedaży w tym okresie':'No sales in this period'}/>}
          <div className="daily-breakdown">
            <span>{t('channelDistribution.avgOrderValue')}<b>{money(data.avgOrderValue)}</b></span>
            <span>{t('channelDistribution.avgPrepTime')}<b>{data.avgPrepTimeMinutes>0?Math.round(data.avgPrepTimeMinutes)+' min':'—'}</b></span>
            <span>{t('channels.totalOrders')}<b>{totalToday}</b></span>
          </div>
          <div className="daily-row"><span><Bike size={18}/>{t('channels.delivery')} · {data.deliveryCount}</span><span><Store size={18}/>{t('channels.takeaway')} · {data.takeawayCount}</span><span>{pl?'Stolik':'Dine-In'} · {data.dineInCount || 0}</span></div>
          <div className="daily-row"><h2>{t('popularItem.title')}</h2>{data.mostPopularItem?<span>{signedImageUrl&&<img src={signedImageUrl} width={44} height={44} alt=""/>}{pl?data.mostPopularItem.namePl:data.mostPopularItem.nameEn} · {data.mostPopularItem.orderCount}</span>:<span>{pl?'Brak zamówień':'No orders yet'}</span>}</div>
        </>}
      </section>
    </div>
  </div>
}
