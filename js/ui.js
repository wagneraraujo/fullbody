// =========================================================================
// Renderização segura da interface (HTML escaping em dados do usuário)
// =========================================================================
import { getActiveWorkout, getAllActiveExercises, WORKOUTS } from './data.js';
import { computeStats, formatLocalDateKey, getSuggestedNextWorkout } from './storage.js';
import { formatTime } from './timers.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderWorkoutTab(tabKey, state, openDetailsSet) {
  const workout = getActiveWorkout(state, tabKey);
  if (!workout) return '';

  const suggested = getSuggestedNextWorkout(state.history);
  const showSuggestBanner =
    (tabKey === 'a' || tabKey === 'b') &&
    suggested !== tabKey &&
    state.history.some((h) => h.type === 'A' || h.type === 'B');

  const suggestHtml = showSuggestBanner
    ? `
      <div class="suggested-banner">
        <span>Sugestão de hoje: <strong>${WORKOUTS[suggested].short}</strong> (alternância A/B)</span>
        <button type="button" data-action="switch-tab" data-tab="${suggested}">Ir para ${WORKOUTS[suggested].short}</button>
      </div>`
    : '';

  const totalSets = workout.exercises.reduce((acc, ex) => acc + ex.sets, 0);
  const doneSets = workout.exercises.reduce(
    (acc, ex) => acc + (state.progress[ex.id] || []).length,
    0
  );

  const heroHtml = `
    ${suggestHtml}
    <section class="hero-card">
      <div class="hero-top">
        <div>
          <h2 class="hero-title">${escapeHtml(workout.title)}</h2>
          <p class="hero-subtitle">${escapeHtml(workout.subtitle)}</p>
        </div>
        <span class="hero-badge">${workout.exercises.length} exerc.</span>
      </div>
      <div class="hero-footer">
        <span class="hero-meta-chip">Séries: <strong class="tabular">${doneSets}/${totalSets}</strong></span>
        <span class="hero-meta-chip">Duração: <strong>${escapeHtml(workout.estimate)}</strong></span>
        <div style="display:flex;align-items:center;gap:4px;">
          ${
            workout.isCustom
              ? `<button type="button" class="danger-link" data-action="restore-workout" data-tab="${tabKey}">Restaurar padrão</button>`
              : ''
          }
          ${
            doneSets > 0
              ? `<button type="button" class="danger-link" data-action="reset-workout" data-tab="${tabKey}">Zerar séries</button>`
              : ''
          }
        </div>
      </div>
    </section>
  `;

  const cardsHtml =
    workout.exercises.length > 0
      ? workout.exercises
          .map((ex, index) => renderExerciseCard(ex, index, tabKey, state, openDetailsSet.has(ex.id)))
          .join('')
      : `
        <div class="empty-state">
          <h4>Nenhum exercício neste treino</h4>
          <p>Toque em "+ Novo exercício" abaixo para montar sua ficha.</p>
        </div>`;

  const addBtnHtml = `
    <button type="button" class="btn btn-secondary btn-block" style="height:44px;font-size:13px;" data-action="new-exercise" data-tab="${tabKey}">
      + Novo exercício em ${escapeHtml(workout.short)}
    </button>
  `;

  const finishHtml = `
    <div class="finish-area">
      ${addBtnHtml}
      <button type="button" class="btn btn-primary btn-block" data-action="finish-workout" data-tab="${tabKey}">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
        Finalizar ${escapeHtml(workout.short)}
      </button>
      <p class="finish-hint">Registra no histórico, salva suas cargas no gráfico e zera as séries.</p>
    </div>
  `;

  return heroHtml + cardsHtml + finishHtml;
}

