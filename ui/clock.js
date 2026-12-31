import { pad2 } from '../shared/schedule-engine.js';
import {
  WORLD_TIMEZONES,
  formatOffsetDiff,
  formatTzDay,
  formatTzLongDate,
  formatTzTime,
  formatUtcOffset,
  getBrowserTimezone,
  getTimePartsInTz,
  isDaytimeInTz,
  resolveClockTimezone,
} from '../shared/timezones.js';
import { playTimerDoneChime, stopAlarmSound } from '../shared/sounds.js';

// ── Analog Clock Ticks Initialization ───────────────────────────────────────
export function initAnalogTicks() {
  const g = document.getElementById('analog-ticks');
  if (!g) return;
  g.innerHTML = '';
  const ns = 'http://www.w3.org/2000/svg';
  for (let i = 0; i < 60; i++) {
    const isHour = i % 5 === 0;
    const isCardinal = i % 15 === 0;
    const angle = (i * 6 * Math.PI) / 180;
    const rOuter = 86;
    const rInner = isCardinal ? 73 : isHour ? 77 : 82;
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', String(100 + Math.sin(angle) * rInner));
    line.setAttribute('y1', String(100 - Math.cos(angle) * rInner));
    line.setAttribute('x2', String(100 + Math.sin(angle) * rOuter));
    line.setAttribute('y2', String(100 - Math.cos(angle) * rOuter));
    line.setAttribute('stroke', isCardinal ? 'var(--accent-2)' : isHour ? 'var(--text)' : 'var(--text-dim)');
    line.setAttribute('stroke-width', isCardinal ? '2.8' : isHour ? '2' : '1');
    line.setAttribute('stroke-linecap', 'round');
    line.setAttribute('opacity', isHour ? '0.95' : '0.45');
    g.appendChild(line);
  }
}

export function renderMainClock(settings) {
  const now = new Date();
  const isCustomTz = Boolean(settings.clockTimezone && settings.clockTimezone !== 'local');
  const activeTz = resolveClockTimezone(settings.clockTimezone);
  const { hour: h, minute: m, second: s, millisecond: ms } = getTimePartsInTz(activeTz, now);

  // Analog/Digital visibility
  const analogWrap = document.getElementById('analog-wrap');
  const digitalWrap = document.getElementById('digital-wrap');
  if (analogWrap && digitalWrap) {
    analogWrap.classList.toggle('hidden', settings.clockStyle === 'digital');
    digitalWrap.classList.toggle('hidden', settings.clockStyle === 'analog');
  }

  // Segmented toggle active state
  document.querySelectorAll('[data-clock-style]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.clockStyle === settings.clockStyle);
  });

  // Analog hands
  const secHand = document.getElementById('hand-second');
  const minHand = document.getElementById('hand-minute');
  const hrHand = document.getElementById('hand-hour');
  if (secHand) {
    secHand.classList.toggle('hidden', !settings.showSeconds);
    const secDeg = (s + ms / 1000) * 6;
    secHand.setAttribute('transform', `rotate(${secDeg} 100 100)`);
  }
  if (minHand) {
    const minDeg = (m + s / 60) * 6;
    minHand.setAttribute('transform', `rotate(${minDeg} 100 100)`);
  }
  if (hrHand) {
    const hrDeg = ((h % 12) + m / 60 + s / 3600) * 30;
    hrHand.setAttribute('transform', `rotate(${hrDeg} 100 100)`);
  }

  // Digital readout
  const hmEl = document.getElementById('digital-hm');
  const secEl = document.getElementById('digital-sec');
  const ampmEl = document.getElementById('digital-ampm');
  if (hmEl) {
    const dispH = settings.hour12 ? (h % 12 || 12) : h;
    hmEl.textContent = settings.hour12 ? `${dispH}:${pad2(m)}` : `${pad2(dispH)}:${pad2(m)}`;
  }
  if (secEl) {
    secEl.textContent = settings.showSeconds ? pad2(s) : '';
  }
  if (ampmEl) {
    ampmEl.textContent = settings.hour12 ? (h >= 12 ? 'PM' : 'AM') : '24H';
  }

  const dateEl = document.getElementById('clock-date');
  if (dateEl) {
    dateEl.textContent = formatTzLongDate(activeTz, now);
  }

  const tzBtn = document.getElementById('clock-tz-btn');
  const tzText = document.getElementById('clock-tz-text');
  if (tzText) {
    const offsetStr = formatUtcOffset(activeTz, now);
    const meta = WORLD_TIMEZONES.find((t) => t.tz === activeTz);
    const label = isCustomTz && meta ? `${meta.city} (${activeTz})` : activeTz;
    const diffStr = isCustomTz ? ` · ${formatOffsetDiff(activeTz, now, 'local')} vs local` : '';
    tzText.textContent = `${label} · ${offsetStr}${diffStr}`;
  }
  if (tzBtn) {
    tzBtn.classList.toggle('is-custom', isCustomTz);
  }
}

