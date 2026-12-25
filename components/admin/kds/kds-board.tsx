'use client';

import { loadKitchenBoardOrders } from '@/lib/admin/live-orders';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, CircleCheck, Bell, ChevronDown, LogOut, Layers, History } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { logoutAdminAction } from '@/app/admin/actions';
import AdminLanguageSwitcher from '@/components/admin/admin-language-switcher';
import KdsOrderCard, { type KdsOrder } from './kds-order-card';
import KdsHistoryPanel from './kds-history-panel';
import { kdsStartPreparingAction, kdsMarkReadyAction } from '@/app/admin/kds/actions';
import { useKdsAlerts, type KdsAlertControls } from '@/hooks/use-kds-alerts';
import {
  KdsAudioState,
  KDS_REALTIME_POLL_DISCONNECTED_MS,
  KDS_REALTIME_SAFETY_HEARTBEAT_MS,
  hasIncompleteActiveOrderItems,
  isRealtimeDisconnectedStatus,
} from '@/lib/kds/alert-logic';
import {
  filterKitchenTicketGroups,
  groupKitchenTickets,
  type KdsLane,
} from '@/lib/kds/ticket-groups';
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

const POLL_INTERVAL = 30000; // 30 seconds fallback

export default function KdsBoard({ initialOrders, userRole }: Props) {
  const router = useRouter();
  const t = useTranslations('kds');
  const pl=useLocale()==='pl';
  const [lane, setLane] = useState<KdsLane>('all');
  const [viewMode, setViewMode] = useState<'board' | 'history'>('board');
  const [groupByTable, setGroupByTable] = useState(true);
  const [pendingOrderIds, setPendingOrderIds] = useState<Set<string>>(() => new Set());
  const inFlightOrderIdsRef = useRef<Set<string>>(new Set());
  const optimisticOverridesRef = useRef<
    Map<
      string,
      {
        status: string;
        preparing_at?: string | null;
        ready_at?: string | null;
        expiresAt: number;
      }
    >
  >(new Map());

  const [orders, setOrders] = useState<KdsOrder[]>(initialOrders);
  const [isConnected, setIsConnected] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [kdsAudioState, setKdsAudioState] = useState<KdsAudioState>('suspended');
  const [kdsAlarmUnackedCount, setKdsAlarmUnackedCount] = useState(0);
  const [kdsAlertControlsRef] = useState<{ current: KdsAlertControls | null }>(() => ({ current: null }));
  const [incompleteRetryState] = useState(() => ({ signature: '', count: 0 }));

  const {
    soundEnabled,
    toggleSound,
    unlockAudio
  } = useKdsAlerts(orders, {
    onAudioStateChange: setKdsAudioState,
    onUnacknowledgedChange: setKdsAlarmUnackedCount,
    controlsRef: kdsAlertControlsRef,
  });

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
    const storedGroup = localStorage.getItem('kds_group_by_table');
    if (storedGroup === 'false') {
      setGroupByTable(false);
    }
  }, []);

  const toggleGroupByTable = () => {
    setGroupByTable((prev) => {
      const next = !prev;
      localStorage.setItem('kds_group_by_table', String(next));
      return next;
    });
  };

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
  const latestLoad = useRef(0);
  const fetchOrders = useCallback(async () => {
    const request = ++latestLoad.current;
    try {
      const supabase = createClient();
      const rawAssembled = await loadKitchenBoardOrders(supabase);
      if (request !== latestLoad.current) return;

      const nowMs = Date.now();
      const assembled = rawAssembled.map((order) => {
        const override = optimisticOverridesRef.current.get(order.id);
        if (!override) return order;
        if (override.expiresAt <= nowMs || order.status === override.status) {
          optimisticOverridesRef.current.delete(order.id);
          return order;
        }
        return {
          ...order,
          status: override.status,
          preparing_at: override.preparing_at ?? order.preparing_at,
          ready_at: override.ready_at ?? order.ready_at,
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

  // Follow-up sync for split order/item inserts, Screen Wake Lock, auth JWT & network recovery
  useEffect(() => {
    if (!hasIncompleteActiveOrderItems(orders)) {
      incompleteRetryState.signature = '';
      incompleteRetryState.count = 0;
      return;
    }

    const sig = orders
      .filter((o) => o.status === 'approved' || o.status === 'preparing')
      .map((o) => `${o.id}:${o.items?.length ?? 0}`)
      .join('|');
    if (incompleteRetryState.signature !== sig) {
      incompleteRetryState.signature = sig;
      incompleteRetryState.count = 0;
    }
    if (incompleteRetryState.count >= 3) return;
    incompleteRetryState.count += 1;

    const timer = setTimeout(() => {
      void fetchOrders();
    }, 450);
    return () => clearTimeout(timer);
  }, [orders, fetchOrders, incompleteRetryState]);

  useEffect(() => {
    const supabase = createClient();
    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.access_token) {
        supabase.realtime.setAuth(session.access_token);
      }
      void fetchOrders();
    });

    const syncNow = () => {
      if (!document.hidden) void fetchOrders();
    };
    window.addEventListener('online', syncNow);
    window.addEventListener('focus', syncNow);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        bc = new BroadcastChannel('dd-kds-sync');
        bc.onmessage = () => {
          void fetchOrders();
        };
      } catch {
        bc = null;
      }
    }

    let wakeSentinel: { release: () => Promise<void> } | null = null;
    const requestWakeLock = async () => {
      if (document.hidden || typeof navigator === 'undefined' || !('wakeLock' in navigator)) return;
      try {
        const wl = (navigator as Navigator & {
          wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
        }).wakeLock;
        if (wl) wakeSentinel = await wl.request('screen');
      } catch {
        // Wake lock is a progressive enhancement; battery saver / permissions may decline
      }
    };
    void requestWakeLock();

    const onVisibilityWake = () => {
      if (!document.hidden && !wakeSentinel) {
        void requestWakeLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityWake);

    return () => {
      authListener.subscription.unsubscribe();
      window.removeEventListener('online', syncNow);
      window.removeEventListener('focus', syncNow);
      if (bc) bc.close();
      document.removeEventListener('visibilitychange', onVisibilityWake);
      if (wakeSentinel) void wakeSentinel.release().catch(() => {});
    };
  }, [fetchOrders]);

  // Realtime subscription + polling fallback
  useEffect(() => {
    const supabase = createClient();

    let connected = false;
    let lastSyncAt = Date.now();
    const runSync = () => {
      lastSyncAt = Date.now();
      void fetchOrders();
    };
    let pending: ReturnType<typeof setTimeout> | undefined;
    const schedule = () => {
      if (pending) return;
      pending = setTimeout(() => { pending = undefined; runSync(); }, 120);
    };
    const channel = supabase.channel('kds-orders')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, schedule)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'order_items' }, schedule)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          connected = true;
          setIsConnected(true);
          runSync();
        } else if (isRealtimeDisconnectedStatus(status)) {
          connected = false;
          setIsConnected(false);
        }
      });

    // Fast 5s polling when disconnected + 8s safety heartbeat while visible in case a socket stalls
    const pollInterval = setInterval(() => {
      if (document.hidden) return;
      if (!connected) {
        supabase.realtime.connect();
        runSync();
      } else if (Date.now() - lastSyncAt >= KDS_REALTIME_SAFETY_HEARTBEAT_MS) {
        runSync();
      }
    }, Math.min(POLL_INTERVAL, KDS_REALTIME_POLL_DISCONNECTED_MS));

    const onVisibility = () => {
      if (!document.hidden) {
        if (!connected) supabase.realtime.connect();
        runSync();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      clearTimeout(pending);
      document.removeEventListener('visibilitychange', onVisibility);
      supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [fetchOrders]);

  // Manual refresh
  const handleRefresh = () => {
    fetchOrders();
  };

  // Zero-latency 0ms optimistic action handlers (never freeze other cards on the board)
  const applyOptimisticStatus = useCallback(
    async (
      orderId: string,
      nextStatus: 'preparing' | 'ready_for_pickup',
      serverAction: (id: string) => Promise<{ success: boolean; error?: string }>
    ) => {
      if (inFlightOrderIdsRef.current.has(orderId) || pendingOrderIds.has(orderId)) return;
      inFlightOrderIdsRef.current.add(orderId);

      setErrorMessage(null);
      const now = new Date().toISOString();
      const snapshot = orders.find((o) => o.id === orderId);

      // Optimistic state update executes synchronously at 0ms
      optimisticOverridesRef.current.set(orderId, {
        status: nextStatus,
        preparing_at: nextStatus === 'preparing' ? now : snapshot?.preparing_at ?? null,
        ready_at: nextStatus === 'ready_for_pickup' ? now : snapshot?.ready_at ?? null,
        expiresAt: Date.now() + 6000,
      });

      setOrders((prev) =>
        prev.map((o) =>
          o.id === orderId
            ? {
                ...o,
                status: nextStatus,
                preparing_at: nextStatus === 'preparing' ? now : o.preparing_at,
                ready_at: nextStatus === 'ready_for_pickup' ? now : o.ready_at,
                updated_at: now,
              }
            : o
        )
      );

      setUnseenOrderIds((prev) => {
        if (!prev.has(orderId)) return prev;
        const next = new Set(prev);
        next.delete(orderId);
        return next;
      });

      setPendingOrderIds((prev) => {
        const next = new Set(prev);
        next.add(orderId);
        return next;
      });

      try {
        const res = await serverAction(orderId);
        if (res.success) {
          if (typeof BroadcastChannel !== 'undefined') {
            try {
              const bc = new BroadcastChannel('dd-kds-sync');
              bc.postMessage({ type: 'order-updated', orderId, status: nextStatus });
              bc.close();
            } catch {
              // Ignore BroadcastChannel restriction in private browsing
            }
          }
          // Gentle background reconciliation without blocking UI
          void fetchOrders();
        } else {
          optimisticOverridesRef.current.delete(orderId);
          if (snapshot) {
            setOrders((prev) => prev.map((o) => (o.id === orderId ? snapshot : o)));
          } else {
            void fetchOrders();
          }
          setErrorMessage(res.error || t('errorGeneric'));
        }
      } catch (err: any) {
        optimisticOverridesRef.current.delete(orderId);
        if (snapshot) {
          setOrders((prev) => prev.map((o) => (o.id === orderId ? snapshot : o)));
        } else {
          void fetchOrders();
        }
        setErrorMessage(err?.message || t('errorGeneric'));
      } finally {
        inFlightOrderIdsRef.current.delete(orderId);
        setPendingOrderIds((prev) => {
          const next = new Set(prev);
          next.delete(orderId);
          return next;
        });
      }
    },
    [orders, pendingOrderIds, fetchOrders, t]
  );

  const handleStartPreparing = useCallback(
    (orderId: string) => {
      void applyOptimisticStatus(orderId, 'preparing', kdsStartPreparingAction);
    },
    [applyOptimisticStatus]
  );

  const handleMarkReady = useCallback(
    (orderId: string) => {
      void applyOptimisticStatus(orderId, 'ready_for_pickup', kdsMarkReadyAction);
    },
    [applyOptimisticStatus]
  );

  // Categorize orders cleanly into unified table cards or individual tickets
  const allGroups = useMemo(
    () => groupKitchenTickets(orders, groupByTable),
    [orders, groupByTable]
  );
  const newGroups = useMemo(
    () => filterKitchenTicketGroups(allGroups, 'new'),
    [allGroups]
  );
  const preparingGroups = useMemo(
    () => filterKitchenTicketGroups(allGroups, 'preparing'),
    [allGroups]
  );
  const visibleGroups = useMemo(
    () => filterKitchenTicketGroups(allGroups, lane),
    [allGroups, lane]
  );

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
        <div>
          {userRole !== 'kitchen' && (
            <Link href="/admin" aria-label={pl ? 'Panel' : 'Overview'}>
              <ArrowLeft size={20} />
            </Link>
          )}
          <h1>{pl ? 'Kuchnia' : 'Kitchen'}</h1>
          <span className="folio-live" data-live={isConnected}>
            {isConnected ? t('live') : t('reconnecting')}
          </span>
        </div>
        <div>
          <small>
            {pl ? 'Aktualizacja' : 'Updated'} {lastUpdated ? formatTime(lastUpdated) : ''}
          </small>
          {userRole === 'kitchen' && <AdminLanguageSwitcher />}
          {userRole === 'kitchen' && (
            <form action={logoutAdminAction}>
              <button
                type="submit"
                className="p-2 rounded-lg border border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
                aria-label={pl ? 'Wyloguj się' : 'Sign out'}
                title={pl ? 'Wyloguj się' : 'Sign out'}
              >
                <LogOut className="w-4 h-4" />
              </button>
            </form>
          )}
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
        {soundEnabled && kdsAudioState !== 'running' && (
          <div className="kitchen-audio-unlock" role="status" aria-live="polite">
            <span className="flex items-center gap-2">
              <span aria-hidden="true">🔔</span>
              <span>{t('tapToEnableSound')}</span>
            </span>
            <button
              type="button"
              onClick={() => {
                void kdsAlertControlsRef.current?.testBell().then((ok) => {
                  if (!ok) unlockAudio();
                });
              }}
            >
              {t('enableSound')}
            </button>
          </div>
        )}

        {soundEnabled && kdsAudioState === 'running' && (
          <div className="kitchen-audio-bar">
            <span className="flex items-center gap-2">
              <span aria-hidden="true">🔊</span>
              <span>
                {kdsAlarmUnackedCount > 0 ? t('alarmActive') : t('soundOn')}
              </span>
            </span>
            <button
              type="button"
              onClick={() => void kdsAlertControlsRef.current?.testBell()}
            >
              {t('testSound')}
            </button>
          </div>
        )}

        <KdsAlertBanner 
          unseenCount={Math.max(unseenOrderIds.size, kdsAlarmUnackedCount)}
          onMarkSeen={() => {
            kdsAlertControlsRef.current?.acknowledgeAll();
            setUnseenOrderIds(new Set());
          }}
        />
      </div>


      <div className="kitchen-queue">
        <div className="kitchen-controls">
          <nav aria-label={pl?'Etap przygotowania':'Ticket stage'}>
            <button
              type="button"
              onClick={() => {
                setViewMode('board');
                setLane('all');
              }}
              aria-pressed={viewMode === 'board' && lane === 'all'}
            >
              {pl ? 'Wszystkie' : 'All tickets'}
              <strong>{allGroups.length}</strong>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('board');
                setLane('new');
              }}
              aria-pressed={viewMode === 'board' && lane === 'new'}
            >
              {pl ? 'Nowe' : 'New'}
              <strong>{newGroups.length}</strong>
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('board');
                setLane('preparing');
              }}
              aria-pressed={viewMode === 'board' && lane === 'preparing'}
            >
              {t('columnPreparing')}
              <strong>{preparingGroups.length}</strong>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('history')}
              aria-pressed={viewMode === 'history'}
            >
              {t('historyTab')}
              <strong className="kitchen-history-tab-icon">
                <History size={18} aria-hidden="true" />
              </strong>
            </button>
          </nav>
          {viewMode === 'board' && (
            <button
              type="button"
              className="kitchen-group-toggle"
              aria-pressed={groupByTable}
              onClick={toggleGroupByTable}
            >
              <Layers size={17} />
              <span>{groupByTable ? t('groupByTable') : t('separateTickets')}</span>
            </button>
          )}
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
          {viewMode === 'history' ? (
            <KdsHistoryPanel />
          ) : visibleGroups.length===0?<div className="kitchen-clear" role="status">
            {isConnected ? <CircleCheck size={52} strokeWidth={2}/> : <WifiOff size={52}/>}
            <h2>{!isConnected?t('reconnecting'):lane==='all'?(pl?'Brak aktywnych zam\u00f3wie\u0144':'No active tickets'):lane==='preparing'?t('noPreparingOrders'):t('noNewOrders')}</h2>
            {!isConnected ? <button onClick={handleRefresh}>{t('refresh')}</button> :
              lane==='all' ? <p>{pl?'Potwierdzone zam\u00f3wienia pojawi\u0105 si\u0119 tutaj automatycznie.':'Confirmed orders appear here automatically.'}</p> :
              <button onClick={()=>setLane('all')}>{pl?'Wszystkie zam\u00f3wienia':'View all tickets'}</button>}
          </div>:<div className="folio-cards">
            {visibleGroups.map(group=>(
              <KdsOrderCard
                key={group.groupKey}
                group={group}
                onStartPreparing={handleStartPreparing}
                onMarkReady={handleMarkReady}
                pendingOrderIds={pendingOrderIds}
                newOrderIds={newOrderIds}
                unseenOrderIds={unseenOrderIds}
                theme={theme}
              />
            ))}
          </div>}
        </section>
      </div>
    </div>
  );
}
