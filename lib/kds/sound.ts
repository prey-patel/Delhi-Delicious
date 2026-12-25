/**
 * High-audibility Web Audio synthesizer for noisy commercial kitchens.
 * Produces a bright metallic kitchen bell + rising attention chime without
 * relying on network audio downloads, plus optional /alarm.mp3 overlay.
 */

function strikeBell(ctx: AudioContext, dest: AudioNode, at: number, rootHz: number, level: number) {
  const partials: ReadonlyArray<{ mult: number; gain: number; decay: number; type: OscillatorType }> = [
    { mult: 1, gain: 0.72, decay: 0.85, type: 'triangle' },
    { mult: 2, gain: 0.42, decay: 0.65, type: 'sine' },
    { mult: 3, gain: 0.3, decay: 0.45, type: 'sine' },
    { mult: 4.18, gain: 0.16, decay: 0.28, type: 'square' },
  ];

  for (const p of partials) {
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = p.type;
    osc.frequency.setValueAtTime(rootHz * p.mult, at);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, level * p.gain), at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, at + p.decay);
    osc.connect(g);
    g.connect(dest);
    osc.start(at);
    osc.stop(at + p.decay + 0.03);
  }
}

export function playWakePulse(ctx: AudioContext) {
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    gain.gain.value = 0.0001;
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.02);
  } catch {
    // Ignore audio context edge errors during unlock probes
  }
}

export function playKitchenBellAlarm(
  ctx: AudioContext,
  options: { volume?: number; escalated?: boolean; alarmBuffer?: AudioBuffer | null } = {}
) {
  if (ctx.state !== 'running') return false;

  const volume = Math.min(1, Math.max(0.15, options.volume ?? 0.95));
  const escalated = Boolean(options.escalated);
  const master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);

  const now = ctx.currentTime + 0.02;

  if (options.alarmBuffer) {
    const bufSrc = ctx.createBufferSource();
    const bufGain = ctx.createGain();
    bufSrc.buffer = options.alarmBuffer;
    bufGain.gain.setValueAtTime(escalated ? 0.55 : 0.38, now);
    bufGain.gain.exponentialRampToValueAtTime(0.001, now + (escalated ? 1.6 : 1.1));
    bufSrc.connect(bufGain);
    bufGain.connect(master);
    bufSrc.start(now);
    bufSrc.stop(now + (escalated ? 1.65 : 1.15));
  }

  // Rising triple kitchen bell triad (cut-through mid/high frequencies)
  const notes = escalated ? [987.77, 1318.51, 1567.98, 1975.53] : [880, 1174.66, 1567.98];
  notes.forEach((hz, idx) => {
    strikeBell(ctx, master, now + idx * (escalated ? 0.14 : 0.18), hz, escalated ? 0.9 : 0.78);
  });

  if (escalated) {
    // Second rapid strike 780ms later so it cuts cleanly through hood fans
    strikeBell(ctx, master, now + 0.78, 1318.51, 0.85);
    strikeBell(ctx, master, now + 0.92, 1975.53, 0.95);
  }

  return true;
}
