'use client';

import React, { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import {
  syncTransition,
  getPendingOrders,
  getFailedOrders,
  deleteOrder,
  updateOrderStatus,
  OfflineOrder,
} from '@/lib/pwa/indexed-db';
import { createOrderRequestAction } from '@/app/[locale]/(public)/order/actions';
import { Wifi, CheckCircle2, AlertCircle, RotateCcw, ArrowRight, X } from 'lucide-react';
import { useLocale } from 'next-intl';

interface ToastMessage {
  id: string;
  type: 'success' | 'info' | 'error';
  title: string;
  message: string;
  trackingUrl?: string;
  referenceCode?: string;
}

import {freshOrder} from '@/lib/orders/offline';

export default function OfflineSyncManager() {
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [failedOrders, setFailedOrders] = useState<OfflineOrder[]>([]);
  const [isSyncing, setIsSyncing] = useState(false);
  const syncingRef = useRef(false);
  const locale = useLocale();
  const isPl = locale === 'pl';

  const addToast = useCallback(
    (
      type: 'success' | 'info' | 'error',
      title: string,
      message: string,
      extras?: { trackingUrl?: string; referenceCode?: string }
    ) => {
      const id = `toast_${Date.now()}_${Math.random()}`;
      setToasts((prev) => [...prev, { id, type, title, message, ...extras }]);

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 12000);
    },
    []
  );

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  const expire = useCallback(async (order:OfflineOrder)=>{
    if(freshOrder(order.createdAt,order.payload?.expected_total_grosz))return false;
    await deleteOrder(order.id);
    addToast('error', isPl?'Kolejka wygasła':'Retry window expired',isPl?'Sprawdź potwierdzenie przed ponownym zamówieniem.':'Check for confirmation before ordering again.');
    return true;
  },[addToast,isPl]);

  const refreshFailedOrders = useCallback(async () => {
    try {
      const failed = await getFailedOrders();
      const recent=[];
      for(const order of failed)if(!await expire(order))recent.push(order);
      setFailedOrders(recent);
    } catch {
      // Ignore IndexedDB unavailability
    }
  }, [expire]);

  const syncOrders = useCallback(async () => {
    if (
      typeof window === 'undefined' ||
      !navigator.onLine ||
      document.hidden ||
      syncingRef.current
    ) {
      return;
    }

    try {
      syncingRef.current = true;
      const pending = await getPendingOrders();
      if (pending.length === 0) {
        await refreshFailedOrders();
        return;
      }

      setIsSyncing(true);
      addToast(
        'info',
        isPl ? 'Przywrócono połączenie' : 'Connection Restored',
        isPl
          ? `Synchronizacja ${pending.length} zamówień oczekujących...`
          : `Synchronizing ${pending.length} pending offline orders...`
      );

      for (const order of pending) {
        const lease=Date.now()
        if(!await syncTransition(order.id,lease,'claim'))continue
        try {
          if(!freshOrder(order.createdAt,order.payload?.expected_total_grosz)){
            await syncTransition(order.id,lease,'remove')
            addToast('error', isPl?'Kolejka wygasła':'Retry window expired',isPl?'Sprawdź potwierdzenie przed ponownym zamówieniem.':'Check for confirmation before ordering again.')
            continue
          }
          const res = await createOrderRequestAction({...order.payload,offline_created_at:order.createdAt});

          if (res.success && res.id && res.token) {
            if(!await syncTransition(order.id,lease,'remove'))continue;
            const targetLocale = order.locale === 'en' ? 'en' : 'pl';
            const trackingUrl = `/${targetLocale}/order/status?id=${res.id}&token=${res.token}`;
            const referenceCode = res.referenceCode || '';

            addToast(
              'success',
              isPl ? 'Zamówienie wysłane!' : 'Order Placed!',
              isPl
                ? referenceCode
                  ? `Zamówienie ${referenceCode} zostało pomyślnie przesłane.`
                  : 'Twoje zamówienie złożone offline zostało zsynchronizowane.'
                : referenceCode
                  ? `Order ${referenceCode} has been synchronized.`
                  : 'Your offline order has been synchronized.',
              { trackingUrl, referenceCode }
            );
          } else {
            if(!await syncTransition(order.id,lease,'failed'))continue;
            addToast(
              'error',
              isPl ? 'Błąd synchronizacji' : 'Sync Error',
              isPl
                ? `Nie udało się wysłać zamówienia: ${res.error || 'Nieznany błąd'}`
                : `Could not submit queued order: ${res.error || 'Unknown error'}`
            );
          }
        } catch {
          await syncTransition(order.id,lease,'pending');
        }
      }
      await refreshFailedOrders();
    } catch (err) {
      console.error('Offline synchronization error:', err);
    } finally {
      syncingRef.current = false;
      setIsSyncing(false);
    }
  }, [isPl, addToast, refreshFailedOrders,expire]);

  const handleRetryFailed = async (orderId: string) => {
    try {
      await updateOrderStatus(orderId, 'pending');
      await refreshFailedOrders();
      await syncOrders();
    } catch {
      // Ignore retry storage errors
    }
  };

  const handleDismissFailed = async (orderId: string) => {
    try {
      await deleteOrder(orderId);
      await refreshFailedOrders();
    } catch {
      // Ignore dismiss storage errors
    }
  };

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const timer = setTimeout(() => {
      void syncOrders();
    }, 2500);

    const onVisible = () => {
      if (!document.hidden && navigator.onLine) {
        void syncOrders();
      }
    };

    window.addEventListener('online', syncOrders);
    document.addEventListener('visibilitychange', onVisible);

    const interval = setInterval(() => {
      if (!document.hidden && navigator.onLine) {
        void syncOrders();
      }
    }, 30000);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('online', syncOrders);
      document.removeEventListener('visibilitychange', onVisible);
      clearInterval(interval);
    };
  }, [syncOrders]);

  if (toasts.length === 0 && failedOrders.length === 0) {
    return null;
  }

  return (
    <div className="fixed bottom-5 right-5 z-[10000] flex flex-col space-y-3 max-w-sm w-[calc(100vw-2.5rem)] pointer-events-none font-sans">
      {failedOrders.map((failed) => (
        <div
          key={failed.id}
          role="alert"
          className="pointer-events-auto w-full p-4 border border-red-200 rounded-xl shadow-xl bg-white text-[#271610] flex flex-col gap-2.5 relative overflow-hidden"
        >
          <div className="absolute top-0 left-0 bottom-0 w-1 bg-red-600" />
          <div className="flex items-start justify-between gap-2 pl-1.5">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h5 className="font-bold text-sm text-[#271610]">
                  {isPl ? 'Nieudane zamówienie offline' : 'Failed Offline Order'}
                </h5>
                <p className="text-xs text-[#5c483d]">
                  {isPl
                    ? 'Synchronizacja zamówienia nie powiodła się. Spróbuj ponownie.'
                    : 'Synchronization failed. Retry when ready or dismiss.'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleDismissFailed(failed.id)}
              className="text-[#5c483d] hover:text-[#271610] p-1 rounded-lg min-h-[36px] min-w-[36px] flex items-center justify-center"
              aria-label={isPl ? 'Odrzuć' : 'Dismiss'}
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex justify-end gap-2 pl-1.5">
            <button
              type="button"
              disabled={isSyncing}
              onClick={() => handleRetryFailed(failed.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-[#ff962f] text-[#271610] font-bold text-xs hover:brightness-105 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              {isPl ? 'Ponów wysyłkę' : 'Retry Sync'}
            </button>
          </div>
        </div>
      ))}

      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className="pointer-events-auto w-full p-4 border border-[#eadfd6] rounded-xl shadow-xl bg-white text-[#271610] flex items-start gap-3.5 relative overflow-hidden"
        >
          <div
            className={`absolute top-0 left-0 bottom-0 w-1 ${
              t.type === 'success'
                ? 'bg-emerald-600'
                : t.type === 'error'
                  ? 'bg-red-600'
                  : 'bg-[#ff962f]'
            }`}
          />

          <div className="shrink-0 pt-0.5 pl-1">
            {t.type === 'success' && <CheckCircle2 className="w-5 h-5 text-emerald-700" />}
            {t.type === 'error' && <AlertCircle className="w-5 h-5 text-red-700" />}
            {t.type === 'info' && <Wifi className="w-5 h-5 text-primary animate-pulse" />}
          </div>

          <div className="flex-1 space-y-1.5 pr-6">
            <h5 className="font-bold text-sm tracking-wide text-[#271610] leading-none">
              {t.title}
            </h5>
            <p className="text-xs text-[#5c483d] leading-relaxed">{t.message}</p>
            {t.trackingUrl && (
              <Link
                href={t.trackingUrl}
                className="inline-flex items-center gap-1 text-xs font-bold text-primary hover:underline pt-0.5"
              >
                {t.referenceCode ? `${t.referenceCode} · ` : ''}
                {isPl ? 'Śledź zamówienie' : 'Track Order'}
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>

          <button
            type="button"
            onClick={() => removeToast(t.id)}
            className="absolute top-3 right-3 text-[#5c483d] hover:text-[#271610] p-1 rounded-lg transition-colors"
            aria-label={isPl ? 'Zamknij alert' : 'Close alert'}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
}