function renderExerciseCard(ex, index, tabKey, state, isOpen) {
  const checked = state.progress[ex.id] || [];
  const isComplete = checked.length >= ex.sets;
  const log = state.logs[ex.id] || {};
  const lastParts = [];
  if (log.lastWeight) lastParts.push(`${log.lastWeight} kg`);
  if (log.lastReps) lastParts.push(`${log.lastReps} reps`);
  const lastText = lastParts.join(' × ');

  let setsHtml = '';
  for (let s = 1; s <= ex.sets; s++) {
    const active = checked.includes(s);
    setsHtml += `
      <button
        type="button"
        class="set-btn ${active ? 'checked' : ''}"
        data-action="toggle-set"
        data-ex="${ex.id}"
        data-set="${s}"
        data-rest="${ex.restSec}"
        data-boxing="${ex.isBoxing ? '1' : '0'}"
        aria-pressed="${active}"
        aria-label="${escapeHtml(ex.name)} série ${s}"
      >
        <span class="set-idx">S${s}</span>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polyline points="20 6 9 17 4 12"/>
        </svg>
      </button>`;
  }

  const weightPlaceholder = log.lastWeight ? `Últ: ${log.lastWeight}` : 'ex: 20';
  const repsPlaceholder = log.lastReps ? `Últ: ${log.lastReps}` : ex.isBoxing ? '4 rounds' : 'ex: 12';

  const loadRowHtml = ex.usesWeight
    ? `
      <div class="ex-load-row">
        <div class="input-group">
          <label for="w-${ex.id}">Carga (kg)</label>
          <input id="w-${ex.id}" class="num-input tabular" type="number" inputmode="decimal" step="0.5" min="0" placeholder="${escapeHtml(weightPlaceholder)}" value="${escapeHtml(log.weight || '')}" data-log-field="weight" data-ex="${ex.id}" />
        </div>
        <div class="input-group">
          <label for="r-${ex.id}">Reps</label>
          <input id="r-${ex.id}" class="num-input tabular" type="text" inputmode="numeric" placeholder="${escapeHtml(repsPlaceholder)}" value="${escapeHtml(log.reps || '')}" data-log-field="reps" data-ex="${ex.id}" />
        </div>
        <button type="button" class="tip-toggle ${isOpen ? 'open' : ''}" data-action="toggle-detail" data-ex="${ex.id}" aria-expanded="${isOpen}">
          ${isOpen ? 'Ocultar' : 'Dica'}
        </button>
      </div>`
    : `
      <div style="display:flex;gap:8px;margin-top:10px;align-items:center;justify-content:space-between;">
        ${
          ex.isBoxing
            ? `<button type="button" class="btn btn-secondary" style="height:36px;font-size:11.5px;padding:0 12px;" data-action="open-boxing-timer">Abrir rounds 2×1</button>`
            : `<span style="font-size:11px;color:var(--text-dim);">Peso corporal / tempo</span>`
        }
        <button type="button" class="tip-toggle ${isOpen ? 'open' : ''}" data-action="toggle-detail" data-ex="${ex.id}" aria-expanded="${isOpen}">
          ${isOpen ? 'Ocultar dica' : 'Dica & nota'}
        </button>
      </div>`;

  const detailsHtml = isOpen
    ? `
      <div class="ex-details">
        <p class="ex-tip"><strong>Execução:</strong> ${escapeHtml(ex.tip)}</p>
        <textarea class="ex-note-input" rows="2" placeholder="Anotação pessoal (ex: pegada aberta, anilha de 10kg cada lado...)" data-log-field="note" data-ex="${ex.id}">${escapeHtml(log.note || '')}</textarea>
      </div>`
    : '';

  return `
    <article class="exercise-card ${isComplete ? 'is-complete' : ''}" id="card-${ex.id}">
      <div class="ex-top">
        <div class="ex-thumb">${ex.svg}</div>
        <div class="ex-info">
          <div class="ex-title-row">
            <h3 class="ex-name">${index + 1}. ${escapeHtml(ex.name)}</h3>
            <div style="display:flex;align-items:center;gap:5px;flex-shrink:0;">
              ${isComplete ? `<span class="ex-done-tag">✓ Feito</span>` : ''}
              <button
                type="button"
                class="ex-edit-btn"
                data-action="edit-exercise"
                data-tab="${tabKey}"
                data-ex="${escapeHtml(ex.id)}"
                aria-label="Editar ${escapeHtml(ex.name)}"
                title="Editar exercício"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M12 20h9"/>
                  <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/>
                </svg>
              </button>
            </div>
          </div>
          <div class="ex-chips">
            <span class="chip equip">${escapeHtml(ex.equipment)}</span>
            <span class="chip">${ex.sets}× ${escapeHtml(ex.reps)}</span>
            <span class="chip">⏱ ${escapeHtml(ex.rest)}</span>
            ${lastText ? `<span class="chip last">Última: ${escapeHtml(lastText)}</span>` : ''}
          </div>
        </div>
      </div>
      ${loadRowHtml}
      ${detailsHtml}
      <div class="ex-sets-row">
        <span class="sets-label">Séries</span>
        <div class="sets-grid">${setsHtml}</div>
      </div>
    </article>
  `;
}