// ── World Clock ─────────────────────────────────────────────────────────────
export function populateTimezoneSelect() {
  const sel = document.getElementById('world-tz-select');
  if (sel && sel.options.length === 0) {
    for (const item of WORLD_TIMEZONES) {
      const opt = document.createElement('option');
      opt.value = item.tz;
      opt.textContent = `${item.city} (${item.region})`;
      sel.appendChild(opt);
    }
  }
}

export function populateClockTimezoneSelects() {
  const browserTz = getBrowserTimezone();
  const ids = ['clock-tz-inline', 'set-clock-tz'];
  for (const id of ids) {
    const sel = document.getElementById(id);
    if (!sel || sel.options.length > 0) continue;
    const autoOpt = document.createElement('option');
    autoOpt.value = 'local';
    autoOpt.textContent = `Auto — Browser Timezone (${browserTz})`;
    sel.appendChild(autoOpt);
    for (const item of WORLD_TIMEZONES) {
      const opt = document.createElement('option');
      opt.value = item.tz;
      opt.textContent = `${item.city} — ${item.tz}`;
      sel.appendChild(opt);
    }
  }
}

export function renderWorldClocks(worldClocks, settings, onRemove) {
  const container = document.getElementById('world-list');
  if (!container) return;
  const now = new Date();
  const baseTz = settings.clockTimezone && settings.clockTimezone !== 'local'
    ? settings.clockTimezone
    : null;

  if (!worldClocks || worldClocks.length === 0) {
    container.innerHTML = `<div class="empty-state"><div class="empty-emoji">🌍</div><h3>No world clocks added</h3><p>Pick a city above to compare live times.</p></div>`;
    return;
  }

  container.innerHTML = '';
  for (const tz of worldClocks) {
    const meta = WORLD_TIMEZONES.find((t) => t.tz === tz);
    const city = meta ? meta.city : tz.split('/').pop().replace(/_/g, ' ');
    const isDay = isDaytimeInTz(tz, now);
    const card = document.createElement('div');
    card.className = 'world-card';
    card.innerHTML = `
      <div style="min-width:0">
        <div class="world-city">
          <span>${isDay ? '☀️' : '🌙'}</span>
          <span>${city}</span>
        </div>
        <div class="world-meta">${formatTzDay(tz, now)} · ${formatOffsetDiff(tz, now, baseTz)}${baseTz ? ' vs clock' : ''}</div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;">
        <div class="world-time">${formatTzTime(tz, now, { hour12: settings.hour12, showSeconds: settings.showSeconds })}</div>
        <button class="icon-btn" title="Remove ${city}" style="width:26px;height:26px;">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" style="width:14px;height:14px;">
            <line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>
    `;
    card.querySelector('button').addEventListener('click', () => onRemove(tz));
    container.appendChild(card);
  }
}

