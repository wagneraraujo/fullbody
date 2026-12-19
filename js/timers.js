// =========================================================================
// Cronômetros precisos baseados em timestamp (sem drift ao bloquear a tela)
// =========================================================================
import { playBeep, playBoxingBell, vibrate } from './audio.js';

export function formatTime(totalSec) {
  const safe = Math.max(0, Math.ceil(totalSec));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function createTimers({ getSettings, onUpdate, onToast }) {
  let mode = 'rest'; // 'rest' | 'boxing'
  let tickId = null;

  // Rest state
  const rest = {
    presetSec: 60,
    totalSec: 60,
    remainingSec: 60,
    endAt: 0,
    running: false,
    finished: false,
    lastWarnedSec: -1
  };

  // Boxing state
  const boxing = {
    rounds: getSettings().boxingRounds || 4,
    workSec: getSettings().boxingWorkSec || 120,
    restSec: getSettings().boxingRestSec || 60,
    round: 1,
    phase: 'work', // 'work' | 'rest'
    remainingSec: getSettings().boxingWorkSec || 120,
    phaseTotalSec: getSettings().boxingWorkSec || 120,
    endAt: 0,
    running: false,
    finished: false,
    lastWarnedSec: -1
  };

  function ensureTicker() {
    if (tickId !== null) return;
    tickId = setInterval(tick, 200);
  }

  function stopTickerIfIdle() {
    if (!rest.running && !boxing.running && tickId !== null) {
      clearInterval(tickId);
      tickId = null;
    }
  }

  function emit() {
    onUpdate(getSnapshot());
  }

  function getSnapshot() {
    return {
      mode,
      rest: { ...rest },
      boxing: { ...boxing },
      anyRunning: rest.running || boxing.running
    };
  }

  function setMode(nextMode) {
    mode = nextMode === 'boxing' ? 'boxing' : 'rest';
    emit();
  }

  function startRest(seconds) {
    const dur = seconds ?? rest.remainingSec;
    const valid = dur > 0 ? dur : rest.presetSec;
    if (seconds !== undefined) {
      rest.presetSec = seconds;
      rest.totalSec = seconds;
    }
    mode = 'rest';
    rest.remainingSec = valid;
    rest.endAt = Date.now() + valid * 1000;
    rest.running = true;
    rest.finished = false;
    rest.lastWarnedSec = -1;
    ensureTicker();
    emit();
  }

  function toggleRest() {
    if (rest.running) {
      const left = Math.max(0, (rest.endAt - Date.now()) / 1000);
      rest.remainingSec = Math.ceil(left);
      rest.running = false;
      stopTickerIfIdle();
      emit();
    } else {
      const startFrom = rest.remainingSec > 0 ? rest.remainingSec : rest.presetSec;
      if (rest.finished) {
        rest.totalSec = rest.presetSec;
      }
      rest.remainingSec = startFrom;
      rest.endAt = Date.now() + startFrom * 1000;
      rest.running = true;
      rest.finished = false;
      rest.lastWarnedSec = -1;
      ensureTicker();
      emit();
    }
  }

  function resetRest(presetSec) {
    if (presetSec !== undefined) rest.presetSec = presetSec;
    rest.running = false;
    rest.finished = false;
    rest.totalSec = rest.presetSec;
    rest.remainingSec = rest.presetSec;
    rest.lastWarnedSec = -1;
    stopTickerIfIdle();
    emit();
  }

  function applyBoxingConfig(rounds, workSec, restSec) {
    boxing.rounds = rounds;
    boxing.workSec = workSec;
    boxing.restSec = restSec;
    resetBoxing();
  }

  function toggleBoxing() {
    const settings = getSettings();
    if (boxing.running) {
      const left = Math.max(0, (boxing.endAt - Date.now()) / 1000);
      boxing.remainingSec = Math.ceil(left);
      boxing.running = false;
      stopTickerIfIdle();
      emit();
      return;
    }

    if (boxing.finished) {
      boxing.round = 1;
      boxing.phase = 'work';
      boxing.phaseTotalSec = boxing.workSec;
      boxing.remainingSec = boxing.workSec;
      boxing.finished = false;
    }
    mode = 'boxing';
    boxing.endAt = Date.now() + boxing.remainingSec * 1000;
    boxing.running = true;
    boxing.lastWarnedSec = -1;
    playBoxingBell(1, settings.sound);
    vibrate([120, 60, 120], settings.vibrate);
    ensureTicker();
    emit();
  }

  function resetBoxing() {
    boxing.running = false;
    boxing.finished = false;
    boxing.round = 1;
    boxing.phase = 'work';
    boxing.phaseTotalSec = boxing.workSec;
    boxing.remainingSec = boxing.workSec;
    boxing.lastWarnedSec = -1;
    stopTickerIfIdle();
    emit();
  }

  function tick() {
    const now = Date.now();
    const settings = getSettings();
    let changed = false;

    // Rest countdown
    if (rest.running) {
      const rawLeft = (rest.endAt - now) / 1000;
      const ceilLeft = Math.max(0, Math.ceil(rawLeft));
      if (ceilLeft !== rest.remainingSec) {
        rest.remainingSec = ceilLeft;
        changed = true;
      }
      if (ceilLeft > 0 && ceilLeft <= 3 && rest.lastWarnedSec !== ceilLeft) {
        rest.lastWarnedSec = ceilLeft;
        playBeep(640, 0.1, 1, settings.sound);
        vibrate(40, settings.vibrate);
      }
      if (rawLeft <= 0) {
        rest.running = false;
        rest.finished = true;
        rest.remainingSec = 0;
        playBeep(980, 0.22, 3, settings.sound);
        vibrate([180, 80, 180, 80, 260], settings.vibrate);
        onToast('Descanso finalizado! Bora pra próxima série.');
        changed = true;
      }
    }

    // Boxing countdown
    if (boxing.running) {
      const rawLeft = (boxing.endAt - now) / 1000;
      const ceilLeft = Math.max(0, Math.ceil(rawLeft));
      if (ceilLeft !== boxing.remainingSec) {
        boxing.remainingSec = ceilLeft;
        changed = true;
      }
      // 10s final warning on work phase
      if (boxing.phase === 'work' && ceilLeft === 10 && boxing.lastWarnedSec !== 10) {
        boxing.lastWarnedSec = 10;
        playBeep(720, 0.09, 2, settings.sound);
        vibrate(60, settings.vibrate);
      } else if (ceilLeft > 0 && ceilLeft <= 3 && boxing.lastWarnedSec !== ceilLeft) {
        boxing.lastWarnedSec = ceilLeft;
        playBeep(560, 0.09, 1, settings.sound);
        vibrate(35, settings.vibrate);
      }

      if (rawLeft <= 0) {
        if (boxing.phase === 'work') {
          if (boxing.round >= boxing.rounds) {
            boxing.running = false;
            boxing.finished = true;
            boxing.remainingSec = 0;
            playBoxingBell(3, settings.sound);
            vibrate([220, 90, 220, 90, 320], settings.vibrate);
            onToast(`Todos os ${boxing.rounds} rounds concluídos!`);
            changed = true;
          } else {
            boxing.phase = 'rest';
            boxing.phaseTotalSec = boxing.restSec;
            boxing.remainingSec = boxing.restSec;
            boxing.endAt = now + boxing.restSec * 1000;
            boxing.lastWarnedSec = -1;
            playBoxingBell(2, settings.sound);
            vibrate([180, 70, 180], settings.vibrate);
            onToast(`Fim do Round ${boxing.round}! Respire fundo.`);
            changed = true;
          }
        } else {
          boxing.phase = 'work';
          boxing.round += 1;
          boxing.phaseTotalSec = boxing.workSec;
          boxing.remainingSec = boxing.workSec;
          boxing.endAt = now + boxing.workSec * 1000;
          boxing.lastWarnedSec = -1;
          playBoxingBell(1, settings.sound);
          vibrate([240, 80, 120], settings.vibrate);
          onToast(`Round ${boxing.round}/${boxing.rounds} — Valendo!`);
          changed = true;
        }
      }
    }

    stopTickerIfIdle();
    if (changed) emit();
  }

  return {
    getSnapshot,
    setMode,
    startRest,
    toggleRest,
    resetRest,
    applyBoxingConfig,
    toggleBoxing,
    resetBoxing,
    syncNow: tick
  };
}
