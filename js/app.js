// =========================================================================
// Full Body Casa — Controlador Principal PWA
// =========================================================================
import {
  cloneExercisesList,
  formatRestLabel,
  getActiveWorkout,
  SVG_OPTIONS,
  SVGS,
  WORKOUT_KEYS,
  WORKOUTS
} from './data.js';
import {
  buildBackupPayload,
  getSuggestedNextWorkout,
  loadState,
  parseAndValidateBackup,
  recordWeightPoint,
  saveState
} from './storage.js';
import {
  isWakeLockSupported,
  playVictory,
  reacquireWakeLockIfNeeded,
  setWakeLock,
  unlockAudio,
  vibrate
} from './audio.js';
import { createTimers, formatTime } from './timers.js';
import { renderHistoryTab, renderWorkoutTab } from './ui.js';

const state = loadState();
const openDetails = new Set();
let currentTab = resolveInitialTab();
let selectedChartExId = '';
let deferredInstallPrompt = null;
let waitingWorker = null;
let pendingConfirmFn = null;
let timerCardVisible = true;
let sessionClockInterval = null;
let toastTimer = null;

// DOM refs
const $ = (id) => document.getElementById(id);

const timers = createTimers({
  getSettings: () => state.settings,
  onUpdate: renderTimers,
  onToast: showToast
});

function resolveInitialTab() {
  const hash = location.hash.replace('#', '').toLowerCase();
  if (hash === 'a' || hash === 'b' || hash === 'cardio' || hash === 'history') {
    return hash;
  }
  return getSuggestedNextWorkout(state.history);
}

// =========================================================================
// Toast & Modal helpers
// =========================================================================
function showToast(message) {
  $('toast-text').textContent = message;
  const el = $('toast');
  el.classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('visible'), 2600);
}

function openModal(id) {
  $(id).classList.remove('hidden');
}

function closeModal(id) {
  $(id).classList.add('hidden');
}

function askConfirm(title, message, okLabel, onConfirm) {
  $('confirm-modal-title').textContent = title;
  $('confirm-modal-msg').textContent = message;
  $('confirm-modal-ok').textContent = okLabel || 'Confirmar';
  pendingConfirmFn = onConfirm;
  openModal('confirm-modal');
}

// =========================================================================
// Renderers
// =========================================================================
function renderAllTabs() {
  WORKOUT_KEYS.forEach((key) => {
    $(`tab-${key}`).innerHTML = renderWorkoutTab(key, state, openDetails);
  });
  $('tab-history').innerHTML = renderHistoryTab(state, selectedChartExId);
  updateProgressBar();
}

function renderWorkout(key) {
  $(`tab-${key}`).innerHTML = renderWorkoutTab(key, state, openDetails);
  if (currentTab === key) updateProgressBar();
}

function renderHistory() {
  $('tab-history').innerHTML = renderHistoryTab(state, selectedChartExId);
}

function updateProgressBar() {
  const wrap = $('progress-wrap');
  if (currentTab === 'history') {
    wrap.classList.add('hidden');
    return;
  }
  wrap.classList.remove('hidden');
  const workout = getActiveWorkout(state, currentTab);
  const totalSets = workout.exercises.reduce((acc, ex) => acc + ex.sets, 0);
  const doneSets = workout.exercises.reduce(
    (acc, ex) => acc + (state.progress[ex.id] || []).length,
    0
  );
  const pct = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;
  $('progress-fill').style.width = `${pct}%`;
  $('progress-value').textContent = `${pct}% (${doneSets}/${totalSets})`;
  $('progress-bar-role').setAttribute('aria-valuenow', String(pct));
  updateSessionClock();
}

function updateSessionClock() {
  const clockEl = $('session-clock');
  if (currentTab === 'history') {
    clockEl.classList.add('hidden');
    return;
  }
  const startTs = state.sessionStarts[currentTab];
  if (!startTs) {
    clockEl.classList.add('hidden');
    return;
  }
  const elapsedSec = Math.max(0, Math.floor((Date.now() - startTs) / 1000));
  clockEl.textContent = `⏱ ${formatTime(elapsedSec)}`;
  clockEl.classList.remove('hidden');
}