export function renderHistoryTab(state, selectedChartExId = '') {
  const stats = computeStats(state.history);
  const heatmapHtml = renderHeatmap(stats.dayCounts);
  const progressionHtml = renderWeightChartSection(state, selectedChartExId);

  const settingsHtml = `
    <section class="panel-card">
      <div class="panel-head">
        <h3 class="panel-title">Preferências do Treino</h3>
      </div>
      <div class="setting-row">
        <div class="setting-info">
          <h4>Descanso automático</h4>
          <p>Inicia o cronômetro automaticamente ao marcar uma série.</p>
        </div>
        <label class="switch">
          <input type="checkbox" data-setting="autoRest" ${state.settings.autoRest ? 'checked' : ''} />
          <span class="switch-track"></span>
        </label>
      </div>
      <div class="setting-row">
        <div class="setting-info">
          <h4>Som dos alertas</h4>
          <p>Gongo realista no boxe e bipes nos últimos 3 segundos.</p>
        </div>
        <label class="switch">
          <input type="checkbox" data-setting="sound" ${state.settings.sound ? 'checked' : ''} />
          <span class="switch-track"></span>
        </label>
      </div>
      <div class="setting-row">
        <div class="setting-info">
          <h4>Vibração</h4>
          <p>Feedback tátil no fim do descanso e troca de round.</p>
        </div>
        <label class="switch">
          <input type="checkbox" data-setting="vibrate" ${state.settings.vibrate ? 'checked' : ''} />
          <span class="switch-track"></span>
        </label>
      </div>
    </section>
  `;

  const backupHtml = `
    <section class="panel-card">
      <div class="panel-head">
        <h3 class="panel-title">Backup Local (JSON)</h3>
      </div>
      <div class="backup-grid">
        <button type="button" class="btn btn-secondary" data-action="export-backup">⬇ Exportar JSON</button>
        <button type="button" class="btn btn-secondary" data-action="import-backup">⬆ Importar JSON</button>
      </div>
      <p style="margin:8px 0 0;font-size:11px;color:var(--text-dim);">
        Tudo fica salvo 100% no seu aparelho. Faça backup antes de limpar os dados do navegador.
      </p>
    </section>
  `;

  let listHtml = '';
  if (state.history.length === 0) {
    listHtml = `
      <div class="empty-state">
        <h4>Nenhum treino registrado ainda</h4>
        <p>Marque suas séries e toque em "Finalizar" para acompanhar sua evolução aqui.</p>
      </div>`;
  } else {
    listHtml = state.history
      .map((item) => {
        const badge = item.type === 'CARDIO' ? '🥊' : escapeHtml(item.type || '?');
        const durationText = item.durationSec ? ` • ${formatTime(item.durationSec)}` : '';
        return `
          <div class="history-item">
            <div class="history-left">
              <div class="history-badge">${badge}</div>
              <div style="min-width:0;">
                <p class="history-title">${escapeHtml(item.title)}</p>
                <p class="history-meta">${escapeHtml(item.date)} às ${escapeHtml(item.time)}${escapeHtml(durationText)}</p>
              </div>
            </div>
            <div class="history-right">
              <div class="history-score">
                <p class="history-pct tabular">${Number(item.pct) || 0}%</p>
                <p class="history-sets tabular">${Number(item.doneSets) || 0}/${Number(item.totalSets) || 0} séries</p>
              </div>
              <button type="button" class="del-btn" data-action="delete-history" data-id="${escapeHtml(item.id)}" aria-label="Remover sessão" title="Remover">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polyline points="3 6 5 6 21 6"/>
                  <path d="M19 6l-1 14H6L5 6"/>
                  <path d="M10 11v6M14 11v6"/>
                </svg>
              </button>
            </div>
          </div>`;
      })
      .join('');
  }

  return `
    <div class="stats-grid">
      <div class="stat-card">
        <p class="stat-label">Treinos</p>
        <p class="stat-value tabular">${stats.totalSessions}</p>
      </div>
      <div class="stat-card">
        <p class="stat-label">Séries</p>
        <p class="stat-value accent tabular">${stats.totalSets}</p>
      </div>
      <div class="stat-card">
        <p class="stat-label">Sequência</p>
        <p class="stat-value tabular">${stats.weekStreak}<span style="font-size:12px;color:var(--text-muted);font-weight:700;"> sem</span></p>
      </div>
    </div>

    <section class="panel-card">
      <div class="panel-head">
        <h3 class="panel-title">Consistência (últimas 12 semanas)</h3>
        <span style="font-size:11px;color:var(--text-muted);font-weight:700;" class="tabular">${stats.last7Days} nos últimos 7d</span>
      </div>
      ${heatmapHtml}
    </section>

    ${progressionHtml}

    ${settingsHtml}
    ${backupHtml}

    <section class="stack" style="gap:9px;">
      <div style="display:flex;align-items:center;justify-content:space-between;padding:0 2px;">
        <h3 class="panel-title">Últimas sessões</h3>
        ${
          state.history.length > 0
            ? `<button type="button" class="danger-link" data-action="clear-history">Limpar tudo</button>`
            : ''
        }
      </div>
      ${listHtml}
    </section>
  `;
}

