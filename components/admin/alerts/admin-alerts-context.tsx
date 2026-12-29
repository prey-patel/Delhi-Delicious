'use client';

import Link from 'next/link';
import React, { createContext, useContext, useEffect, useState, ReactNode } from 'react';
import { createClient } from '@/lib/supabase/client';
import { useAdminOrderAlerts } from '@/hooks/use-admin-order-alerts';
import { ADMIN_SOUND_STORAGE_KEY } from '@/lib/admin/alert-sound';
import {refreshAlerts,snoozeBrowser} from '@/lib/native/alert-client';
import {useLocale} from 'next-intl';
import type { ActiveAlertItem } from '@/app/api/notifications/active-alerts/route';

interface AdminAlertsContextType {
  soundEnabled: boolean;
  toggleSound: () => void;
  unlockAudio: () => void;
  pendingCount: number;
  deliveryCount: number;
  audioState: AudioContextState;
  hasUnlockedInSession: boolean;
  soundSetting: string;
  soundSettingReady: boolean;
  isNativeAndroid: boolean;
}

const AdminAlertsContext = createContext<AdminAlertsContextType | undefined>(undefined);

export function AdminAlertsProvider({
  children,
  enabled = true,
}: {
  children: ReactNode;
  enabled?: boolean;
}) {
  const pl=useLocale()==='pl'
  const [queue,setQueue]=useState<ActiveAlertItem[]>([])
  const [disconnected,setDisconnected]=useState(false)
  const [mute,setMute]=useState<{keys:string[],until:number}>({keys:[],until:0})
  const [timing,setTiming]=useState({repeatSec:30,escalateSec:60})
  const [counts,setCounts]=useState({pendingCount:0,deliveryCount:0})
  const ringing=queue.filter(a=>!mute.keys.includes(a.alertKey))
  useEffect(()=>{
    function read(){
      try{
        const x=JSON.parse(localStorage.getItem('dd-snooze')||'null')
        if(Array.isArray(x?.keys)&&x.until>Date.now()&&x.until<=Date.now()+30000)setMute(x)
      }catch{}
    }
    read()
    window.addEventListener('storage',read)
    return ()=>window.removeEventListener('storage',read)
  },[])
  useEffect(()=>{
    if(!mute.until)return
    const id=setTimeout(()=>setMute({keys:[],until:0}),Math.max(0,mute.until-Date.now()))
    return ()=>clearTimeout(id)
  },[mute])
  const soundSetting = 'high-chime';
  const soundSettingReady = true;

  const {
    soundEnabled,
    toggleSound,
    unlockAudio,
    audioState,
    hasUnlockedInSession,
    isNativeAndroid,
  } = useAdminOrderAlerts(
    enabled ? ringing.length : 0,
    soundSetting,
    enabled && soundSettingReady, timing.repeatSec, timing.escalateSec
  );

  useEffect(() => {
    if (!enabled) {
      setQueue([]);
      setCounts({pendingCount:0,deliveryCount:0});
      return;
    }
    const supabase = createClient();

    try {
      localStorage.setItem(ADMIN_SOUND_STORAGE_KEY, 'high-chime');
    } catch {
      // Ignore storage errors
    }

    let disposed=false, fetching=false, requested=false
    const fetchPendingCount=async()=>{
      if(disposed)return
      if(fetching){requested=true;return}
      fetching=true
      try{
        const result=await refreshAlerts('admin',()=>!disposed,soundEnabled)
        if(disposed||!result)return
        setQueue(result.alerts)
        setCounts({pendingCount:result.pendingCount,deliveryCount:result.deliveryCount})
        setTiming({repeatSec:result.repeatSec,escalateSec:result.escalateSec})
        setDisconnected(false)
      }catch{if(!disposed)setDisconnected(true)}
      finally{
        fetching=false
        if(requested&&!disposed){requested=false;void fetchPendingCount()}
      }
    }
    void fetchPendingCount();
    let debounce:ReturnType<typeof setTimeout>|undefined;
    const schedule=()=>{
      if(debounce)return;
      debounce=setTimeout(()=>{debounce=undefined;void fetchPendingCount()},120);
    };
    const refresh = () => {
      if (!document.hidden && navigator.onLine) schedule();
    };
    const timer = setInterval(refresh, 20000);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);

    const ordersChannel = supabase
      .channel('admin-global-orders-alert')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
        schedule();
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          schedule();
        }
      });

    const serviceChannel = supabase
      .channel('admin-global-service-alert')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'table_service' }, () => {
        schedule();
      })
      .subscribe();

    const settingsChannel = supabase
      .channel('admin-global-settings-alert')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'system_settings' },
        (payload) => {
          const row = payload.new as { key?: string; value?: unknown } | undefined;
          if (row?.key === 'android_alarm_mode') {
            void fetchPendingCount();
          }
        }
      )
      .subscribe();

    return () => {
      clearInterval(timer);
      clearTimeout(debounce);
      disposed=true;
      window.removeEventListener('online', refresh);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      void ordersChannel.unsubscribe();
      void serviceChannel.unsubscribe();
      void settingsChannel.unsubscribe();
    };
  }, [enabled, soundEnabled]);

  return (
    <AdminAlertsContext.Provider
      value={{
        soundEnabled,
        toggleSound,
        unlockAudio,
        ...counts,
        audioState,
        hasUnlockedInSession,
        soundSetting,
        soundSettingReady,
        isNativeAndroid,
      }}
    >
      {enabled&&disconnected&&<div role="alert" className="bg-red-100 p-2 text-center text-sm text-red-900">{pl?'Brak synchronizacji alertów. Sprawdź połączenie.':'Alerts out of sync. Check connection.'}</div>}
      {enabled&&!isNativeAndroid&&soundEnabled&&queue.length>0&&<div className="flex items-center justify-center gap-4 bg-orange-100 p-2 text-sm text-amber-950">
        <Link className="underline" href={(ringing[0]||queue[0]).clickPath}>{(ringing[0]||queue[0]).title} ({queue.length})</Link>
        <button className="rounded-full bg-white px-3 py-2" disabled={!ringing.length} onClick={()=>{
          const keys=queue.map(a=>a.alertKey)
          snoozeBrowser(keys)
          setMute({keys,until:Date.now()+30000})
        }}>{ringing.length?(pl?'Wycisz na 30 s':'Snooze 30s'):(pl?'Wyciszono':'Snoozed')}</button>
      </div>}
      {children}
    </AdminAlertsContext.Provider>
  );
}

export function useAdminAlerts() {
  const context = useContext(AdminAlertsContext);
  if (!context) {
    throw new Error('useAdminAlerts must be used within an AdminAlertsProvider');
  }
  return context;
}
