'use client';

import { useEffect, useState, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale } from 'next-intl';
import {
  BellRing,
  CheckCircle2,
  ChefHat,
  Clock3,
  CreditCard,
  RotateCcw,
  Utensils,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  handleService,
  markDineInOrderServedAction,
  serviceBoard,
} from '@/app/admin/tables/service';
import { closeTableSessionAction } from '@/app/admin/tables/actions';
import { menuName } from '@/lib/admin/menu-name';
import { playKitchenBellAlarm, playWakePulse } from '@/lib/kds/sound';
import { isNativeAndroidApp } from '@/lib/native/android-bridge';
import { createClient } from '@/lib/supabase/client';
import { money, serviceLabels } from '@/lib/table-service';
import { canSettleWaiterTable, type WaiterTableRow } from '@/lib/tables/waiter-board';

const STATE_LABELS: Record<WaiterTableRow['state'], [string, string]> = {
  disabled: ['Inactive', 'Nieaktywny'],
  free: ['Available', 'Wolny'],
  occupied: ['Occupied', 'Zajęty'],
  reserved: ['Reserved', 'Rezerwacja'],
  payment: ['Bill requested', 'Prośba o rachunek'],
};

type FloorFilter = 'all' | 'attention' | 'occupied' | 'free';

export default function ServiceBoard() {
  const router = useRouter();
  const locale = useLocale();
  const pl = locale === 'pl';
  const t = (en: string, pol: string) => (pl ? pol : en);

  const [board, setBoard] = useState<Awaited<ReturnType<typeof serviceBoard>> | null>(null);
  const [offline, setOffline] = useState(false);
  const [rtConnected, setRtConnected] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [busyId, setBusyId] = useState<string>('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [filter, setFilter] = useState<FloorFilter>('all');
  const [tender,setTender]=useState('recorded')
  const [settleTarget, setSettleTarget] = useState<WaiterTableRow | null>(null);

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('waiter_sound_v1') !== 'false';
  });

  const audioCtxRef = useRef<AudioContext | null>(null);
  const previousSessionsRef = useRef<string | null>(null);
  const knownReadyIdsRef = useRef<Set<string> | null>(null);
  const knownCallIdsRef = useRef<Set<string> | null>(null);
  const versionRef = useRef(0);
  const supabaseRef = useRef<ReturnType<typeof createClient> | null>(null);

  const unlockAudio = useCallback(() => {
    if (typeof window === 'undefined' || isNativeAndroidApp()) return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioCtx();
      }
      if (audioCtxRef.current.state === 'suspended' || (audioCtxRef.current.state as string) === 'interrupted') {
        void audioCtxRef.current.resume().then(() => {
          if (audioCtxRef.current) playWakePulse(audioCtxRef.current);
        });
      }
    } catch {
      // Audio context creation may fail prior to user gesture
    }
  }, []);

  const chimeWaiter = useCallback(() => {
    if (isNativeAndroidApp() || !soundEnabled || !audioCtxRef.current) return;
    if (audioCtxRef.current.state !== 'running') {
      void audioCtxRef.current.resume().catch(() => {});
      return;
    }
    playKitchenBellAlarm(audioCtxRef.current, { volume: 0.72, escalated: false });
  }, [soundEnabled]);

  const refresh = useCallback(async () => {
    if (typeof document !== 'undefined' && document.hidden) return;
    const seq = ++versionRef.current;
    try {
      const data = await serviceBoard();
      if (seq !== versionRef.current) return;

      const sessionSig = JSON.stringify(data.rows.map((r) => [r.id, r.session]));
      if (previousSessionsRef.current !== null && sessionSig !== previousSessionsRef.current) {
        router.refresh();
      }
      previousSessionsRef.current = sessionSig;

      const nextReadyIds = new Set(data.readyPass.map((p) => p.orderId));
      const nextCallIds = new Set(data.rows.flatMap((r) => r.calls.map((c) => c.id)));

      if (knownReadyIdsRef.current !== null && knownCallIdsRef.current !== null) {
        const hasNewReady = data.readyPass.some((p) => !knownReadyIdsRef.current!.has(p.orderId));
        const hasNewCall = data.rows.some((r) =>
          r.calls.some((c) => !knownCallIdsRef.current!.has(c.id))
        );
        if (hasNewReady || hasNewCall) {
          chimeWaiter();
        }
      }

      knownReadyIdsRef.current = nextReadyIds;
      knownCallIdsRef.current = nextCallIds;
      setBoard(data);
      setOffline(false);
      setNow(Date.now());
    } catch {
      setOffline(true);
    }
  }, [router, chimeWaiter]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      void refresh();
    }, 6000);
    const onVis = () => {
      if (!document.hidden) void refresh();
    };
    document.addEventListener('visibilitychange', onVis);

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [refresh]);

  useEffect(() => {
    if (!supabaseRef.current) {
      supabaseRef.current = createClient();
    }
    const supabase = supabaseRef.current;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const channel = supabase
      .channel('waiter-floor-dinein-orders')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders', filter: 'order_type=eq.dine_in' },
        () => {
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => {
            void refresh();
          }, 220);
        }
      )
      .subscribe((status) => {
        setRtConnected(status === 'SUBSCRIBED');
      });

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      void supabase.removeChannel(channel);
    };
  }, [refresh]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && settleTarget) {
        setSettleTarget(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [settleTarget]);

  const toggleSound = () => {
    unlockAudio();
    const next = !soundEnabled;
    setSoundEnabled(next);
    if (typeof window !== 'undefined') {
      localStorage.setItem('waiter_sound_v1', String(next));
    }
  };

  const handleMarkServed = async (orderId: string, referenceCode: string) => {
    unlockAudio();
    setBusyId(`serve:${orderId}`);
    setActionError(null);
    setActionNotice(null);
    try {
      const res = await markDineInOrderServedAction(orderId);
      if (!res.success) {
        setActionError(res.error || t('Could not mark order served.', 'Nie udało się oznaczyć podania.'));
        return;
      }
      setActionNotice(t(`#${referenceCode} marked served (check kept open).`, `#${referenceCode} oznaczono jako podane.`));
      await refresh();
    } catch {
      setActionError(t('Connection error while marking served.', 'Błąd połączenia.'));
    } finally {
      setBusyId('');
    }
  };

  const handleConfirmSettle = async () => {
    if (!settleTarget || !settleTarget.session) return;
    unlockAudio();
    setBusyId(`settle:${settleTarget.id}`);
    setActionError(null);
    setActionNotice(null);

    try {
      const res = await closeTableSessionAction(settleTarget.session, settleTarget.unpaidOrderIds,tender);
      if (!res.success) {
        setActionError(res.error || t('Could not settle table.', 'Nie udało się zamknąć stolika.'));
        return;
      }
      const closedNum = settleTarget.number;
      setSettleTarget(null);
      setActionNotice(
        t(`Table #${closedNum} paid and closed.`, `Stolik #${closedNum} opłacony i zamknięty.`)
      );
      await refresh();
      router.refresh();
    } catch {
      setActionError(t('Connection error while closing table.', 'Błąd zamykania stolika.'));
    } finally {
      setBusyId('');
    }
  };

  const minutesAgo = (time: string) => Math.max(0, Math.floor((now - Date.parse(time)) / 60000));

  const rows = board?.rows || [];
  const readyPass = board?.readyPass || [];
  const queue = rows
    .flatMap((row) => row.calls.map((call) => ({ ...call, number: row.number, row })))
    .sort((a, b) => a.created.localeCompare(b.created));

  const occupiedCount = rows.filter((r) => Boolean(r.session)).length;
  const attentionRows = rows.filter(
    (r) => Boolean(r.session) || r.readyOrders.length > 0 || r.calls.length > 0 || r.reserved
  );

  const visibleRows = rows.filter((row) => {
    if (filter === 'attention') {
      return Boolean(row.session) || row.readyOrders.length > 0 || row.calls.length > 0 || row.reserved;
    }
    if (filter === 'occupied') return Boolean(row.session);
    if (filter === 'free') return row.is_active && !row.session;
    return true;
  });

  const getOrderStageBadge = (status: string) => {
    if (status === 'ready_for_pickup') {
      return {
        label: t('Ready to serve', 'Gotowe do podania'),
        cls: 'bg-emerald-100 text-emerald-800 border-emerald-300',
      };
    }
    if (status === 'preparing') {
      return {
        label: t('Preparing', 'W przygotowaniu'),
        cls: 'bg-amber-100 text-amber-800 border-amber-300',
      };
    }
    if (status === 'completed' || status === 'delivered') {
      return {
        label: t('Served', 'Podano'),
        cls: 'bg-slate-100 text-slate-700 border-slate-300',
      };
    }
    return {
      label: t('Confirmed', 'Potwierdzone'),
      cls: 'bg-orange-100 text-orange-800 border-orange-300',
    };
  };

  return (
    <section
      className="space-y-6 text-left"
      onPointerDown={unlockAudio}
    >
      {/* Header & Live Toolbar */}
      <div className="rounded-2xl border bg-white p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2.5">
              <BellRing size={22} className="text-primary" />
              <h2 className="font-serif text-2xl font-bold text-foreground">
                {t('Waiter & Floor Service', 'Obsługa sali i kelner')}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold border ${
                  offline
                    ? 'bg-red-50 text-red-700 border-red-200'
                    : rtConnected
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${offline ? 'bg-red-500' : rtConnected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                {offline ? t('Reconnecting', 'Łączenie') : t('Live', 'Na żywo')}
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {t(
                'Mark kitchen dishes served without closing payment, then settle the full table check when guests pay.',
                'Oznaczaj dania jako podane bez przedwczesnego rozliczania płatności, a cały rachunek rozlicz na koniec wizyty.'
              )}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleSound}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold min-h-10 cursor-pointer transition-colors ${
                soundEnabled
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200 hover:bg-emerald-100'
                  : 'bg-muted text-muted-foreground border-border hover:bg-muted/80'
              }`}
            >
              {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
              {soundEnabled ? t('Sound On', 'Dźwięk wł.') : t('Muted', 'Wyciszono')}
            </button>
            <button
              type="button"
              onClick={() => void refresh()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-border bg-white px-3 py-2 text-xs font-bold text-foreground hover:bg-muted min-h-10 cursor-pointer"
            >
              <RotateCcw size={15} />
              {t('Refresh', 'Odśwież')}
            </button>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className={`rounded-xl border p-3 ${readyPass.length > 0 ? 'border-emerald-300 bg-emerald-50' : 'border-border bg-muted/20'}`}>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t('Ready to serve', 'Do wydania')}
            </span>
            <strong className={`text-xl font-mono font-black ${readyPass.length > 0 ? 'text-emerald-800' : 'text-foreground'}`}>
              {readyPass.length}
            </strong>
          </div>
          <div className={`rounded-xl border p-3 ${queue.length > 0 ? 'border-amber-300 bg-amber-50' : 'border-border bg-muted/20'}`}>
            <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t('Service calls', 'Wezwania')}
            </span>
            <strong className={`text-xl font-mono font-black ${queue.length > 0 ? 'text-amber-800' : 'text-foreground'}`}>
              {queue.length}
            </strong>
          </div>
          <div className="rounded-xl border border-border bg-muted/20 p-3">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              {t('Active tables', 'Zajęte stoliki')}
            </span>
            <strong className="text-xl font-mono font-black text-foreground">
              {occupiedCount}
            </strong>
          </div>
        </div>

        {actionError && (
          <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800 font-medium flex items-center justify-between gap-2">
            <span>{actionError}</span>
            <button type="button" onClick={() => setActionError(null)} className="text-red-700 hover:opacity-70">
              <X size={16} />
            </button>
          </div>
        )}
        {actionNotice && (
          <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 font-medium flex items-center justify-between gap-2">
            <span>{actionNotice}</span>
            <button type="button" onClick={() => setActionNotice(null)} className="text-emerald-700 hover:opacity-70">
              <X size={16} />
            </button>
          </div>
        )}
        {offline && (
          <p role="alert" className="text-sm font-medium text-red-700">
            {t('Update failed. Retrying…', 'Błąd odświeżania. Ponawianie…')}
          </p>
        )}
      </div>

      {/* Strip 1: Ready at Kitchen Pass */}
      {readyPass.length > 0 && (
        <div className="rounded-2xl border-2 border-emerald-400 bg-emerald-50/70 p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-serif text-xl font-bold text-emerald-950">
              <Utensils size={20} className="text-emerald-700" />
              {t('Kitchen Pass · Ready to Serve', 'Wydawka kuchni · Gotowe do podania')} · {readyPass.length}
            </h3>
          </div>
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {readyPass.map((ticket) => {
              const isBusy = busyId === `serve:${ticket.orderId}`;
              return (
                <article
                  key={ticket.orderId}
                  className="rounded-xl border border-emerald-200 bg-white p-4 shadow-sm flex flex-col justify-between gap-3"
                >
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 text-white px-2.5 py-1 text-xs font-extrabold uppercase tracking-wider">
                        {t(`Table #${ticket.tableNumber}`, `Stolik #${ticket.tableNumber}`)}
                      </span>
                      <span className="font-mono text-xs font-bold text-muted-foreground">
                        #{ticket.referenceCode} · {minutesAgo(ticket.readyAt)} min
                      </span>
                    </div>
                    <p className="text-xs font-semibold text-muted-foreground">
                      {t('Guest:', 'Gość:')} <span className="text-foreground">{ticket.guestFirstName}</span>
                    </p>
                    <ul className="space-y-1 border-t border-border pt-2 text-sm">
                      {ticket.items.map((item) => (
                        <li key={item.id} className="flex items-baseline gap-2">
                          <span className="font-mono font-bold text-emerald-800">{item.quantity}×</span>
                          <span className="font-medium text-foreground">
                            {menuName(locale, item.item_name_en, item.item_name_pl)}
                          </span>
                        </li>
                      ))}
                    </ul>
                    {ticket.customerNotes && (
                      <p className="rounded-lg bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-xs text-amber-900">
                        {ticket.customerNotes}
                      </p>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={Boolean(busyId)}
                    onClick={() => void handleMarkServed(ticket.orderId, ticket.referenceCode)}
                    className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-sm py-2.5 px-4 min-h-11 cursor-pointer disabled:opacity-50"
                  >
                    <CheckCircle2 size={17} />
                    {isBusy ? t('Saving…', 'Zapisywanie…') : t('Mark Served to Table', 'Podano do stolika')}
                  </button>
                </article>
              );
            })}
          </div>
        </div>
      )}

      {/* Strip 2: Waiter / Water / Bill Calls */}
      {queue.length > 0 && (
        <div className="rounded-2xl border bg-white p-4 sm:p-5 space-y-3">
          <h3 className="flex items-center gap-2 font-serif text-xl font-bold text-foreground">
            <BellRing size={20} className="text-primary" />
            {t('Guest Requests', 'Prośby gości')} · {queue.length}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t(
              'Requests turn red after 5 min. Clearing a bill request keeps the table open until paid below.',
              'Po 5 min prośby zmieniają kolor na czerwony. Zamknięcie prośby o rachunek nie rozlicza stolika.'
            )}
          </p>
          <div aria-live="polite" className="grid gap-3 lg:grid-cols-2">
            {queue.map((r) => (
              <article
                key={r.id}
                className={
                  'space-y-2.5 rounded-xl border p-4 ' +
                  (minutesAgo(r.created) >= 5
                    ? 'border-red-400 bg-red-50'
                    : 'border-orange-200 bg-orange-50')
                }
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-base">
                    #{r.number} · {serviceLabels[r.kind][pl ? 1 : 0]}
                  </strong>
                  <span className="flex items-center gap-1 text-sm font-mono font-bold">
                    <Clock3 size={15} />
                    {minutesAgo(r.created)} min
                  </span>
                </div>
                {r.details.shares?.map((value, i) => (
                  <p key={i} className="text-sm">
                    {t('Guest', 'Osoba')} {i + 1} · <strong>{money(value)}</strong>{' '}
                    {r.details.units
                      ?.filter((u) => u.seat === i)
                      .map((u) => (pl ? u.pl : u.en))
                      .join(', ')}
                  </p>
                ))}
                {r.details.total && (
                  <p className="text-sm font-semibold">
                    {t('Requested bill amount', 'Kwota rachunku')}: <strong>{money(r.details.total)}</strong>
                  </p>
                )}
                {r.state === 'accepted' && (
                  <p className="text-xs font-bold uppercase tracking-wider text-primary">
                    {t('In progress', 'W realizacji')}
                  </p>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    className="rounded-xl bg-primary hover:bg-primary/90 px-4 py-2 text-xs font-bold text-white min-h-10 cursor-pointer disabled:opacity-50"
                    disabled={Boolean(busyId)}
                    onClick={async () => {
                      unlockAudio();
                      setBusyId(r.id);
                      try {
                        await handleService(r.id, r.state === 'accepted');
                        await refresh();
                      } catch {
                        setOffline(true);
                      } finally {
                        setBusyId('');
                      }
                    }}
                  >
                    {r.state === 'waiting'
                      ? t('Accept', 'Przyjmij')
                      : r.kind === 'bill'
                      ? t('Clear Request (Keep Open)', 'Zamknij prośbę (otwarty stolik)')
                      : t('Done', 'Gotowe')}
                  </button>
                  {r.kind === 'bill' && r.row.session && (
                    <button
                      type="button"
                      disabled={Boolean(busyId) || !canSettleWaiterTable(r.row)}
                      onClick={()=>{setTender('recorded');setSettleTarget(r.row)}}
                      className="rounded-xl bg-emerald-700 hover:bg-emerald-800 px-4 py-2 text-xs font-bold text-white min-h-10 cursor-pointer disabled:opacity-50"
                      title={
                        !canSettleWaiterTable(r.row)
                          ? t('Finish active kitchen rounds first', 'Poczekaj na zakończenie aktywnych dań w kuchni')
                          : undefined
                      }
                    >
                      {t('Paid & Close Table', 'Opłacono · zamknij stolik')} ({money(r.row.balanceDueGrosz)})
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </div>
      )}

      {/* Strip 3: Live Tables & Checks */}
      <div className="rounded-2xl border bg-white p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 font-serif text-xl font-bold text-foreground">
            <ChefHat size={20} className="text-primary" />
            {t('Live Floor & Table Checks', 'Stoliki i otwarte rachunki')}
          </h3>

          <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('Filter tables', 'Filtruj stoliki')}>
            {(
              [
                ['all', t('All', 'Wszystkie'), rows.length],
                ['attention', t('Active / Attention', 'Aktywne'), attentionRows.length],
                ['occupied', t('Occupied', 'Zajęte'), occupiedCount],
                ['free', t('Available', 'Wolne'), rows.filter((r) => r.is_active && !r.session).length],
              ] as const
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className={`rounded-xl border px-3 py-1.5 text-xs font-bold min-h-9 cursor-pointer transition-colors ${
                  filter === key
                    ? 'bg-foreground text-background border-foreground'
                    : 'bg-background text-foreground border-border hover:bg-muted'
                }`}
              >
                {label} <span className="opacity-70 ml-1">{count}</span>
              </button>
            ))}
          </div>
        </div>

        {!board && !offline ? (
          <p className="text-sm text-muted-foreground py-4">{t('Loading floor status…', 'Wczytywanie stanu sali…')}</p>
        ) : visibleRows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">
            {t('No tables match this filter.', 'Brak stolików spełniających ten filtr.')}
          </p>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleRows.map((row) => {
              const hasActiveCheck = Boolean(row.session);
              const settleReady = canSettleWaiterTable(row);

              return (
                <article
                  key={row.id}
                  className={`rounded-2xl border p-4 flex flex-col justify-between gap-3 ${
                    !row.is_active
                      ? 'bg-muted/40 border-border opacity-60'
                      : row.readyOrders.length > 0
                      ? 'bg-emerald-50/40 border-emerald-300'
                      : row.state === 'payment'
                      ? 'bg-orange-50 border-orange-300'
                      : hasActiveCheck
                      ? 'bg-amber-50/30 border-amber-200'
                      : 'bg-white border-border'
                  }`}
                >
                  <div className="space-y-3">
                    {/* Card Header */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <strong className="font-serif text-xl text-foreground">#{row.number}</strong>
                          <span className="text-xs font-semibold text-muted-foreground">
                            {row.section} · {row.capacity}p
                          </span>
                        </div>
                        <p className="text-xs font-bold uppercase tracking-wider mt-0.5 text-primary">
                          {STATE_LABELS[row.state][pl ? 1 : 0]}
                          {row.reserved && row.session ? ` · ${STATE_LABELS.reserved[pl ? 1 : 0]}` : ''}
                        </p>
                      </div>
                      {row.started && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-background border border-border px-2 py-1 text-xs font-mono font-bold text-foreground">
                          <Clock3 size={13} />
                          {minutesAgo(row.started)}m
                        </span>
                      )}
                    </div>

                    {hasActiveCheck && (
                      <>
                        {/* Guest + Kitchen Summary */}
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs border-t border-border pt-2">
                          <span>
                            {t('Guest:', 'Gość:')} <strong className="text-foreground">{row.guestName}</strong>
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {row.unfinishedCount > 0 && (
                              <span className="rounded-full bg-amber-100 text-amber-800 px-2 py-0.5 text-[11px] font-bold">
                                {t(`${row.unfinishedCount} in kitchen`, `${row.unfinishedCount} w kuchni`)}
                              </span>
                            )}
                            {row.readyOrders.length > 0 && (
                              <span className="rounded-full bg-emerald-100 text-emerald-800 px-2 py-0.5 text-[11px] font-bold">
                                {t(`${row.readyOrders.length} ready`, `${row.readyOrders.length} gotowe`)}
                              </span>
                            )}
                            {row.servedCount > 0 && (
                              <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-0.5 text-[11px] font-bold">
                                {t(`${row.servedCount} served`, `${row.servedCount} podane`)}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Rounds List */}
                        {row.orders.length === 0 ? (
                          <p className="text-xs italic text-muted-foreground">
                            {t('Seated · no orders placed yet', 'Goście przy stoliku · brak jeszcze zamówień')}
                          </p>
                        ) : (
                          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                            {row.orders.map((order) => {
                              const badge = getOrderStageBadge(order.status);
                              const isPaid = order.payment_status === 'paid';
                              return (
                                <div
                                  key={order.id}
                                  className="rounded-xl border border-border bg-white p-2.5 text-xs space-y-1.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                                    <span className="font-mono font-bold text-foreground">
                                      #{order.reference_code}
                                    </span>
                                    <div className="flex flex-wrap items-center gap-1">
                                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.cls}`}>
                                        {badge.label}
                                      </span>
                                      <span
                                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                                          isPaid
                                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                            : 'bg-amber-50 text-amber-800 border-amber-200'
                                        }`}
                                      >
                                        {isPaid ? t('Paid ✓', 'Opłacone ✓') : t('Unpaid', 'Nieopłacone')}
                                      </span>
                                      <span className="font-mono font-bold text-foreground ml-1">
                                        {money(Math.round(Number(order.total_amount) * 100))}
                                      </span>
                                    </div>
                                  </div>
                                  <div className="text-[11px] text-muted-foreground">
                                    {order.items
                                      .map((it) => `${it.quantity}× ${menuName(locale, it.item_name_en, it.item_name_pl)}`)
                                      .join(', ')}
                                  </div>
                                  {order.status === 'ready_for_pickup' && (
                                    <button
                                      type="button"
                                      disabled={Boolean(busyId)}
                                      onClick={() => void handleMarkServed(order.id, order.reference_code)}
                                      className="w-full rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold py-1.5 px-2.5 text-[11px] cursor-pointer disabled:opacity-50"
                                    >
                                      {t('Mark Served', 'Podano do stolika')}
                                    </button>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {/* Money Breakdown */}
                        <div className="rounded-xl border border-border bg-white p-3 space-y-1 text-xs">
                          <div className="flex justify-between text-muted-foreground">
                            <span>{t('Total ordered', 'Zamówiono łącznie')}</span>
                            <span className="font-mono font-semibold text-foreground">
                              {money(row.totalOrderedGrosz)}
                            </span>
                          </div>
                          {row.paidGrosz > 0 && (
                            <div className="flex justify-between text-emerald-700 font-semibold">
                              <span>{t('Paid earlier', 'Już opłacono')}</span>
                              <span className="font-mono">-{money(row.paidGrosz)}</span>
                            </div>
                          )}
                          <div className="flex justify-between items-baseline border-t border-border pt-1.5 text-sm font-bold text-foreground">
                            <span>{t('Balance due', 'Do zapłaty')}</span>
                            <span className="font-mono text-base text-primary">
                              {money(row.balanceDueGrosz)}
                            </span>
                          </div>
                        </div>
                      </>
                    )}
                  </div>

                  {hasActiveCheck && (
                    <div className="space-y-1.5 pt-1">
                      <button
                        type="button"
                        disabled={Boolean(busyId) || !settleReady}
                        onClick={()=>{setTender('recorded');setSettleTarget(row)}}
                        className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-foreground hover:opacity-90 text-background font-bold text-xs py-2.5 px-3 min-h-10 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <CreditCard size={15} />
                        {row.balanceDueGrosz > 0
                          ? t(`Paid & Close Table (${money(row.balanceDueGrosz)})`, `Opłacono · zamknij (${money(row.balanceDueGrosz)})`)
                          : t('Close Paid Table', 'Zamknij opłacony stolik')}
                      </button>
                      {!settleReady && (
                        <p className="text-[11px] text-amber-800 text-center font-medium">
                          {t(
                            'Kitchen still preparing rounds — finish before closing.',
                            'Kuchnia przygotowuje jeszcze dania przed zamknięciem.'
                          )}
                        </p>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}

        {/* Feedback Accordion */}
        {!!board?.feedback.length && (
          <details className="border-t border-border pt-4">
            <summary className="cursor-pointer font-semibold text-sm text-foreground">
              {t('Recent table feedback', 'Ostatnie opinie gości przy stolikach')} ({board.feedback.length})
            </summary>
            <div className="mt-2 space-y-1">
              {board.feedback.map((f) => (
                <p key={f.id} className="break-words border-t border-border py-2 text-sm text-foreground">
                  <strong className="font-mono">#{f.number}</strong> · {f.rating}/5 ★ ·{' '}
                  <span className="text-muted-foreground">
                    {new Date(f.created).toLocaleDateString(pl ? 'pl-PL' : 'en-GB')}
                  </span>{' '}
                  {f.note}
                </p>
              ))}
            </div>
          </details>
        )}
      </div>

      {/* Confirmation Modal for Settling & Closing Table */}
      {settleTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="settle-table-title"
        >
          <div className="bg-white border border-border rounded-2xl max-w-md w-full p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
              <div>
                <h3 id="settle-table-title" className="font-serif text-xl font-bold text-foreground">
                  {t(`Settle Table #${settleTarget.number}`, `Rozlicz stolik #${settleTarget.number}`)}
                </h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {t('Guest:', 'Gość:')} {settleTarget.guestName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                className="p-1 text-muted-foreground hover:text-foreground"
                aria-label={t('Close', 'Zamknij')}
              >
                <X size={18} />
              </button>
            </div>

            <div className="rounded-xl bg-muted/40 border border-border p-4 space-y-1.5 text-sm">
              <div className="flex justify-between text-muted-foreground">
                <span>{t('Total ordered', 'Łącznie zamówiono')}</span>
                <span className="font-mono font-semibold text-foreground">
                  {money(settleTarget.totalOrderedGrosz)}
                </span>
              </div>
              {settleTarget.paidGrosz > 0 && (
                <div className="flex justify-between text-emerald-700 font-semibold">
                  <span>{t('Already paid', 'Już opłacono')}</span>
                  <span className="font-mono">-{money(settleTarget.paidGrosz)}</span>
                </div>
              )}
              <div className="flex justify-between items-baseline border-t border-border pt-2 text-base font-bold">
                <span>{t('Collect now & close', 'Do zapłaty teraz')}</span>
                <span className="font-mono text-xl text-primary">
                  {money(settleTarget.balanceDueGrosz)}
                </span>
              </div>
            </div>
{settleTarget.unpaidOrderIds.length>0&&<label className="block my-3 space-y-1 text-sm font-medium">
  {pl?'Płatność za nieopłacone zamówienia':'Payment received for unpaid orders'}
  <select value={tender} onChange={e=>setTender(e.target.value)} className="block mt-2 w-full min-h-11 rounded-xl border bg-white text-stone-900 px-3">
    <option value="recorded">{pl?'Zgodnie z zamówieniami':'Keep each recorded method'}</option>
    <option value="cash_at_table">{pl?'Wszystko gotówką':'All cash'}</option>
    <option value="card_at_table">{pl?'Wszystko kartą':'All card'}</option>
  </select>
</label>}

            <p className="text-xs text-muted-foreground leading-relaxed">
              {t(
                'Confirming marks all remaining unpaid rounds at this table as paid and closes the active guest QR session.',
                'Potwierdzenie oznaczy wszystkie nieopłacone zamówienia tego stolika jako opłacone i zamknie sesję QR.'
              )}
            </p>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSettleTarget(null)}
                disabled={Boolean(busyId)}
                className="rounded-xl border border-border px-4 py-2 text-xs font-bold text-foreground hover:bg-muted cursor-pointer"
              >
                {t('Cancel', 'Anuluj')}
              </button>
              <button
                type="button"
                disabled={Boolean(busyId)}
                onClick={() => void handleConfirmSettle()}
                className="rounded-xl bg-emerald-700 hover:bg-emerald-800 px-5 py-2 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {busyId === `settle:${settleTarget.id}`
                  ? t('Closing…', 'Zamykanie…')
                  : t('Confirm Paid & Close Table', 'Opłacono · zamknij stolik')}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
