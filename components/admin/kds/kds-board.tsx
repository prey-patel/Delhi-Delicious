'use client';

import {kitchenQueue} from '@/app/admin/kds/actions';
import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  CircleCheck,
  Bell,
  ChevronDown,
  LogOut,
  Layers,
  History,
  Lock,
  Unlock,
  WifiOff,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  RefreshCw,
  Sun,
  Moon,
} from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { createClient } from '@/lib/supabase/client';
import { logoutAdminAction } from '@/app/admin/actions';
import AdminLanguageSwitcher from '@/components/admin/admin-language-switcher';
import KdsOrderCard, { type KdsOrder } from './kds-order-card';
import KdsHistoryPanel from './kds-history-panel';
import KdsKioskModal from './kds-kiosk-modal';
import { kdsStartPreparingAction, kdsMarkReadyAction } from '@/app/admin/kds/actions';
import { useKdsAlerts, type KdsAlertControls } from '@/hooks/use-kds-alerts';
import { useScreenWakeLock } from '@/hooks/use-screen-wake-lock';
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
import {
  clearKdsTicketCache,
  loadKdsTicketCache,
  saveKdsTicketCache,
} from '@/lib/kds/offline-cache';
import {
  disableNativeKdsMode,
  enableNativeKdsMode,
  isNativeAndroidApp,
} from '@/lib/native/android-bridge';
import {refreshAlerts} from '@/lib/native/alert-client';
import type { ActiveAlertItem } from '@/app/api/notifications/active-alerts/route';
import NotificationPermissionCard from '@/components/admin/alerts/notification-permission-card';
import KdsAlertBanner from '@/components/admin/alerts/kds-alert-banner';

type Props = {
  initialOrders: KdsOrder[];
  userRole: string;
  canReadEvents?: boolean;
};

const POLL_INTERVAL = 30000;

