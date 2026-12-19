// =========================================================================
// Persistência local segura + migração da v1 + backup JSON validado
// =========================================================================

const STORAGE_KEY = 'fb_casa_state_v2';
const LEGACY_PROGRESS_KEY = 'fb_casa_progress_v1';
const LEGACY_HISTORY_KEY = 'fb_casa_history_v1';

export const DEFAULT_SETTINGS = {
  sound: true,
  vibrate: true,
  autoRest: true,
  boxingRounds: 4,
  boxingWorkSec: 120,
  boxingRestSec: 60
};

export function createDefaultState() {
  return {
    version: 3,
    progress: {},       // { exId: [1, 2, ...] }
    sessionStarts: {},  // { a: timestampMs, b: timestampMs, cardio: timestampMs }
    logs: {},           // { exId: { weight: '', reps: '', note: '', lastWeight: '', lastReps: '' } }
    customWorkouts: null, // null = usa WORKOUTS padrão; quando editado, guarda { a: [...], b: [...], cardio: [...] }
    weightHistory: {},  // { exId: [{ isoDate, date, weight, reps }] }
    history: [],        // [{ id, type, title, isoDate, date, time, durationSec, doneSets, totalSets, pct }]
    settings: { ...DEFAULT_SETTINGS }
  };
}

function safeParse(raw, fallback) {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function loadState() {
  const saved = safeParse(localStorage.getItem(STORAGE_KEY), null);
  if (saved && typeof saved === 'object') {
    const base = createDefaultState();
    return {
      ...base,
      ...saved,
      progress: saved.progress && typeof saved.progress === 'object' ? saved.progress : {},
      sessionStarts: saved.sessionStarts && typeof saved.sessionStarts === 'object' ? saved.sessionStarts : {},
      logs: saved.logs && typeof saved.logs === 'object' ? saved.logs : {},
      customWorkouts:
        saved.customWorkouts && typeof saved.customWorkouts === 'object'
          ? saved.customWorkouts
          : null,
      weightHistory:
        saved.weightHistory && typeof saved.weightHistory === 'object'
          ? saved.weightHistory
          : {},
      history: Array.isArray(saved.history) ? saved.history : [],
      settings: { ...DEFAULT_SETTINGS, ...(saved.settings || {}) }
    };
  }

  // Migração transparente da versão HTML original (v1)
  const legacyProgress = safeParse(localStorage.getItem(LEGACY_PROGRESS_KEY), null);
  const legacyHistory = safeParse(localStorage.getItem(LEGACY_HISTORY_KEY), null);
  const state = createDefaultState();
  if (legacyProgress && typeof legacyProgress === 'object') {
    state.progress = legacyProgress;
  }
  if (Array.isArray(legacyHistory)) {
    state.history = legacyHistory.map((item) => ({
      ...item,
      isoDate: item.isoDate || guessIsoFromPtBr(item.date, item.id)
    }));
  }
  saveState(state);
  return state;
}

function guessIsoFromPtBr(dateStr, fallbackTs) {
  if (typeof dateStr === 'string' && /^\d{2}\/\d{2}\/\d{4}$/.test(dateStr)) {
    const [d, m, y] = dateStr.split('/').map(Number);
    const dt = new Date(y, m - 1, d, 12, 0, 0);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  if (typeof fallbackTs === 'number' && fallbackTs > 1e12) {
    return new Date(fallbackTs).toISOString();
  }
  return new Date().toISOString();
}

export function saveState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function buildBackupPayload(state) {
  return {
    app: 'Full Body Casa PWA',
    version: 3,
    exportedAt: new Date().toISOString(),
    progress: state.progress,
    logs: state.logs,
    customWorkouts: state.customWorkouts,
    weightHistory: state.weightHistory,
    history: state.history,
    settings: state.settings
  };
}

export function parseAndValidateBackup(rawText) {
  const data = JSON.parse(rawText);
  if (!data || typeof data !== 'object') {
    throw new Error('Formato inválido');
  }
  const hasKnownKey =
    'progress' in data ||
    'history' in data ||
    'logs' in data ||
    'settings' in data ||
    'customWorkouts' in data ||
    'weightHistory' in data;
  if (!hasKnownKey) {
    throw new Error('Arquivo não parece ser um backup do Full Body Casa');
  }
  return {
    progress: data.progress && typeof data.progress === 'object' ? data.progress : null,
    logs: data.logs && typeof data.logs === 'object' ? data.logs : null,
    customWorkouts:
      data.customWorkouts && typeof data.customWorkouts === 'object' ? data.customWorkouts : null,
    weightHistory:
      data.weightHistory && typeof data.weightHistory === 'object' ? data.weightHistory : null,
    history: Array.isArray(data.history) ? data.history : null,
    settings: data.settings && typeof data.settings === 'object' ? data.settings : null
  };
}

export function parseWeightNumber(val) {
  if (val === null || val === undefined) return NaN;
  const normalized = String(val).trim().replace(',', '.');
  if (!normalized) return NaN;
  const num = Number(normalized);
  return Number.isFinite(num) && num > 0 ? num : NaN;
}

export function recordWeightPoint(state, exId, weightVal, repsVal, isoDate, dateLabel) {
  const w = parseWeightNumber(weightVal);
  if (!Number.isFinite(w)) return false;
  if (!state.weightHistory || typeof state.weightHistory !== 'object') {
    state.weightHistory = {};
  }
  if (!Array.isArray(state.weightHistory[exId])) {
    state.weightHistory[exId] = [];
  }
  const entry = {
    isoDate,
    date: dateLabel,
    weight: w,
    reps: String(repsVal || '').trim()
  };
  state.weightHistory[exId].push(entry);
  // Mantém até os últimos 80 registros por exercício para leveza
  if (state.weightHistory[exId].length > 80) {
    state.weightHistory[exId] = state.weightHistory[exId].slice(-80);
  }
  return true;
}

export function getSuggestedNextWorkout(history) {
  const strength = history.filter((h) => h.type === 'A' || h.type === 'B');
  if (strength.length === 0) return 'a';
  return strength[0].type === 'A' ? 'b' : 'a';
}

export function formatLocalDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeStats(history) {
  const totalSessions = history.length;
  const totalSets = history.reduce((acc, item) => acc + (Number(item.doneSets) || 0), 0);

  // Conta treinos nos últimos 7 dias e sequência de dias ativos / semanas
  const dayCounts = new Map();
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let last7Days = 0;

  history.forEach((item) => {
    const dt = new Date(item.isoDate || guessIsoFromPtBr(item.date, item.id));
    if (Number.isNaN(dt.getTime())) return;
    const localDay = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
    const key = formatLocalDateKey(localDay);
    dayCounts.set(key, (dayCounts.get(key) || 0) + 1);
    const diffDays = Math.round((today - localDay) / 86400000);
    if (diffDays >= 0 && diffDays < 7) last7Days++;
  });

  // Sequência de semanas consecutivas com pelo menos 1 treino
  let weekStreak = 0;
  for (let w = 0; w < 52; w++) {
    let hit = false;
    for (let d = 0; d < 7; d++) {
      const check = new Date(today);
      check.setDate(today.getDate() - (w * 7 + d));
      if (dayCounts.has(formatLocalDateKey(check))) {
        hit = true;
        break;
      }
    }
    if (hit) weekStreak++;
    else if (w > 0) break;
  }

  return { totalSessions, totalSets, last7Days, weekStreak, dayCounts };
}
