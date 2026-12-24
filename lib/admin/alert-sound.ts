export const ADMIN_SOUND_STORAGE_KEY = 'admin_notification_sound';
export const ADMIN_SOUND_UPDATED_EVENT = 'admin-sound-setting-updated';
export const ADMIN_SOUND_BROADCAST_CHANNEL = 'admin_sound_settings_channel';

export const SYNTH_ALERT_SOUNDS = ['digital-beeps', 'high-chime', 'modulating-siren'] as const;
export type SynthAlertSound = (typeof SYNTH_ALERT_SOUNDS)[number];

/**
 * Returns true if the alert setting uses built-in Web Audio oscillator synthesis.
 */
export function isSynthAlertSound(setting: string): setting is SynthAlertSound {
  return (SYNTH_ALERT_SOUNDS as readonly string[]).includes(setting);
}

/**
 * Broadcasts an updated notification sound setting locally and across open admin tabs.
 */
export function broadcastSoundSettingUpdate(soundSetting: string): void {
  if (typeof window === 'undefined' || !soundSetting) return;

  try {
    localStorage.setItem(ADMIN_SOUND_STORAGE_KEY, soundSetting);
  } catch {
    // Ignore storage quota / private mode restrictions
  }

  window.dispatchEvent(new CustomEvent(ADMIN_SOUND_UPDATED_EVENT, { detail: soundSetting }));

  if ('BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel(ADMIN_SOUND_BROADCAST_CHANNEL);
      channel.postMessage({ type: 'sound-updated', value: soundSetting });
      channel.close();
    } catch {
      // Ignore BroadcastChannel errors on restricted browsers
    }
  }
}

/**
 * Resolves a preset or custom storage path into a fetchable audio URL.
 * Throws if a custom storage path fails to sign instead of silently reverting to /alarm.mp3.
 */
export async function resolveAlertSoundUrl(
  soundSetting: string,
  getSignedUrl: (filePath: string) => Promise<{ success: boolean; signedUrl?: string; error?: string }>
): Promise<string> {
  if (soundSetting === 'alarm-drum-bass') {
    return '/alarm.mp3';
  }

  if (soundSetting.startsWith('alert-sounds/')) {
    const res = await getSignedUrl(soundSetting);
    if (!res.success || !res.signedUrl) {
      throw new Error(res.error || 'Failed to generate signed URL for custom alert sound.');
    }
    return res.signedUrl;
  }

  throw new Error(`Unsupported notification sound setting: ${soundSetting}`);
}

/**
 * Plays synthesized Web Audio alert tones for preset alarm modes.
 */
export function playSynthesizedAlert(
  ctx: AudioContext,
  soundSetting: SynthAlertSound,
  stage: 1 | 2 | 3 = 2,
  scale=1
): void {
  const now = ctx.currentTime;

  if (soundSetting === 'digital-beeps') {
    const repeats = stage === 3 ? 4 : stage === 2 ? 3 : 2;
    const volume = stage === 1 ? 0.08 : stage === 2 ? 0.18 : 0.3;

    for (let i = 0; i < repeats; i++) {
      const beepTime = now + i * 0.15;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'square';
      osc.frequency.setValueAtTime(987.77, beepTime);
      gain.gain.setValueAtTime(volume*scale, beepTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, beepTime + 0.12);
      osc.start(beepTime);
      osc.stop(beepTime + 0.15);
    }
    return;
  }

  if (soundSetting === 'high-chime') {
    const volume = stage === 1 ? 0.15 : stage === 2 ? 0.25 : 0.45;
    const notes = [
      { freq: 880, offset: 0, dur: 0.4 },
      { freq: 1100, offset: 0.1, dur: 0.4 },
    ];

    for (const note of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.type = 'sine';
      osc.frequency.setValueAtTime(note.freq, now + note.offset);
      gain.gain.setValueAtTime(volume*scale, now + note.offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + note.offset + note.dur);
      osc.start(now + note.offset);
      osc.stop(now + note.offset + note.dur);
    }
    return;
  }

  const volume = stage === 1 ? 0.08 : stage === 2 ? 0.18 : 0.3;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(440, now);
  osc.frequency.exponentialRampToValueAtTime(880, now + 0.35);
  osc.frequency.exponentialRampToValueAtTime(440, now + 0.7);
  gain.gain.setValueAtTime(volume*scale, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + 0.7);
  osc.start(now);
  osc.stop(now + 0.7);
}