// ── Countdown Timers ────────────────────────────────────────────────────────
function formatDuration(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return h > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(s)}` : `${pad2(m)}:${pad2(s)}`;
}

export function renderTimers(timers, callbacks) {
  const container = document.getElementById('timers-list');
  if (!container) return;

  if (!timers || timers.length === 0) {
    container.innerHTML = `<div class="empty-state" style="padding:26px 12px;"><div class="empty-emoji">⏳</div><h3>No active timers</h3><p>Pick a preset or enter a duration above.</p></div>`;
    return;
  }

  const now = Date.now();
  const circumference = 2 * Math.PI * 22;
  container.innerHTML = '';

  for (const t of timers) {
    const remaining = t.status === 'running' ? Math.max(0, t.endMs - now) : t.status === 'done' ? 0 : t.remainingMs;
    const progress = t.durationMs > 0 ? Math.max(0, Math.min(1, remaining / t.durationMs)) : 0;
    const dashOffset = circumference * (1 - progress);
    const isDone = t.status === 'done' || (t.status === 'running' && remaining <= 0);

    const card = document.createElement('div');
    card.className = `timer-card${isDone ? ' done' : ''}`;
    card.innerHTML = `
      <svg class="timer-ring" viewBox="0 0 56 56">
        <circle cx="28" cy="28" r="22" fill="none" stroke="var(--border-strong)" stroke-width="4"></circle>
        <circle cx="28" cy="28" r="22" fill="none"
          stroke="${isDone ? 'var(--danger)' : 'var(--accent)'}"
          stroke-width="4" stroke-linecap="round"
          stroke-dasharray="${circumference}"
          stroke-dashoffset="${dashOffset}"></circle>
      </svg>
      <div style="flex:1;min-width:0;">
        <div style="font-size:21px;font-weight:700;font-variant-numeric:tabular-nums;line-height:1.1;">${formatDuration(remaining)}</div>
        <div class="muted text-xs" style="margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">
          ${t.label || 'Timer'}${isDone ? ' · Done!' : t.status === 'paused' ? ' · Paused' : ''}
        </div>
      </div>
      <div style="display:flex;gap:4px;flex-shrink:0;">
        ${isDone
    ? `<button class="btn btn-danger btn-xs" data-act="stop">Stop</button>`
    : `<button class="btn btn-xs" data-act="toggle">${t.status === 'running' ? 'Pause' : 'Resume'}</button>`}
        <button class="btn btn-ghost btn-xs" data-act="reset" title="Reset">↻</button>
        <button class="btn btn-ghost btn-xs" data-act="del" title="Delete">✕</button>
      </div>
    `;

    card.querySelector('[data-act="toggle"]')?.addEventListener('click', () => callbacks.onToggle(t.id));
    card.querySelector('[data-act="stop"]')?.addEventListener('click', () => {
      stopAlarmSound();
      callbacks.onStopDone(t.id);
    });
    card.querySelector('[data-act="reset"]')?.addEventListener('click', () => callbacks.onReset(t.id));
    card.querySelector('[data-act="del"]')?.addEventListener('click', () => callbacks.onDelete(t.id));
    container.appendChild(card);
  }
}

export function triggerLocalTimerChimeIfNeeded(timers, onUpdate) {
  // Ensures chime also plays immediately when popup is open
  let changed = false;
  const now = Date.now();
  for (const t of timers) {
    if (t.status === 'running' && t.endMs <= now) {
      t.status = 'done';
      t.remainingMs = 0;
      changed = true;
      playTimerDoneChime(t.soundId || 'chime').catch(() => {});
    }
  }
  if (changed) onUpdate();
}

// ── Precision Stopwatch ─────────────────────────────────────────────────────
export function createStopwatchController() {
  let running = false;
  let elapsedBefore = 0;
  let startPerf = 0;
  let laps = [];
  let lastLapTotal = 0;

  function currentElapsed() {
    return running ? elapsedBefore + (performance.now() - startPerf) : elapsedBefore;
  }

  function formatSw(ms) {
    const totalCs = Math.floor(ms / 10);
    const cs = totalCs % 100;
    const totalSec = Math.floor(totalCs / 100);
    const s = totalSec % 60;
    const m = Math.floor(totalSec / 60) % 60;
    const h = Math.floor(totalSec / 3600);
    return { main: `${pad2(h)}:${pad2(m)}:${pad2(s)}`, ms: `.${pad2(cs)}` };
  }

  function renderDisplay() {
    const mainEl = document.getElementById('sw-main');
    const msEl = document.getElementById('sw-ms');
    const f = formatSw(currentElapsed());
    if (mainEl) mainEl.textContent = f.main;
    if (msEl) msEl.textContent = f.ms;
  }

  function renderLaps() {
    const el = document.getElementById('sw-laps');
    if (!el) return;
    if (laps.length === 0) {
      el.innerHTML = '';
      return;
    }
    const splits = laps.map((l) => l.split);
    const best = laps.length >= 2 ? Math.min(...splits) : -1;
    const worst = laps.length >= 2 ? Math.max(...splits) : -1;
    el.innerHTML = laps.map((l, idx) => {
      const cls = l.split === best ? 'best' : l.split === worst ? 'worst' : '';
      const fSplit = formatSw(l.split);
      const fTot = formatSw(l.total);
      return `<div class="lap-row ${cls}">
        <span>#${laps.length - idx}</span>
        <span>+${fSplit.main}${fSplit.ms}</span>
        <span style="text-align:right">${fTot.main}${fTot.ms}</span>
      </div>`;
    }).join('');
  }

  function bind() {
    const btnStart = document.getElementById('btn-sw-start');
    const btnLap = document.getElementById('btn-sw-lap');
    const btnReset = document.getElementById('btn-sw-reset');

    btnStart?.addEventListener('click', () => {
      if (!running) {
        running = true;
        startPerf = performance.now();
        btnStart.textContent = 'Pause';
        btnLap.disabled = false;
      } else {
        elapsedBefore += performance.now() - startPerf;
        running = false;
        btnStart.textContent = 'Resume';
        btnLap.disabled = true;
      }
      renderDisplay();
    });

    btnLap?.addEventListener('click', () => {
      if (!running) return;
      const total = currentElapsed();
      const split = total - lastLapTotal;
      lastLapTotal = total;
      laps.unshift({ total, split });
      renderLaps();
    });

    btnReset?.addEventListener('click', () => {
      running = false;
      elapsedBefore = 0;
      startPerf = 0;
      lastLapTotal = 0;
      laps = [];
      btnStart.textContent = 'Start';
      btnLap.disabled = true;
      renderDisplay();
      renderLaps();
    });
  }

  return {
    bind,
    tick: renderDisplay,
    isRunning: () => running,
  };
}