function renderHeatmap(dayCounts) {
  const weeks = 12;
  const totalDays = weeks * 7;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const todayKey = formatLocalDateKey(today);

  // Alinha início ao domingo/segunda para visual limpo
  const start = new Date(today);
  start.setDate(today.getDate() - (totalDays - 1));

  let cells = '';
  for (let i = 0; i < totalDays; i++) {
    const dt = new Date(start);
    dt.setDate(start.getDate() + i);
    const key = formatLocalDateKey(dt);
    const count = dayCounts.get(key) || 0;
    const lv = count === 0 ? '' : count === 1 ? 'lv1' : count === 2 ? 'lv2' : 'lv3';
    const isToday = key === todayKey ? 'today' : '';
    const label = `${dt.toLocaleDateString('pt-BR')}: ${count} treino${count === 1 ? '' : 's'}`;
    cells += `<div class="hm-cell ${lv} ${isToday}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}"></div>`;
  }

  return `
    <div class="heatmap-wrap">
      <div class="heatmap-grid">${cells}</div>
    </div>
    <div class="hm-legend">
      <span>12 semanas atrás</span>
      <span class="hm-scale">
        Menos
        <span style="background:rgba(255,255,255,0.06);"></span>
        <span style="background:rgba(227,30,38,0.35);"></span>
        <span style="background:rgba(227,30,38,0.68);"></span>
        <span style="background:#ff3b42;"></span>
        Mais
      </span>
      <span>Hoje</span>
    </div>
  `;
}

function formatKg(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '—';
  return Number.isInteger(num) ? `${num}` : num.toFixed(1).replace('.', ',');
}

function shortDate(ptBrOrIso) {
  if (typeof ptBrOrIso === 'string' && /^\d{2}\/\d{2}\/\d{4}$/.test(ptBrOrIso)) {
    return ptBrOrIso.slice(0, 5);
  }
  const dt = new Date(ptBrOrIso);
  if (Number.isNaN(dt.getTime())) return '';
  return `${String(dt.getDate()).padStart(2, '0')}/${String(dt.getMonth() + 1).padStart(2, '0')}`;
}