function syncHeaderControls() {
  const soundOn = Boolean(state.settings.sound);
  $('btn-sound').classList.toggle('active', soundOn);
  $('btn-sound').setAttribute('aria-pressed', String(soundOn));
  $('btn-sound').title = soundOn ? 'Som ligado' : 'Som silenciado';
  $('icon-sound-on').classList.toggle('hidden', !soundOn);
  $('icon-sound-off').classList.toggle('hidden', soundOn);

  const isStandalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;
  if (isStandalone) {
    $('btn-install').classList.add('hidden');
  }

  if (!isWakeLockSupported()) {
    $('btn-wake').classList.add('hidden');
  }
}

function updateConnectionStatus() {
  const online = navigator.onLine;
  $('conn-dot').classList.toggle('offline', !online);
  $('conn-label').textContent = online
    ? 'Offline pronto • Treino A / B / Boxe'
    : 'Modo offline ativo • Tudo salvo local';
}

function renderTimers(snap) {
  const card = $('timer-card');
  const isRest = snap.mode === 'rest';

  $('mode-rest-btn').classList.toggle('active', isRest);
  $('mode-rest-btn').setAttribute('aria-selected', String(isRest));
  $('mode-boxing-btn').classList.toggle('active', !isRest);
  $('mode-boxing-btn').setAttribute('aria-selected', String(!isRest));
  $('timer-rest-view').classList.toggle('hidden', !isRest);
  $('timer-boxing-view').classList.toggle('hidden', isRest);

  // Rest view
  $('rest-display').textContent = formatTime(snap.rest.remainingSec);
  const restStatus = $('rest-status');
  if (snap.rest.running) {
    restStatus.textContent = 'Descansando...';
    restStatus.className = 'timer-sub accent';
  } else if (snap.rest.finished) {
    restStatus.textContent = 'Hora da próxima série!';
    restStatus.className = 'timer-sub success';
  } else {
    restStatus.textContent = 'Toque em um tempo ou marque uma série';
    restStatus.className = 'timer-sub';
  }
  $('rest-toggle-btn').textContent = snap.rest.running ? 'Pausar' : 'Iniciar';
  const restPct =
    snap.rest.totalSec > 0
      ? Math.min(100, Math.max(0, ((snap.rest.totalSec - snap.rest.remainingSec) / snap.rest.totalSec) * 100))
      : 0;
  $('rest-bar-fill').style.width = `${restPct}%`;

  document.querySelectorAll('.preset-btn[data-rest]').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.rest) === snap.rest.presetSec);
  });

  // Boxing view
  $('boxing-display').textContent = formatTime(snap.boxing.remainingSec);
  const badge = $('boxing-phase-badge');
  const phaseText = $('boxing-phase-text');
  if (snap.boxing.finished) {
    badge.textContent = 'Concluído';
    badge.className = 'phase-badge done';
    phaseText.textContent = `Excelente! ${snap.boxing.rounds} rounds finalizados.`;
  } else if (snap.boxing.phase === 'work') {
    badge.textContent = `Round ${snap.boxing.round}/${snap.boxing.rounds} • Luta`;
    badge.className = 'phase-badge';
    phaseText.textContent = snap.boxing.running
      ? 'Mão alta e intensidade no saco!'
      : 'Pronto para começar o round';
  } else {
    badge.textContent = `Descanso ${snap.boxing.round}/${snap.boxing.rounds}`;
    badge.className = 'phase-badge rest';
    phaseText.textContent = 'Solte os braços e controle a respiração';
  }
  $('boxing-toggle-btn').textContent = snap.boxing.running ? 'Pausar' : 'Iniciar';
  const boxPct =
    snap.boxing.phaseTotalSec > 0
      ? Math.min(
          100,
          Math.max(0, ((snap.boxing.phaseTotalSec - snap.boxing.remainingSec) / snap.boxing.phaseTotalSec) * 100)
        )
      : 0;
  $('boxing-bar-fill').style.width = `${boxPct}%`;

  // Card visual ring
  card.classList.toggle('is-running', snap.anyRunning);
  card.classList.toggle('is-rest-phase', !isRest && snap.boxing.running && snap.boxing.phase === 'rest');

  // Floating pill when timer is running and main card scrolled out of view
  const pill = $('floating-timer');
  const showPill = snap.anyRunning && !timerCardVisible && currentTab !== 'history';
  pill.classList.toggle('visible', showPill);
  if (showPill) {
    if (snap.boxing.running) {
      $('floating-timer-label').textContent =
        snap.boxing.phase === 'work' ? `R${snap.boxing.round} Luta` : `R${snap.boxing.round} Desc.`;
      $('floating-timer-time').textContent = formatTime(snap.boxing.remainingSec);
    } else {
      $('floating-timer-label').textContent = 'Descanso';
      $('floating-timer-time').textContent = formatTime(snap.rest.remainingSec);
    }
  }
}

