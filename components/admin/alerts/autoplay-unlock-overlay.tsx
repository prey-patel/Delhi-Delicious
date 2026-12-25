'use client';

import { Volume2 } from 'lucide-react';
import { useLocale } from 'next-intl';
import { useAdminAlerts } from './admin-alerts-context';
import { isNativeAndroidApp } from '@/lib/native/android-bridge';

export function AutoplayUnlockOverlay() {
  const { audioState, soundEnabled, unlockAudio, hasUnlockedInSession } = useAdminAlerts();
  const pl = useLocale() === 'pl';
  if (
    isNativeAndroidApp() ||
    !soundEnabled ||
    audioState !== 'suspended' ||
    hasUnlockedInSession
  ) {
    return null;
  }
  return (
    <button className="dd-audio" onClick={unlockAudio}>
      <Volume2 size={18} />
      {pl ? 'Aktywuj dźwięk powiadomień' : 'Enable sound for order alerts'}
    </button>
  );
}