export function renderWeightChartSection(state, selectedExId) {
  const wh = state.weightHistory || {};
  const allExercises = getAllActiveExercises(state);
  const exMap = new Map(allExercises.map((e) => [e.id, e]));

  // Lista todos os exercícios com carga OU que já tenham histórico salvo
  const optionIds = new Set();
  const options = [];
  allExercises.forEach((ex) => {
    const count = Array.isArray(wh[ex.id]) ? wh[ex.id].length : 0;
    if (ex.usesWeight || count > 0) {
      optionIds.add(ex.id);
      options.push({
        id: ex.id,
        label: `${ex.name} (${ex.workoutShort})`,
        count
      });
    }
  });
  Object.keys(wh).forEach((id) => {
    if (!optionIds.has(id) && Array.isArray(wh[id]) && wh[id].length > 0) {
      options.push({
        id,
        label: exMap.get(id)?.name || `Exercício (${id})`,
        count: wh[id].length
      });
    }
  });

  if (options.length === 0) {
    return '';
  }

  // Escolhe o exercício selecionado, ou o primeiro com dados, ou o primeiro da lista
  let activeId = selectedExId && options.some((o) => o.id === selectedExId) ? selectedExId : '';
  if (!activeId) {
    const withData = options.find((o) => o.count > 0);
    activeId = (withData || options[0]).id;
  }

  const points = Array.isArray(wh[activeId]) ? wh[activeId] : [];
  const selectHtml = `
    <select id="chart-ex-select" class="chart-select" data-action="change-chart-ex" aria-label="Selecionar exercício para o gráfico">
      ${options
        .map(
          (o) =>
            `<option value="${escapeHtml(o.id)}" ${o.id === activeId ? 'selected' : ''}>${escapeHtml(o.label)}${o.count > 0 ? ` — ${o.count} reg.` : ''}</option>`
        )
        .join('')}
    </select>`;

  if (points.length === 0) {
    return `
      <section class="panel-card">
        <div class="panel-head">
          <h3 class="panel-title">Evolução de carga</h3>
        </div>
        ${selectHtml}
        <div class="chart-empty" style="margin-top:10px;">
          Ainda sem registros de peso para este exercício.<br/>
          Preencha o campo <strong>Carga (kg)</strong> e toque em <strong>Finalizar</strong> no treino para gerar o gráfico.
        </div>
      </section>`;
  }

  const latest = points[points.length - 1];
  const first = points[0];
  const maxWeight = Math.max(...points.map((p) => Number(p.weight) || 0));
  const minWeight = Math.min(...points.map((p) => Number(p.weight) || 0));
  const delta = Number(latest.weight) - Number(first.weight);
  const deltaClass = delta > 0 ? 'up' : delta < 0 ? 'down' : '';
  const deltaLabel = delta > 0 ? `+${formatKg(delta)} kg` : `${formatKg(delta)} kg`;

  // Construção do SVG (viewBox fixo 340 x 150)
  const W = 340;
  const H = 150;
  const padL = 38;
  const padR = 14;
  const padT = 18;
  const padB = 26;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;

  const ySpan = maxWeight - minWeight;
  const yMin = Math.max(0, ySpan === 0 ? minWeight - 5 : minWeight - ySpan * 0.18);
  const yMax = ySpan === 0 ? maxWeight + 5 : maxWeight + ySpan * 0.18;
  const yRange = Math.max(1, yMax - yMin);

  const coords = points.map((p, i) => {
    const x =
      points.length === 1 ? padL + innerW / 2 : padL + (i / (points.length - 1)) * innerW;
    const y = padT + (1 - (Number(p.weight) - yMin) / yRange) * innerH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), p };
  });

  const linePath = coords.map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x},${c.y}`).join(' ');
  const baseY = padT + innerH;
  const areaPath =
    coords.length > 1
      ? `${linePath} L${coords[coords.length - 1].x},${baseY} L${coords[0].x},${baseY} Z`
      : '';

  const guideYs = [padT, padT + innerH / 2, baseY];
  const guideVals = [yMax, (yMax + yMin) / 2, yMin];
  const guidesHtml = guideYs
    .map(
      (gy, idx) => `
      <line x1="${padL}" y1="${gy.toFixed(1)}" x2="${W - padR}" y2="${gy.toFixed(1)}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="3 3"/>
      <text x="${padL - 6}" y="${(gy + 3.5).toFixed(1)}" text-anchor="end" fill="#8b7f7f" font-size="9.5" font-weight="600">${formatKg(guideVals[idx])}</text>`
    )
    .join('');

  const dotsHtml = coords
    .map((c, i) => {
      const isPr = Number(c.p.weight) === maxWeight;
      const isLast = i === coords.length - 1;
      const fill = isPr ? '#22c55e' : isLast ? '#ff3b42' : '#f7f4f4';
      const r = isPr || isLast ? 4.2 : 3;
      const label = `${shortDate(c.p.date || c.p.isoDate)}: ${formatKg(c.p.weight)} kg${c.p.reps ? ` × ${c.p.reps}` : ''}`;
      return `<circle cx="${c.x}" cy="${c.y}" r="${r}" fill="${fill}" stroke="#120e0e" stroke-width="1.5"><title>${escapeHtml(label)}</title></circle>`;
    })
    .join('');

  const xLabelsHtml =
    coords.length === 1
      ? `<text x="${coords[0].x}" y="${H - 6}" text-anchor="middle" fill="#8b7f7f" font-size="9.5">${escapeHtml(shortDate(first.date || first.isoDate))}</text>`
      : `
        <text x="${padL}" y="${H - 6}" text-anchor="start" fill="#8b7f7f" font-size="9.5">${escapeHtml(shortDate(first.date || first.isoDate))}</text>
        <text x="${W - padR}" y="${H - 6}" text-anchor="end" fill="#8b7f7f" font-size="9.5">${escapeHtml(shortDate(latest.date || latest.isoDate))}</text>`;

  const gradId = `cg-${activeId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  return `
    <section class="panel-card">
      <div class="panel-head">
        <h3 class="panel-title">Evolução de carga</h3>
        <span style="font-size:11px;color:var(--text-muted);font-weight:700;" class="tabular">${points.length} ${points.length === 1 ? 'registro' : 'registros'}</span>
      </div>
      ${selectHtml}
      <div class="chart-stats">
        <div class="chart-kpi">
          <span>Atual</span>
          <strong class="tabular">${formatKg(latest.weight)} kg</strong>
        </div>
        <div class="chart-kpi">
          <span>Recorde</span>
          <strong class="tabular" style="color:var(--success);">${formatKg(maxWeight)} kg</strong>
        </div>
        <div class="chart-kpi">
          <span>Evolução</span>
          <strong class="tabular ${deltaClass}">${points.length > 1 ? deltaLabel : '—'}</strong>
        </div>
      </div>
      <div class="chart-box">
        <svg viewBox="0 0 ${W} ${H}" class="chart-svg" role="img" aria-label="Gráfico de evolução de carga em quilogramas">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="#e31e26" stop-opacity="0.38"/>
              <stop offset="100%" stop-color="#e31e26" stop-opacity="0.02"/>
            </linearGradient>
          </defs>
          ${guidesHtml}
          ${areaPath ? `<path d="${areaPath}" fill="url(#${gradId})"/>` : ''}
          ${coords.length > 1 ? `<path d="${linePath}" fill="none" stroke="#ff3b42" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
          ${dotsHtml}
          ${xLabelsHtml}
        </svg>
        <div class="chart-caption">
          <span>● Verde = recorde pessoal</span>
          <span>Última: ${escapeHtml(latest.date)}${latest.reps ? ` (${escapeHtml(latest.reps)} reps)` : ''}</span>
        </div>
      </div>
    </section>`;
}