function switchTab(tab) {
  if (!['a', 'b', 'cardio', 'history'].includes(tab)) return;
  currentTab = tab;
  if (location.hash !== `#${tab}`) {
    history.replaceState(null, '', `#${tab}`);
  }
  document.querySelectorAll('.tab-panel').forEach((el) => el.classList.add('hidden'));
  $(`tab-${tab}`).classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    if (active) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  $('timer-card').classList.toggle('hidden', tab === 'history');
  updateProgressBar();
  renderTimers(timers.getSnapshot());
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// =========================================================================
// Actions
// =========================================================================
function handleToggleSet(exId, setNum, restSec, isBoxing) {
  unlockAudio();
  const list = state.progress[exId] ? [...state.progress[exId]] : [];
  const idx = list.indexOf(setNum);
  const checking = idx === -1;

  if (checking) {
    list.push(setNum);
    if (!state.sessionStarts[currentTab]) {
      state.sessionStarts[currentTab] = Date.now();
    }
  } else {
    list.splice(idx, 1);
  }
  state.progress[exId] = list;
  saveState(state);

  vibrate(checking ? 25 : 15, state.settings.vibrate);
  renderWorkout(currentTab);

  // Auto rest timer on checking a non-boxing set
  if (checking && !isBoxing && state.settings.autoRest && restSec > 0) {
    const workout = getActiveWorkout(state, currentTab);
    const totalSets = workout.exercises.reduce((acc, ex) => acc + ex.sets, 0);
    const doneSets = workout.exercises.reduce(
      (acc, ex) => acc + (state.progress[ex.id] || []).length,
      0
    );
    if (doneSets < totalSets) {
      timers.startRest(restSec);
    }
  }
}

function handleFinishWorkout(tabKey) {
  const workout = getActiveWorkout(state, tabKey);
  let totalSets = 0;
  let doneSets = 0;
  workout.exercises.forEach((ex) => {
    totalSets += ex.sets;
    doneSets += (state.progress[ex.id] || []).length;
  });

  if (doneSets === 0) {
    showToast('Marque pelo menos 1 série antes de finalizar!');
    return;
  }

  const now = new Date();
  const dateStr = now.toLocaleDateString('pt-BR');
  const isoStr = now.toISOString();
  const startedAt = state.sessionStarts[tabKey];
  const durationSec = startedAt ? Math.min(4 * 3600, Math.round((now.getTime() - startedAt) / 1000)) : 0;

  // Salva cargas atuais como referência ("Última") e no gráfico de evolução
  let loggedWeightsCount = 0;
  workout.exercises.forEach((ex) => {
    const log = state.logs[ex.id];
    if (log) {
      if (String(log.weight || '').trim()) {
        log.lastWeight = String(log.weight).trim();
        if (recordWeightPoint(state, ex.id, log.weight, log.reps, isoStr, dateStr)) {
          loggedWeightsCount++;
          selectedChartExId = ex.id;
        }
      }
      if (String(log.reps || '').trim()) log.lastReps = String(log.reps).trim();
    }
    delete state.progress[ex.id];
  });
  delete state.sessionStarts[tabKey];

  const entry = {
    id: Date.now(),
    type: tabKey.toUpperCase(),
    title: workout.short,
    isoDate: isoStr,
    date: dateStr,
    time: now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    durationSec,
    doneSets,
    totalSets,
    pct: Math.round((doneSets / totalSets) * 100)
  };

  state.history.unshift(entry);
  saveState(state);
  playVictory(state.settings.sound);
  vibrate([120, 60, 120, 60, 220], state.settings.vibrate);

  renderWorkout(tabKey);
  renderHistory();
  showToast(
    loggedWeightsCount > 0
      ? `${workout.short} salvo + ${loggedWeightsCount} carga${loggedWeightsCount > 1 ? 's' : ''} no gráfico!`
      : `${workout.short} salvo no histórico!`
  );
  switchTab('history');
}

function handleResetWorkout(tabKey) {
  const workout = getActiveWorkout(state, tabKey);
  askConfirm(
    `Zerar ${workout.short}?`,
    'As séries marcadas nesta sessão serão desmarcadas. Seu histórico e cargas anteriores serão mantidos.',
    'Zerar séries',
    () => {
      workout.exercises.forEach((ex) => {
        delete state.progress[ex.id];
      });
      delete state.sessionStarts[tabKey];
      saveState(state);
      renderWorkout(tabKey);
      showToast(`${workout.short} zerado.`);
    }
  );
}

// =========================================================================
// Editor de Exercícios e Séries
// =========================================================================
function ensureCustomList(tabKey) {
  if (!state.customWorkouts || typeof state.customWorkouts !== 'object') {
    state.customWorkouts = {};
  }
  if (!Array.isArray(state.customWorkouts[tabKey])) {
    state.customWorkouts[tabKey] = cloneExercisesList(WORKOUTS[tabKey].exercises);
  }
  return state.customWorkouts[tabKey];
}

function populateSvgSelect() {
  const sel = $('ex-form-svg');
  if (sel.options.length > 0) return;
  sel.innerHTML = SVG_OPTIONS.map(
    (opt) => `<option value="${opt.key}">${opt.label}</option>`
  ).join('');
}

function updateEditorPreview() {
  const key = $('ex-form-svg').value || 'squat';
  $('ex-form-preview').innerHTML = SVGS[key] || SVGS.squat;
}

function openExerciseEditor(tabKey, exId = '') {
  populateSvgSelect();
  $('ex-form-tab').value = tabKey;
  $('ex-form-id').value = exId;

  const isEdit = Boolean(exId);
  $('exercise-modal-title').textContent = isEdit ? 'Editar exercício' : 'Novo exercício';
  $('ex-form-edit-tools').classList.toggle('hidden', !isEdit);

  if (isEdit) {
    const workout = getActiveWorkout(state, tabKey);
    const idx = workout.exercises.findIndex((e) => e.id === exId);
    const ex = workout.exercises[idx];
    if (!ex) return;
    $('ex-form-name').value = ex.name || '';
    $('ex-form-equipment').value = ex.equipment || '';
    $('ex-form-muscle').value = ex.muscle || '';
    $('ex-form-sets').value = String(ex.sets || 3);
    $('ex-form-reps').value = ex.reps || '10–12 reps';
    $('ex-form-rest').value = String(ex.restSec ?? 60);
    $('ex-form-type').value = ex.isBoxing ? 'boxing' : ex.usesWeight ? 'weight' : 'body';
    $('ex-form-svg').value = ex.svgKey || 'squat';
    $('ex-form-tip').value = ex.tip || '';
    $('ex-form-up').disabled = idx <= 0;
    $('ex-form-down').disabled = idx >= workout.exercises.length - 1;
  } else {
    $('ex-form-name').value = '';
    $('ex-form-equipment').value = '';
    $('ex-form-muscle').value = '';
    $('ex-form-sets').value = '3';
    $('ex-form-reps').value = '10–12 reps';
    $('ex-form-rest').value = '60';
    $('ex-form-type').value = tabKey === 'cardio' ? 'body' : 'weight';
    $('ex-form-svg').value = tabKey === 'cardio' ? 'boxing' : 'squat';
    $('ex-form-tip').value = '';
  }

  updateEditorPreview();
  openModal('exercise-modal');
  setTimeout(() => $('ex-form-name').focus(), 40);
}

function handleSaveExercise(e) {
  e.preventDefault();
  const tabKey = $('ex-form-tab').value;
  const exId = $('ex-form-id').value;
  const name = $('ex-form-name').value.trim();
  if (!name) {
    showToast('Informe o nome do exercício.');
    return;
  }

  const sets = Math.max(1, Math.min(10, Number($('ex-form-sets').value) || 3));
  const restSec = Math.max(0, Math.min(600, Number($('ex-form-rest').value) || 0));
  const type = $('ex-form-type').value;
  const list = ensureCustomList(tabKey);

  const payload = {
    id: exId || `c_${Date.now().toString(36)}`,
    name,
    equipment: $('ex-form-equipment').value.trim() || 'Livre',
    muscle: $('ex-form-muscle').value.trim() || 'Geral',
    sets,
    reps: $('ex-form-reps').value.trim() || '10–12 reps',
    rest: formatRestLabel(restSec),
    restSec,
    usesWeight: type === 'weight',
    isBoxing: type === 'boxing',
    svgKey: $('ex-form-svg').value || 'squat',
    tip: $('ex-form-tip').value.trim() || 'Execute com postura firme e movimento controlado.'
  };

  if (exId) {
    const idx = list.findIndex((item) => item.id === exId);
    if (idx !== -1) list[idx] = payload;
    // Se reduziu o número de séries, remove marcações excedentes
    if (Array.isArray(state.progress[exId])) {
      state.progress[exId] = state.progress[exId].filter((n) => n <= sets);
    }
    showToast('Exercício atualizado!');
  } else {
    list.push(payload);
    showToast('Exercício adicionado!');
  }

  saveState(state);
  closeModal('exercise-modal');
  renderWorkout(tabKey);
  renderHistory();
}

function handleMoveExercise(direction) {
  const tabKey = $('ex-form-tab').value;
  const exId = $('ex-form-id').value;
  const list = ensureCustomList(tabKey);
  const idx = list.findIndex((item) => item.id === exId);
  const targetIdx = idx + direction;
  if (idx === -1 || targetIdx < 0 || targetIdx >= list.length) return;
  [list[idx], list[targetIdx]] = [list[targetIdx], list[idx]];
  saveState(state);
  renderWorkout(tabKey);
  $('ex-form-up').disabled = targetIdx <= 0;
  $('ex-form-down').disabled = targetIdx >= list.length - 1;
}

function handleDeleteExercise() {
  const tabKey = $('ex-form-tab').value;
  const exId = $('ex-form-id').value;
  const list = ensureCustomList(tabKey);
  const ex = list.find((item) => item.id === exId);
  if (!ex) return;

  closeModal('exercise-modal');
  askConfirm(
    `Excluir "${ex.name}"?`,
    'O exercício sai da ficha deste treino. Se já houver registros no gráfico de carga, eles ficam preservados.',
    'Excluir',
    () => {
      state.customWorkouts[tabKey] = list.filter((item) => item.id !== exId);
      delete state.progress[exId];
      saveState(state);
      renderWorkout(tabKey);
      renderHistory();
      showToast('Exercício removido.');
    }
  );
}

function handleRestoreWorkout(tabKey) {
  const label = WORKOUTS[tabKey].short;
  askConfirm(
    `Restaurar ${label} padrão?`,
    'Suas edições e exercícios extras deste treino serão substituídos pela ficha original. O histórico e o gráfico de carga continuam salvos.',
    'Restaurar',
    () => {
      if (state.customWorkouts) {
        delete state.customWorkouts[tabKey];
        if (Object.keys(state.customWorkouts).length === 0) {
          state.customWorkouts = null;
        }
      }
      saveState(state);
      renderWorkout(tabKey);
      renderHistory();
      showToast(`${label} restaurado ao padrão.`);
    }
  );
}

function handleExportBackup() {
  const payload = buildBackupPayload(state);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `fullbody-casa-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Backup JSON exportado!');
}

// =========================================================================
// Event Listeners
// =========================================================================
// Bottom nav
document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

// Header sound toggle
$('btn-sound').addEventListener('click', () => {
  unlockAudio();
  state.settings.sound = !state.settings.sound;
  saveState(state);
  syncHeaderControls();
  renderHistory();
  showToast(state.settings.sound ? 'Som ativado' : 'Som silenciado');
});

// Header Wake Lock toggle
$('btn-wake').addEventListener('click', async () => {
  const btn = $('btn-wake');
  const nextWanted = btn.getAttribute('aria-pressed') !== 'true';
  await setWakeLock(nextWanted, (active, supported) => {
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
    btn.title = active ? 'Tela mantida ligada' : 'Manter tela ligada';
    if (!supported) showToast('Seu navegador não suporta manter a tela ligada.');
    else showToast(active ? 'Tela permanecerá ligada durante o treino' : 'Bloqueio automático restaurado');
  });
});

// Header install button
$('btn-install').addEventListener('click', () => {
  if (deferredInstallPrompt) {
    $('native-install-box').classList.remove('hidden');
  } else {
    $('native-install-box').classList.add('hidden');
  }
  openModal('install-modal');
});

// Native 1-tap install button inside modal
$('btn-native-install').addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $('native-install-box').classList.add('hidden');
  closeModal('install-modal');
  if (choice?.outcome === 'accepted') {
    showToast('App instalado na tela inicial!');
    $('btn-install').classList.add('hidden');
  }
});

// Close modals
document.querySelectorAll('[data-close-modal]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
});
document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) backdrop.classList.add('hidden');
  });
});
$('confirm-modal-ok').addEventListener('click', () => {
  const fn = pendingConfirmFn;
  pendingConfirmFn = null;
  closeModal('confirm-modal');
  fn?.();
});

// Timer controls
$('mode-rest-btn').addEventListener('click', () => timers.setMode('rest'));
$('mode-boxing-btn').addEventListener('click', () => timers.setMode('boxing'));
$('rest-toggle-btn').addEventListener('click', () => {
  unlockAudio();
  timers.toggleRest();
});
$('rest-reset-btn').addEventListener('click', () => timers.resetRest());
document.querySelectorAll('.preset-btn[data-rest]').forEach((btn) => {
  btn.addEventListener('click', () => {
    unlockAudio();
    timers.startRest(Number(btn.dataset.rest));
  });
});
$('boxing-toggle-btn').addEventListener('click', () => {
  unlockAudio();
  timers.toggleBoxing();
});
$('boxing-reset-btn').addEventListener('click', () => timers.resetBoxing());

// Boxing config selects
function syncBoxingSelects() {
  $('cfg-rounds').value = String(state.settings.boxingRounds || 4);
  $('cfg-work').value = String(state.settings.boxingWorkSec || 120);
  $('cfg-rest').value = String(state.settings.boxingRestSec || 60);
}
['cfg-rounds', 'cfg-work', 'cfg-rest'].forEach((id) => {
  $(id).addEventListener('change', () => {
    const rounds = Number($('cfg-rounds').value) || 4;
    const workSec = Number($('cfg-work').value) || 120;
    const restSec = Number($('cfg-rest').value) || 60;
    state.settings.boxingRounds = rounds;
    state.settings.boxingWorkSec = workSec;
    state.settings.boxingRestSec = restSec;
    saveState(state);
    timers.applyBoxingConfig(rounds, workSec, restSec);
  });
});

// Floating pill click scrolls to timer
$('floating-timer').addEventListener('click', () => {
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// Delegated clicks inside main
document.querySelector('.app-main').addEventListener('click', (e) => {
  const target = e.target.closest('[data-action]');
  if (!target) return;
  const action = target.dataset.action;

  if (action === 'toggle-set') {
    handleToggleSet(
      target.dataset.ex,
      Number(target.dataset.set),
      Number(target.dataset.rest) || 60,
      target.dataset.boxing === '1'
    );
  } else if (action === 'toggle-detail') {
    const id = target.dataset.ex;
    if (openDetails.has(id)) openDetails.delete(id);
    else openDetails.add(id);
    renderWorkout(currentTab);
  } else if (action === 'open-boxing-timer') {
    unlockAudio();
    timers.setMode('boxing');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    showToast('Modo Rounds de Boxe pronto!');
  } else if (action === 'finish-workout') {
    handleFinishWorkout(target.dataset.tab);
  } else if (action === 'reset-workout') {
    handleResetWorkout(target.dataset.tab);
  } else if (action === 'new-exercise') {
    openExerciseEditor(target.dataset.tab, '');
  } else if (action === 'edit-exercise') {
    openExerciseEditor(target.dataset.tab, target.dataset.ex);
  } else if (action === 'restore-workout') {
    handleRestoreWorkout(target.dataset.tab);
  } else if (action === 'switch-tab') {
    switchTab(target.dataset.tab);
  } else if (action === 'export-backup') {
    handleExportBackup();
  } else if (action === 'import-backup') {
    $('import-file-input').click();
  } else if (action === 'delete-history') {
    const id = String(target.dataset.id);
    askConfirm(
      'Remover sessão?',
      'Esta sessão será removida permanentemente do histórico.',
      'Remover',
      () => {
        state.history = state.history.filter((item) => String(item.id) !== id);
        saveState(state);
        renderHistory();
        showToast('Sessão removida.');
      }
    );
  } else if (action === 'clear-history') {
    askConfirm(
      'Limpar todo o histórico?',
      'Todas as sessões registradas serão apagadas. Exporte um backup antes se quiser guardar seus dados.',
      'Limpar tudo',
      () => {
        state.history = [];
        saveState(state);
        renderHistory();
        showToast('Histórico limpo.');
      }
    );
  }
});

// Delegated inputs (weight, reps, notes)
document.querySelector('.app-main').addEventListener('input', (e) => {
  const el = e.target;
  const field = el.dataset?.logField;
  const exId = el.dataset?.ex;
  if (!field || !exId) return;
  if (!state.logs[exId]) state.logs[exId] = {};
  state.logs[exId][field] = el.value;
  saveState(state);
});

// Delegated settings switches & chart exercise selector
document.querySelector('.app-main').addEventListener('change', (e) => {
  if (e.target.dataset?.action === 'change-chart-ex') {
    selectedChartExId = e.target.value;
    renderHistory();
    return;
  }
  const key = e.target.dataset?.setting;
  if (!key) return;
  state.settings[key] = Boolean(e.target.checked);
  saveState(state);
  syncHeaderControls();
});

// Exercise editor modal controls
$('exercise-form').addEventListener('submit', handleSaveExercise);
$('ex-form-svg').addEventListener('change', updateEditorPreview);
$('ex-form-up').addEventListener('click', () => handleMoveExercise(-1));
$('ex-form-down').addEventListener('click', () => handleMoveExercise(1));
$('ex-form-delete').addEventListener('click', handleDeleteExercise);

// Import backup JSON
$('import-file-input').addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const parsed = parseAndValidateBackup(String(ev.target?.result || ''));
      if (parsed.progress) state.progress = parsed.progress;
      if (parsed.logs) state.logs = parsed.logs;
      if (parsed.customWorkouts) state.customWorkouts = parsed.customWorkouts;
      if (parsed.weightHistory) state.weightHistory = parsed.weightHistory;
      if (parsed.history) state.history = parsed.history;
      if (parsed.settings) state.settings = { ...state.settings, ...parsed.settings };
      saveState(state);
      syncHeaderControls();
      syncBoxingSelects();
      timers.applyBoxingConfig(
        state.settings.boxingRounds,
        state.settings.boxingWorkSec,
        state.settings.boxingRestSec
      );
      renderAllTabs();
      showToast('Backup importado com sucesso!');
    } catch (err) {
      showToast(err?.message || 'Arquivo JSON inválido.');
    }
  };
  reader.readAsText(file);
});

// Visibility recovery (fixes timers & wake lock after screen lock)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    timers.syncNow();
    updateSessionClock();
    reacquireWakeLockIfNeeded((active) => {
      $('btn-wake').classList.toggle('active', active);
      $('btn-wake').setAttribute('aria-pressed', String(active));
    });
  }
});

// Observe timer card visibility for floating pill
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      timerCardVisible = entries[0]?.isIntersecting ?? true;
      renderTimers(timers.getSnapshot());
    },
    { threshold: 0.15 }
  );
  io.observe($('timer-card'));
}

// Connection badge
window.addEventListener('online', updateConnectionStatus);
window.addEventListener('offline', updateConnectionStatus);

// PWA install prompt
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  $('native-install-box').classList.remove('hidden');
  $('btn-install').classList.remove('hidden');
});

window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  $('btn-install').classList.add('hidden');
  closeModal('install-modal');
  showToast('Full Body Casa instalado!');
});

// Service Worker registration & seamless update banner
$('btn-sw-update').addEventListener('click', () => {
  if (waitingWorker) {
    waitingWorker.postMessage({ type: 'SKIP_WAITING' });
  } else {
    location.reload();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { scope: './' });

      if (reg.waiting) {
        waitingWorker = reg.waiting;
        $('update-banner').classList.remove('hidden');
      }

      reg.addEventListener('updatefound', () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener('statechange', () => {
          if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
            waitingWorker = newWorker;
            $('update-banner').classList.remove('hidden');
          }
        });
      });

      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        location.reload();
      });
    } catch {
      // Service worker requires HTTPS or localhost
    }
  });
}

// =========================================================================
// Boot
// =========================================================================
syncHeaderControls();
syncBoxingSelects();
updateConnectionStatus();
renderAllTabs();
switchTab(currentTab);
renderTimers(timers.getSnapshot());
sessionClockInterval = setInterval(updateSessionClock, 1000);
