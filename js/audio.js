// =========================================================================
// Áudio (Web Audio API — gongo de boxe + bipes), Vibração e Wake Lock
// =========================================================================

let audioCtx = null;
let wakeLockSentinel = null;
let manualWakeWanted = false;

function ensureContext() {
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function unlockAudio() {
  try {
    ensureContext();
  } catch {
    // ignore
  }
}

export function vibrate(pattern, enabled = true) {
  if (!enabled) return;
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch {
    // ignore
  }
}

export function playBeep(freq = 880, duration = 0.16, count = 1, enabled = true) {
  if (!enabled) return;
  try {
    const ctx = ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    for (let i = 0; i < count; i++) {
      const start = now + i * (duration + 0.08);
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.18, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.02);
    }
  } catch {
    // ignore
  }
}

// Gongo metálico realista de ring de boxe (harmônicos sobrepostos)
export function playBoxingBell(strikes = 1, enabled = true) {
  if (!enabled) return;
  try {
    const ctx = ensureContext();
    if (!ctx) return;
    const freqs = [587, 1174, 1568, 2110, 2790];
    const gains = [0.22, 0.14, 0.09, 0.05, 0.03];
    const base = ctx.currentTime;

    for (let s = 0; s < strikes; s++) {
      const t0 = base + s * 0.24;
      freqs.forEach((f, idx) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = idx === 0 ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(f, t0);
        g.gain.setValueAtTime(0.001, t0);
        g.gain.linearRampToValueAtTime(gains[idx], t0 + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0008, t0 + 1.1 - idx * 0.12);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 1.2);
      });
    }
  } catch {
    // ignore
  }
}

export function playVictory(enabled = true) {
  if (!enabled) return;
  try {
    const ctx = ensureContext();
    if (!ctx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    const t0 = ctx.currentTime;
    notes.forEach((n, i) => {
      const start = t0 + i * 0.1;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(n, start);
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.16, start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, start + 0.35);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.38);
    });
  } catch {
    // ignore
  }
}

// =========================================================================
// Screen Wake Lock API (mantém a tela acesa durante o treino)
// =========================================================================
export function isWakeLockSupported() {
  return 'wakeLock' in navigator;
}

export function isWakeLockActive() {
  return manualWakeWanted && wakeLockSentinel !== null;
}

export async function setWakeLock(wanted, onChange) {
  manualWakeWanted = wanted;
  if (!isWakeLockSupported()) {
    onChange?.(false, false);
    return false;
  }
  if (!wanted) {
    if (wakeLockSentinel) {
      try { await wakeLockSentinel.release(); } catch {}
      wakeLockSentinel = null;
    }
    onChange?.(false, true);
    return false;
  }
  try {
    wakeLockSentinel = await navigator.wakeLock.request('screen');
    wakeLockSentinel.addEventListener('release', () => {
      wakeLockSentinel = null;
      onChange?.(false, true);
    });
    onChange?.(true, true);
    return true;
  } catch {
    wakeLockSentinel = null;
    manualWakeWanted = false;
    onChange?.(false, true);
    return false;
  }
}

export function reacquireWakeLockIfNeeded(onChange) {
  if (manualWakeWanted && document.visibilityState === 'visible' && !wakeLockSentinel) {
    setWakeLock(true, onChange);
  }
}