export default function KdsBoard({ initialOrders, userRole, canReadEvents }: Props) {
  const router = useRouter();
  const t = useTranslations('kds');
  const pl = useLocale() === 'pl';
  const nativeAndroid = typeof window !== 'undefined' && isNativeAndroidApp();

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
  const [isOffline, setIsOffline] = useState(false);
  const [cachedAt, setCachedAt] = useState<Date | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [kioskActive, setKioskActive] = useState(false);
  const [kioskLockTaskActive, setKioskLockTaskActive] = useState(false);
  const [kioskModalOpen, setKioskModalOpen] = useState(false);
  const [pendingPostUnlockAction, setPendingPostUnlockAction] = useState<
    'none' | 'navigate_admin' | 'logout'
  >('none');

  const [isClient, setIsClient] = useState(false);
  useEffect(() => {
    setIsClient(true);
  }, []);

  const [kdsAudioState, setKdsAudioState] = useState<KdsAudioState>(
    nativeAndroid ? 'running' : 'suspended'
  );
  const [kdsAlarmUnackedCount, setKdsAlarmUnackedCount] = useState(0);
  const [kdsAlertControlsRef] = useState<{ current: KdsAlertControls | null }>(() => ({
    current: null,
  }));
  const [incompleteRetryState] = useState(() => ({ signature: '', count: 0 }));

  // Single authoritative wake lock (native KdsKioskPlugin on Android, browser WakeLock on web)
  useScreenWakeLock(!nativeAndroid);

  const [alarmOffline,setAlarmOffline]=useState(false);
  const [tickets,setTickets]=useState<Array<{id:string,status:string}>>(()=>initialOrders.filter(o=>o.status==='approved'));
  const [alarmTiming,setAlarmTiming]=useState({repeatSec:30,escalateSec:60,continuous:true,vibrate:true});
  const connectedRef=useRef(isConnected);
  useEffect(()=>{connectedRef.current=isConnected},[isConnected]);
  const ticketSignature=orders.filter(o=>o.status==='approved').map(o=>o.id).sort().join(',');
  const { soundEnabled, toggleSound, unlockAudio } = useKdsAlerts(tickets, {
    onAudioStateChange: setKdsAudioState,
    onUnacknowledgedChange: setKdsAlarmUnackedCount,
    controlsRef: kdsAlertControlsRef,
  },alarmTiming);

  const [theme, setTheme] = useState<'dark' | 'light'>('light');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [newOrderIds, setNewOrderIds] = useState<Set<string>>(new Set());
  const [unseenOrderIds, setUnseenOrderIds] = useState<Set<string>>(new Set());
  const knownOrderIdsRef = useRef<Set<string>>(new Set(initialOrders.map((o) => o.id)));

  // Enable Native Android KDS Always-On + Kiosk mode automatically on mount inside Android app
  useEffect(() => {
    if (!isNativeAndroidApp()) return;
    let mounted = true;
    void enableNativeKdsMode({ keepScreenOn: true, lockTask: true }).then((res) => {
      if (!mounted || !res) return;
      setKioskActive(res.active);
      setKioskLockTaskActive(res.lockTaskActive);
    });
    return () => {
      mounted = false;
    };
  }, []);

  // Load preferences & seed initial offline cache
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
    if (initialOrders.length > 0) {
      void saveKdsTicketCache(initialOrders);
    }
  }, [initialOrders]);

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

  const themeLabel =
    theme === 'dark'
      ? pl
        ? 'Tryb jasny'
        : 'Light mode'
      : pl
        ? 'Tryb ciemny'
        : 'Dark mode';

  const toggleFullscreen = useCallback(() => {
    setIsFullscreen((prev) => !prev);
  }, []);

  const latestLoad = useRef(0);
  const fetchOrders = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setIsOffline(true);
      const cached = await loadKdsTicketCache();
      if (cached) {
        setOrders(cached.orders);
        setCachedAt(new Date(cached.cachedAt));
      }
      return;
    }

    const request = ++latestLoad.current;
    try {
      const supabase = createClient();
      const rawAssembled = await kitchenQueue();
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

      const newIds: string[] = [];
      assembled.forEach((o) => {
        if (o.status === 'approved' && !knownOrderIdsRef.current.has(o.id)) {
          newIds.push(o.id);
        }
      });

      if (newIds.length > 0) {
        setUnseenOrderIds((prev) => {
          const next = new Set(prev);
          newIds.forEach((id) => next.add(id));
          return next;
        });

        const newIdsSet = new Set(newIds);
        setNewOrderIds(newIdsSet);
        setTimeout(() => setNewOrderIds(new Set()), 5000);
      }

      // Prune unseen IDs that are no longer approved
      const activeApprovedIds = new Set(
        assembled.filter((o) => o.status === 'approved').map((o) => o.id)
      );
      setUnseenOrderIds((prev) => {
        let changed = false;
        const next = new Set<string>();
        prev.forEach((id) => {
          if (activeApprovedIds.has(id)) next.add(id);
          else changed = true;
        });
        return changed ? next : prev;
      });

      knownOrderIdsRef.current = new Set(assembled.map((o) => o.id));
      setOrders(assembled);
      setIsOffline(false);
      setCachedAt(null);
      setLastUpdated(new Date());
      void saveKdsTicketCache(assembled);
    } catch (err) {
      console.error('KDS fetch error:', err);
      setIsOffline(true);
      const cached = await loadKdsTicketCache();
      if (cached && request === latestLoad.current) {
        setOrders(cached.orders);
        setCachedAt(new Date(cached.cachedAt));
      }
    }
  }, []);

  useEffect(() => {
    let disposed=false, busy=false;
    async function check(){
      if(disposed||busy||!navigator.onLine)return;
      busy=true;
      try{
        const result=await refreshAlerts('kds',()=>!disposed,soundEnabled);
        if(!result || disposed)return;
        setAlarmOffline(false);
        setAlarmTiming({repeatSec:result.repeatSec,escalateSec:result.escalateSec,continuous:result.config.continuous!==false,vibrate:result.config.vibrate!==false});
        setTickets(result.alerts.filter(a=>a.kind==='approved-kds').map(a=>({id:a.entityId,status:'approved'})));
      }
      catch{ if(!disposed)setAlarmOffline(true); }
      finally{busy=false}
    }
    void check();
    let ticks=0;
    const timer=setInterval(()=>{
      ticks++;
      if(!ticketSignature && connectedRef.current && ticks%2===1)return;
      void check();
    },15000);
    window.addEventListener('online',check);
    window.addEventListener('focus',check);
    return ()=>{disposed=true;clearInterval(timer);window.removeEventListener('online',check);window.removeEventListener('focus',check)};
  }, [soundEnabled,ticketSignature]);

  // Follow-up sync for split order/item inserts
  useEffect(() => {
    if (isOffline || !hasIncompleteActiveOrderItems(orders)) {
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
  }, [orders, isOffline, fetchOrders, incompleteRetryState]);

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
    const markOffline = () => {
      setIsOffline(true);
      void loadKdsTicketCache().then((cached) => {
        if (cached) setCachedAt(new Date(cached.cachedAt));
      });
    };

    window.addEventListener('online', syncNow);
    window.addEventListener('offline', markOffline);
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

    return () => {
      authListener.subscription.unsubscribe();
      window.removeEventListener('online', syncNow);
      window.removeEventListener('offline', markOffline);
      window.removeEventListener('focus', syncNow);
      if (bc) bc.close();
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
      pending = setTimeout(() => {
        pending = undefined;
        runSync();
      }, 120);
    };
    const channel = supabase
      .channel('kds-orders')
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

    const pollInterval = setInterval(() => {
      if (document.hidden) return;
      if (!connected) {
        supabase.realtime.connect();
        runSync();
      } else if (!canReadEvents || Date.now() - lastSyncAt >= KDS_REALTIME_SAFETY_HEARTBEAT_MS) {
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
      void supabase.removeChannel(channel);
      clearInterval(pollInterval);
    };
  }, [fetchOrders]);

  const handleRefresh = () => {
    void fetchOrders();
  };

  const handleAcknowledgeSingleOrder = useCallback((orderId: string) => {
    kdsAlertControlsRef.current?.acknowledgeOrder(orderId);
    setUnseenOrderIds((prev) => {
      if (!prev.has(orderId)) return prev;
      const next = new Set(prev);
      next.delete(orderId);
      return next;
    });
  }, [kdsAlertControlsRef]);

  const applyOptimisticStatus = useCallback(
    async (
      orderId: string,
      nextStatus: 'preparing' | 'ready_for_pickup',
      serverAction: (id: string) => Promise<{ success: boolean; error?: string }>
    ) => {
      if (isOffline) {
        setErrorMessage(
          pl
            ? 'Brak połączenia z internetem. Zapisywanie jest wstrzymane do odzyskania sieci.'
            : 'Device is offline. Ticket updates will resume once connection returns.'
        );
        return;
      }
      if (inFlightOrderIdsRef.current.has(orderId) || pendingOrderIds.has(orderId)) return;
      inFlightOrderIdsRef.current.add(orderId);

      setErrorMessage(null);
      const now = new Date().toISOString();
      const snapshot = orders.find((o) => o.id === orderId);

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
          setTickets(prev=>prev.filter(ticket=>ticket.id!==orderId));
          if (typeof BroadcastChannel !== 'undefined') {
            try {
              const bc = new BroadcastChannel('dd-kds-sync');
              bc.postMessage({ type: 'order-updated', orderId, status: nextStatus });
              bc.close();
            } catch {
              // Ignore BroadcastChannel restriction in private browsing
            }
          }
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
    [orders, pendingOrderIds, fetchOrders, t, isOffline, pl, kdsAlertControlsRef]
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

  const requestKioskUnlock = (action: 'none' | 'navigate_admin' | 'logout') => {
    setPendingPostUnlockAction(action);
    setKioskModalOpen(true);
  };

  const handleKioskToggle = async () => {
    if (kioskActive) {
      requestKioskUnlock('none');
      return;
    }
    const res = await enableNativeKdsMode({ keepScreenOn: true, lockTask: true });
    if (res) {
      setKioskActive(res.active);
      setKioskLockTaskActive(res.lockTaskActive);
    }
  };

  const handleKioskUnlocked = async () => {
    setKioskModalOpen(false);
    await disableNativeKdsMode();
    setKioskActive(false);
    setKioskLockTaskActive(false);

    if (pendingPostUnlockAction === 'navigate_admin') {
      router.push('/admin');
    } else if (pendingPostUnlockAction === 'logout') {
      await clearKdsTicketCache();
      await logoutAdminAction();
    }
    setPendingPostUnlockAction('none');
  };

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
      onClick={unlockAudio}
      data-night={theme === 'dark'}
      className={`cookboard notranslate ${
        isFullscreen
          ? `fixed inset-0 z-50 overflow-auto p-3 sm:p-4 transition-colors duration-300 ${
              theme === 'light'
                ? 'admin-theme bg-background text-foreground'
                : 'bg-[#231711] text-white'
            }`
          : ''
      }`}
      translate="no"
    >
      <header className="folio-title kitchen-heading">
        <div>
          {userRole !== 'kitchen' &&
            (kioskActive ? (
              <button
                type="button"
                onClick={() => requestKioskUnlock('navigate_admin')}
                aria-label={pl ? 'Odblokuj i wróć' : 'Unlock to exit KDS'}
              >
                <ArrowLeft size={20} />
              </button>
            ) : (
              <Link href="/admin" aria-label={pl ? 'Panel' : 'Overview'}>
                <ArrowLeft size={20} />
              </Link>
            ))}
          <h1>{pl ? 'Kuchnia' : 'Kitchen'}</h1>
          <span className="folio-live" data-live={isConnected && !isOffline}>
            {isOffline
              ? pl
                ? 'Offline (kopia)'
                : 'Offline (Cached)'
              : isConnected
                ? (pl?'Połączono':'Connected')
                : t('reconnecting')}
          </span>
          {nativeAndroid && (
            <button
              type="button"
              onClick={() => void handleKioskToggle()}
              className={`ml-1 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-bold border transition-colors ${
                kioskActive
                  ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'border-border bg-muted/50 text-muted-foreground'
              }`}
              title={
                kioskActive
                  ? pl
                    ? 'Tryb kiosku aktywny — dotknij aby odblokować'
                    : 'Kiosk lock active — tap to unlock'
                  : pl
                    ? 'Włącz tryb kiosku'
                    : 'Enable Kiosk lock'
              }
            >
              {kioskActive ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>
                {kioskActive
                  ? kioskLockTaskActive
                    ? 'Kiosk Lock'
                    : 'Always-On'
                  : pl
                    ? 'Odblokowany'
                    : 'Unlocked'}
              </span>
            </button>
          )}
        </div>
        <div>
          <small className="hidden sm:inline">
            {pl ? 'Aktualizacja' : 'Updated'} {lastUpdated ? formatTime(lastUpdated) : ''}
          </small>
          {userRole === 'kitchen' && !kioskActive && <button type="button" className="p-2 rounded-lg border" onClick={()=>router.push('/admin/workforce')}>{pl?'Czas pracy':'My shift'}</button>}
          {userRole === 'kitchen' && <AdminLanguageSwitcher />}
          {userRole === 'kitchen' &&
            (kioskActive ? (
              <button
                type="button"
                onClick={() => requestKioskUnlock('logout')}
                className="p-2 rounded-lg border border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
                aria-label={pl ? 'Wyloguj się' : 'Sign out'}
                title={pl ? 'Wyloguj się' : 'Sign out'}
              >
                <LogOut className="w-4 h-4" />
              </button>
            ) : (
              <form
                action={async () => {
                  await clearKdsTicketCache();
                  await logoutAdminAction();
                }}
              >
                <button
                  type="submit"
                  className="p-2 rounded-lg border border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
                  aria-label={pl ? 'Wyloguj się' : 'Sign out'}
                  title={pl ? 'Wyloguj się' : 'Sign out'}
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </form>
            ))}

          <button
            onClick={handleRefresh}
            className="p-2 rounded-lg border border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
            aria-label={t('refresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            onClick={toggleSound}
            aria-pressed={soundEnabled}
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

          <button
            onClick={toggleTheme}
            className="p-2 rounded-lg border border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
            aria-label={themeLabel}
            title={themeLabel}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-500" />
            ) : (
              <Moon className="w-4 h-4 text-primary" />
            )}
          </button>

          <button
            onClick={toggleFullscreen}
            className="p-2 rounded-lg border border-border dark:border-white/10 hover:bg-muted dark:hover:bg-white/5 text-muted-foreground hover:text-foreground dark:hover:text-white transition-colors focus:outline-none focus:ring-2 focus:ring-primary"
            aria-label={isFullscreen ? t('exitFullscreen') : t('fullscreen')}
          >
            {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Offline Banner */}
      {isOffline && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/15 px-4 py-3 text-sm font-semibold text-amber-900 dark:text-amber-200"
        >
          <span className="flex items-center gap-2">
            <WifiOff className="w-4 h-4 shrink-0" />
            <span>
              {pl
                ? `Tryb offline — wyświetlane są zapisane zlecenia${cachedAt ? ` (${formatTime(cachedAt)})` : ''}. Ponowna synchronizacja nastąpi automatycznie.`
                : `Offline — showing cached kitchen tickets${cachedAt ? ` (synced ${formatTime(cachedAt)})` : ''}. Automatic reconciliation will run on reconnect.`}
            </span>
          </span>
          <button
            type="button"
            onClick={handleRefresh}
            className="rounded-lg border border-amber-600/40 px-3 py-1 text-xs font-bold"
          >
            {t('refresh')}
          </button>
        </div>
      )}

      {/* Error Alert */}
      {errorMessage && (
        <div className="kitchen-error" role="alert">
          {errorMessage}
          <button onClick={() => setErrorMessage(null)} className="ml-3 underline hover:no-underline">
            {t('dismiss')}
          </button>
        </div>
      )}

      {/* Urgent / Actionable Alert Banners only (keeps board compact) */}
      {((isClient && !nativeAndroid && soundEnabled && kdsAudioState !== 'running') ||
        Math.max(unseenOrderIds.size, kdsAlarmUnackedCount) > 0) && (
        <div className={`${isFullscreen ? 'mx-2 sm:mx-4' : 'mx-0'} mb-2 space-y-2`}>
          {isClient && !nativeAndroid && soundEnabled && kdsAudioState !== 'running' && (
            <div className="kitchen-audio-unlock" role="status" aria-live="polite">
              <span className="flex items-center gap-1.5">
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

          <KdsAlertBanner
            unseenCount={Math.max(unseenOrderIds.size, kdsAlarmUnackedCount)}
            onMarkSeen={() => {
              kdsAlertControlsRef.current?.acknowledgeAll();
              setUnseenOrderIds(new Set());
            }}
          />
        </div>
      )}

      {alarmOffline && <p role="alert">{pl?"Brak synchronizacji alarmów":"Alarm sync unavailable"}</p>}
      <div className="kitchen-queue">
        <div className="kitchen-controls">
          <nav aria-label={pl ? 'Etap przygotowania' : 'Ticket stage'}>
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
                <History size={15} aria-hidden="true" />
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
              <Layers size={15} />
              <span>{groupByTable ? t('groupByTable') : t('separateTickets')}</span>
            </button>
          )}
          {soundEnabled && (nativeAndroid || kdsAudioState === 'running') && (
            <button
              type="button"
              className="kitchen-test-bell"
              onClick={() => void kdsAlertControlsRef.current?.testBell()}
              title={
                nativeAndroid
                  ? pl
                    ? 'Natywny alarm KDS aktywny'
                    : 'Native Always-On KDS Alarm Ready'
                  : t('soundOn')
              }
            >
              <Volume2 size={15} />
              <span>{t('testSound')}</span>
            </button>
          )}
          <details>
            <summary title={pl ? 'Dźwięk i powiadomienia' : 'Sound and notifications'}>
              <Bell size={15} />
              <span>{pl ? 'Alerty' : 'Alerts'}</span>
              <ChevronDown size={15} />
            </summary>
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
          ) : visibleGroups.length === 0 ? (
            <div className="kitchen-clear" role="status">
              {isConnected && !isOffline ? <CircleCheck size={52} strokeWidth={2} /> : <WifiOff size={52} />}
              <h2>
                {isOffline
                  ? pl
                    ? 'Brak zapisanych zleceń offline'
                    : 'No cached tickets offline'
                  : !isConnected
                    ? t('reconnecting')
                    : lane === 'all'
                      ? pl
                        ? 'Brak aktywnych zamówień'
                        : 'No active tickets'
                      : lane === 'preparing'
                        ? t('noPreparingOrders')
                        : t('noNewOrders')}
              </h2>
              {!isConnected ? (
                <button onClick={handleRefresh}>{t('refresh')}</button>
              ) : lane === 'all' ? (
                <p>
                  {pl
                    ? 'Potwierdzone zamówienia pojawią się tutaj automatycznie.'
                    : 'Confirmed orders appear here automatically.'}
                </p>
              ) : (
                <button onClick={() => setLane('all')}>
                  {pl ? 'Wszystkie zamówienia' : 'View all tickets'}
                </button>
              )}
            </div>
          ) : (
            <div className="folio-cards">
              {visibleGroups.map((group) => (
                <KdsOrderCard
                  key={group.groupKey}
                  group={group}
                  onStartPreparing={handleStartPreparing}
                  onMarkReady={handleMarkReady}
                  onAcknowledgeOrder={handleAcknowledgeSingleOrder}
                  isOffline={isOffline}
                  pendingOrderIds={pendingOrderIds}
                  newOrderIds={newOrderIds}
                  unseenOrderIds={unseenOrderIds}
                  theme={theme}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      <KdsKioskModal
        open={kioskModalOpen}
        onClose={() => {
          setKioskModalOpen(false);
          setPendingPostUnlockAction('none');
        }}
        onUnlocked={() => void handleKioskUnlocked()}
      />
    </div>
  );
}
