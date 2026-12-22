'use client';

import React, { useState, useEffect, useCallback, useRef, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {ArrowLeft, CircleCheck, Bell, ChevronDown} from 'lucide-react';
import {useLocale, useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import KdsOrderCard, { type KdsOrder } from './kds-order-card';
import { kdsStartPreparingAction, kdsMarkReadyAction } from '@/app/admin/kds/actions';
import { useKdsAlerts } from '@/hooks/use-kds-alerts';
import NotificationPermissionCard from '@/components/admin/alerts/notification-permission-card';
import KdsAlertBanner from '@/components/admin/alerts/kds-alert-banner';
import {
  Wifi,
  WifiOff,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  RefreshCw,
  ChefHat,
  Clock,

  Sun,
  Moon,
} from 'lucide-react';

type Props = {
  initialOrders: KdsOrder[];
  userRole: string;
};

const KITCHEN_STATUSES = ['approved', 'preparing'];
const POLL_INTERVAL = 30000; // 30 seconds fallback

export default function KdsBoard({ initialOrders, userRole }: Props) {
  const router = useRouter();
  const t = useTranslations('kds');
  const pl=useLocale()==='pl';
  const [lane,setLane]=useState<'all'|'new'|'preparing'>('all');
  const [isPending, startTransition] = useTransition();

  const [orders, setOrders] = useState<KdsOrder[]>(initialOrders);
  const [isConnected, setIsConnected] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const {
    soundEnabled,
    toggleSound,
    unlockAudio
  } = useKdsAlerts(orders);

  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [newOrderIds, setNewOrderIds] = useState<Set<string>>(new Set());
  const [unseenOrderIds, setUnseenOrderIds] = useState<Set<string>>(new Set());

  // Track known order IDs to detect new arrivals
  const knownOrderIdsRef = useRef<Set<string>>(new Set(initialOrders.map(o => o.id)));

  // Load preferences from localStorage
  useEffect(() => {
    setLastUpdated(new Date());
    const storedTheme = localStorage.getItem('kds_display_v2') as 'dark' | 'light';
    if (storedTheme) {
      setTheme(storedTheme);
    }
  }, []);

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('kds_display_v2', next);
    window.dispatchEvent(new CustomEvent('kds-theme-change', { detail: next }));
  };
  const themeLabel = theme === 'dark'
    ? (pl ? 'Tryb jasny' : 'Light mode')
    : (pl ? 'Tryb ciemny' : 'Dark mode');

  // Toggle fullscreen
  const toggleFullscreen = useCallback(() => {
    setIsFullscreen(prev => !prev);
  }, []);

  // Fetch latest orders from server
  const fetchOrders = useCallback(async () => {
    try {
      const supabase = createClient();
      const { data: freshOrders, error } = await supabase
        .from('orders')
        .select(`
          id, status, order_type, customer_name, customer_notes,
          estimated_time, payment_method, created_at, approved_at,
          preparing_at, ready_at, dispatched_at, updated_at,
          table_id,
          dining_tables (
            table_number
          )
        `)
        .in('status', KITCHEN_STATUSES)
        .order('approved_at', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: true });

      if (error) {
        console.error('KDS fetch error:', error);
        return;
      }

      if (!freshOrders) return;

      // Load items for these orders
      const orderIds = freshOrders.map(o => o.id);
      let itemsMap: Record<string, any[]> = {};

      if (orderIds.length > 0) {
        const { data: items } = await supabase
          .from('order_items')
          .select(`
            id, order_id, item_name_pl, item_name_en, quantity,
            customer_notes, kitchen_notes, allergens_snapshot, spice_level_snapshot
          `)
          .in('order_id', orderIds);

        (items || []).forEach(item => {
          if (!itemsMap[item.order_id]) itemsMap[item.order_id] = [];
          itemsMap[item.order_id].push(item);
        });
      }

      const assembled: KdsOrder[] = freshOrders.map(o => {
        const diningTable = (o as any).dining_tables;
        return {
          ...o,
          customer_first_name: o.customer_name ? o.customer_name.split(' ')[0] : '',
          items: itemsMap[o.id] || [],
          table_number: diningTable ? diningTable.table_number : null,
        };
      });

      // Detect new approved orders for sound alert & visual highlight
      const newIds: string[] = [];
      assembled.forEach(o => {
        if (o.status === 'approved' && !knownOrderIdsRef.current.has(o.id)) {
          newIds.push(o.id);
        }
      });

      if (newIds.length > 0) {
        setUnseenOrderIds(prev => {
          const next = new Set(prev);
          newIds.forEach(id => next.add(id));
          return next;
        });

        const newIdsSet = new Set(newIds);
        setNewOrderIds(newIdsSet);
        // Clear "new" indicator after 5 seconds
        setTimeout(() => setNewOrderIds(new Set()), 5000);
      }

      // Update known IDs
      knownOrderIdsRef.current = new Set(assembled.map(o => o.id));
      setOrders(assembled);
      setLastUpdated(new Date());
    } catch (err) {
      console.error('KDS fetch error:', err);
    }
  }, []);

  // Realtime subscription + polling fallback
  useEffect(() => {
    const supabase = createClient();

    // Subscribe to Realtime changes on orders table
    const channel = supabase
      .channel('kds-orders')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        () => {
          // Any change to orders table → refetch
          fetchOrders();
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setIsConnected(true);
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          setIsConnected(false);
        }
      });

    // Polling fallback every 30 seconds
    const pollInterval = setInterval(() => {
      fetchOrders();
    }, POLL_INTERVAL);

    return () => {
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [fetchOrders]);

  // Manual refresh
  const handleRefresh = () => {
    fetchOrders();
  };

  // Action handlers
  const handleStartPreparing = (orderId: string) => {
    setErrorMessage(null);
    startTransition(async () => {
      const res = await kdsStartPreparingAction(orderId);
      if (res.success) {
        setUnseenOrderIds(prev => {
          const next = new Set(prev);
          next.delete(orderId);
          return next;
        });
        fetchOrders();
      } else {
        setErrorMessage(res.error || t('errorGeneric'));
      }
    });
  };

  const handleMarkReady = (orderId: string) => {
    setErrorMessage(null);
    startTransition(async () => {
      const res = await kdsMarkReadyAction(orderId);
      if (res.success) {
        setUnseenOrderIds(prev => {
          const next = new Set(prev);
          next.delete(orderId);
          return next;
        });
        fetchOrders();
      } else {
        setErrorMessage(res.error || t('errorGeneric'));
      }
    });
  };

  // Categorize orders into columns
  const newOrders = orders.filter(o => o.status === 'approved');
  const preparingOrders = orders.filter(o => o.status === 'preparing');
  const tickets=lane==='all'?[...newOrders,...preparingOrders]:lane==='new'?newOrders:preparingOrders;

  const formatTime = (d: Date) =>
    d.toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
      timeZone: 'Europe/Warsaw',
    });

  return (
    <div 
      onClick={unlockAudio} data-night={theme==='dark'}
      className={`cookboard notranslate ${
        isFullscreen 
          ? `fixed inset-0 z-50 overflow-auto p-6 transition-colors duration-300 ${
              theme === 'light' ? 'admin-theme bg-background text-foreground' : 'bg-[#231711] text-white'
            }`
          : ''
      }`}
      translate="no"
    >
      <header className="folio-title kitchen-heading">
        <div><Link href="/admin" aria-label={pl?'Panel':'Overview'}><ArrowLeft size={20}/></Link>
          <h1>{pl?'Kuchnia':'Kitchen'}</h1>
          <span className="folio-live" data-live={isConnected}>{isConnected?t('live'):t('reconnecting')}</span>
        </div>
        <div>
          <small>{pl?'Aktualizacja':'Updated'} {lastUpdated?formatTime(lastUpdated):''}</small>
          {/* Refresh */}
          <button
            onClick={handleRefresh}
            className="p-2 rounded-lg border border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
            aria-label={t('refresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>
 
          {/* Sound Toggle */}
          <button
            onClick={toggleSound} aria-pressed={soundEnabled}
            className={`p-2 rounded-lg border transition-colors focus:outline-none focus:ring-2 focus:ring-primary ${
              soundEnabled
                ? 'border-green-500/30 bg-green-500/10 text-green-600 dark:text-green-400'
                : 'border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white'
            }`}
            aria-label={soundEnabled ? t('soundOn') : t('soundOff')}
            title={soundEnabled ? t('soundOn') : t('soundOff')}
          >
            {soundEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
          </button>

          {/* Theme Toggle */}
          <button
            onClick={toggleTheme}
            className="p-2 rounded-lg border border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
            aria-label={themeLabel}
            title={themeLabel}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4 text-amber-500" /> : <Moon className="w-4 h-4 text-primary" />}
          </button>
 
          {/* Fullscreen Toggle */}
          <button
            onClick={toggleFullscreen}
            className="p-2 rounded-lg border border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
            aria-label={isFullscreen ? t('exitFullscreen') : t('fullscreen')}
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        
        </div>
      </header>
      {/* Error Alert */}
      {errorMessage && (
        <div className="kitchen-error" role="alert">
          {errorMessage}
          <button
            onClick={() => setErrorMessage(null)}
            className="ml-3 underline hover:no-underline"
          >
            {t('dismiss')}
          </button>
        </div>
      )}

      {/* Notifications / Alert Banners */}
      <div className={`mx-${isFullscreen ? '6' : '0'} mb-6 space-y-4`}>
        
        <KdsAlertBanner 
          unseenCount={unseenOrderIds.size}
          onMarkSeen={() => setUnseenOrderIds(new Set())}
        />
      </div>


      <div className="kitchen-queue">
        <div className="kitchen-controls">
          <nav aria-label={pl?'Etap przygotowania':'Ticket stage'}>
            <button onClick={()=>setLane('all')} aria-pressed={lane==='all'}>{pl?'Wszystkie':'All tickets'}<strong>{newOrders.length+preparingOrders.length}</strong></button>
            <button onClick={()=>setLane('new')} aria-pressed={lane==='new'}>{pl?'Nowe':'New'}<strong>{newOrders.length}</strong></button>
            <button onClick={()=>setLane('preparing')} aria-pressed={lane==='preparing'}>{t('columnPreparing')}<strong>{preparingOrders.length}</strong></button>
          </nav>
          <details>
            <summary><Bell size={18}/>{pl?'D\u017awi\u0119k i powiadomienia':'Sound and notifications'}<ChevronDown size={18}/></summary>
        <NotificationPermissionCard
          soundEnabled={soundEnabled}
          onToggleSound={toggleSound}
          onUnlockAudio={unlockAudio}
          alertType="kds"
        />
        
        </details>
        </div>
        <section>
          {tickets.length===0?<div className="kitchen-clear" role="status">
            {isConnected ? <CircleCheck size={52} strokeWidth={2}/> : <WifiOff size={52}/>}
            <h2>{!isConnected?t('reconnecting'):lane==='all'?(pl?'Brak aktywnych zam\u00f3wie\u0144':'No active tickets'):lane==='preparing'?t('noPreparingOrders'):t('noNewOrders')}</h2>
            {!isConnected ? <button onClick={handleRefresh}>{t('refresh')}</button> :
              lane==='all' ? <p>{pl?'Potwierdzone zam\u00f3wienia pojawi\u0105 si\u0119 tutaj automatycznie.':'Confirmed orders appear here automatically.'}</p> :
              <button onClick={()=>setLane('all')}>{pl?'Wszystkie zam\u00f3wienia':'View all tickets'}</button>}
          </div>:<div className="folio-cards">
            {tickets.map(order=><KdsOrderCard key={order.id} order={order} onStartPreparing={handleStartPreparing} onMarkReady={handleMarkReady} isPending={isPending} isNew={newOrderIds.has(order.id)} isUnseen={unseenOrderIds.has(order.id)} theme={theme}/>)}
          </div>}
        </section>
      </div>
    </div>
  );
}
