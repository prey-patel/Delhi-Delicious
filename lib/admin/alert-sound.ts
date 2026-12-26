export const ADMIN_SOUND_STORAGE_KEY = 'admin_notification_sound';
export const ADMIN_SOUND_UPDATED_EVENT = 'admin-sound-setting-updated';
export const ADMIN_SOUND_BROADCAST_CHANNEL = 'admin_sound_settings_channel';

export const ONLY_ALERT_SOUND = 'high-chime' as const;
export const SYNTH_ALERT_SOUNDS = [ONLY_ALERT_SOUND] as const;
export type SynthAlertSound = (typeof SYNTH_ALERT_SOUNDS)[number];

/**
 * Returns true if the alert setting uses built-in Web Audio high-pitched chime synthesis.
 */
export function isSynthAlertSound(_setting?: string): _setting is SynthAlertSound {
  return true;
}

/**
 * Broadcasts an updated notification sound setting locally and across open admin tabs.
 */
export function broadcastSoundSettingUpdate(soundSetting: string): void {
  if (typeof window === 'undefined' || !soundSetting) return;

  try {
    localStorage.setItem(ADMIN_SOUND_STORAGE_KEY, ONLY_ALERT_SOUND);
  } catch {
    // Ignore storage quota / private mode restrictions
  }

  window.dispatchEvent(new CustomEvent(ADMIN_SOUND_UPDATED_EVENT, { detail: ONLY_ALERT_SOUND }));

  if ('BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel(ADMIN_SOUND_BROADCAST_CHANNEL);
      channel.postMessage({ type: 'sound-updated', value: ONLY_ALERT_SOUND });
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors on restricted browsers
    }
  }
}

/**
 * Plays the synthesized Web Audio high-pitched chime alert.
 */
export function playSynthesizedAlert(
  ctx: AudioContext,
  _soundSetting: SynthAlertSound = ONLY_ALERT_SOUND,
  stage: 1 | 2 | 3 = 2,
  scale = 1
): void {
  const now = ctx.currentTime;
  const volume = (stage === 1 ? 0.25 : stage === 2 ? 0.38 : 0.55) * scale;
  const notes = [
    { freq: 987.77, offset: 0.0, dur: 0.45 },
    { freq: 1318.51, offset: 0.14, dur: 0.45 },
    { freq: 1760.0, offset: 0.28, dur: 0.6 },
  ];

  for (const note of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.type = 'sine';
    osc.frequency.setValueAtTime(note.freq, now + note.offset);
    gain.gain.setValueAtTime(Math.max(0.001, volume), now + note.offset);
    gain.gain.exponentialRampToValueAtTime(0.0005, now + note.offset + note.dur);
    osc.start(now + note.offset);
    osc.stop(now + note.offset + note.dur + 0.02);
  }
}
