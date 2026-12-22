'use client';

import {Volume2} from 'lucide-react';
import {useLocale} from 'next-intl';
import {useAdminAlerts} from './admin-alerts-context';

export function AutoplayUnlockOverlay(){
  const {audioState,soundEnabled,unlockAudio,hasUnlockedInSession}=useAdminAlerts();
  const pl=useLocale()==='pl';
  if(!soundEnabled || audioState!=='suspended' || hasUnlockedInSession) return null;
  return <button className="dd-audio" onClick={unlockAudio}>
    <Volume2 size={18}/>{pl?'Aktywuj dźwięk powiadomień':'Enable sound for order alerts'}
  </button>;
}
