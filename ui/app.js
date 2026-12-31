import {
  ALARM_TAGS,
  ALARM_TEMPLATES,
  computeNextOccurrence,
  createDefaultAlarm,
  createId,
  describeAlarm,
  formatRelativeCountdown,
  formatTime12Or24,
  normalizeTimes,
  toLocalDateKey,
} from '../shared/schedule-engine.js';
import {
  STORAGE_KEYS,
  clearHistory,
  getActiveRing,
  getAlarms,
  getHistory,
  getSettings,
  getTimers,
  getWorldClocks,
  saveAlarms,
  saveSettings,
  saveTimers,
  saveWorldClocks,
} from '../shared/storage.js';
import {
  createStopwatchController,
  initAnalogTicks,
  populateClockTimezoneSelects,
  populateTimezoneSelect,
  renderMainClock,
  renderTimers,
  renderWorldClocks,
  triggerLocalTimerChimeIfNeeded,
} from './clock.js';
import { BUILTIN_SOUNDS, getSoundMeta, playAlarmSound, stopAlarmSound } from '../shared/sounds.js';
import { createAlarmModal } from './alarm-modal.js';

// Detect popup vs full-tab mode
const isFullMode = window.location.hash === '#full' || window.innerWidth > 540;
document.body.classList.toggle('popup-mode', !isFullMode);
document.body.classList.toggle('full-mode', isFullMode);

let alarms = [];
let settings = {};
let worldClocks = [];
let timers = [];
let history = [];
let activeRing = null;

let activeView = 'clock';
let filterTag = 'all';
let searchQuery = '';

const stopwatch = createStopwatchController();

// ── Toast ───────────────────────────────────────────────────────────────────
let toastTimer = null;
function showToast(msg) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
}

function sendBgMessage(msg) {
  if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
    chrome.runtime.sendMessage(msg).catch(() => {});
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ── Theme & Settings Application ────────────────────────────────────────────
function applyTheme() {
  document.documentElement.dataset.theme = settings.theme || 'dark';
  document.documentElement.dataset.accent = settings.accent || 'indigo';

  const muteBtn = document.getElementById('btn-mute-toggle');
  if (muteBtn) {
    muteBtn.classList.toggle('active', Boolean(settings.muteAll));
    muteBtn.title = settings.muteAll ? 'Alarms are MUTED — click to unmute' : 'Mute all alarms';
  }

  // Sync settings controls
  const selTheme = document.getElementById('set-theme');
  if (selTheme) selTheme.value = settings.theme || 'dark';
  document.querySelectorAll('#accent-swatches .swatch').forEach((sw) => {
    sw.classList.toggle('active', sw.dataset.accent === (settings.accent || 'indigo'));
  });
  const chk12 = document.getElementById('set-hour12');
  if (chk12) chk12.checked = Boolean(settings.hour12);
  const chkSec = document.getElementById('set-seconds');
  if (chkSec) chkSec.checked = Boolean(settings.showSeconds);
  const chkBadge = document.getElementById('set-badge');
  if (chkBadge) chkBadge.checked = settings.showBadgeCount !== false;

  const tzVal = settings.clockTimezone || 'local';
  const isCustomTz = tzVal !== 'local';
  const inlineTz = document.getElementById('clock-tz-inline');
  if (inlineTz) inlineTz.value = tzVal;
  const setTz = document.getElementById('set-clock-tz');
  if (setTz) setTz.value = tzVal;
  const setSnd = document.getElementById('set-default-sound');
  if (setSnd) setSnd.value = settings.defaultSound || 'sunrise';
  document.getElementById('btn-clock-tz-reset')?.classList.toggle('hidden', !isCustomTz);
  document.getElementById('btn-set-tz-reset')?.classList.toggle('hidden', !isCustomTz);
}

function populateSoundSelects() {
  const optionsHtml = BUILTIN_SOUNDS
    .map((snd) => `<option value="${snd.id}">${snd.icon} ${snd.name} — ${snd.desc}</option>`)
    .join('');
  const defSel = document.getElementById('set-default-sound');
  if (defSel && defSel.options.length === 0) {
    defSel.innerHTML = optionsHtml;
  }
  const tmrSel = document.getElementById('timer-sound-select');
  if (tmrSel && tmrSel.options.length === 0) {
    tmrSel.innerHTML = optionsHtml;
    tmrSel.value = 'chime';
  }
}

// ── View Switching ──────────────────────────────────────────────────────────
function switchView(view) {
  activeView = view;
  document.querySelectorAll('.nav-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === view);
  });
  document.querySelectorAll('.view-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `view-${view}`);
  });
  if (view === 'alarms') renderAlarms();
  if (view === 'world') renderWorldClocks(worldClocks, settings, removeWorldClock);
  if (view === 'timer') renderTimersList();
  if (view === 'settings') renderHistory();
}

// ── Ring Banner ─────────────────────────────────────────────────────────────
function renderRingBanner() {
  const banner = document.getElementById('ring-banner');
  if (!banner) return;
  if (!activeRing) {
    banner.classList.add('hidden');
    return;
  }
  banner.classList.remove('hidden');
  document.getElementById('ring-banner-title').textContent = `Ringing: ${activeRing.label || 'Alarm'}`;
}

// ── Next Alarm Pill on Clock View ───────────────────────────────────────────
function renderNextAlarmPill() {
  const pill = document.getElementById('next-alarm-pill');
  const txt = document.getElementById('next-alarm-pill-text');
  if (!pill || !txt) return;
  const now = Date.now();
  let soonest = null;
  let soonestAlarm = null;
  for (const a of alarms) {
    if (!a.enabled) continue;
    const ms = computeNextOccurrence(a, now, { includeSnooze: true });
    if (ms && (!soonest || ms < soonest)) {
      soonest = ms;
      soonestAlarm = a;
    }
  }
  if (!soonest) {
    pill.classList.add('hidden');
    return;
  }
  pill.classList.remove('hidden');
  txt.textContent = `${soonestAlarm.label} · ${formatRelativeCountdown(soonest, now)}`;
}

// ── Templates Rendering ─────────────────────────────────────────────────────
function renderTemplates(containerId, items) {
  const el = document.getElementById(containerId);
  if (!el) return;
  el.innerHTML = '';
  for (const tpl of items) {
    const btn = document.createElement('button');
    btn.className = 'template-card';
    btn.innerHTML = `
      <div class="tpl-head"><span>${tpl.icon}</span><span>${escapeHtml(tpl.title)}</span></div>
      <div class="tpl-sub">${escapeHtml(tpl.subtitle)}</div>
    `;
    btn.addEventListener('click', () => {
      modal.open(tpl.build(), { edit: false });
    });
    el.appendChild(btn);
  }
}

// ── Filter Chips & Alarm Cards ──────────────────────────────────────────────
function renderFilterStrip() {
  const strip = document.getElementById('alarm-filter-strip');
  if (!strip) return;
  const filters = [
    { id: 'all', label: `All (${alarms.length})` },
    { id: 'active', label: `Active (${alarms.filter((a) => a.enabled).length})` },
    ...ALARM_TAGS.map((t) => ({ id: `tag:${t.id}`, label: t.label })),
  ];
  strip.innerHTML = filters
    .map((f) => `<button class="chip-filter ${filterTag === f.id ? 'active' : ''}" data-filter="${f.id}">${f.label}</button>`)
    .join('');
  strip.querySelectorAll('[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      filterTag = btn.dataset.filter;
      renderFilterStrip();
      renderAlarms();
    });
  });
}

function getTagMeta(tagId) {
  return ALARM_TAGS.find((t) => t.id === tagId) || ALARM_TAGS[0];
}

function renderAlarms() {
  renderFilterStrip();
  const listEl = document.getElementById('alarms-list');
  if (!listEl) return;

  const q = searchQuery.trim().toLowerCase();
  const now = Date.now();

  const filtered = alarms.filter((a) => {
    if (filterTag === 'active' && !a.enabled) return false;
    if (filterTag.startsWith('tag:') && a.tag !== filterTag.slice(4)) return false;
    if (q) {
      const hay = `${a.label} ${a.note || ''} ${describeAlarm(a, settings.hour12)} ${a.schedule.type}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <div class="empty-emoji">⏰</div>
        <h3>${alarms.length === 0 ? 'No alarms yet' : 'No matching alarms'}</h3>
        <p>${alarms.length === 0 ? 'Build any combination — daily, weekly, monthly ordinal, yearly, or custom intervals.' : 'Try adjusting your search or filter.'}</p>
        <button id="empty-create-btn" class="btn btn-primary btn-sm">+ Create Alarm</button>
      </div>
    `;
    document.getElementById('empty-create-btn')?.addEventListener('click', () => modal.open());
    return;
  }

  // Sort: enabled first, then soonest next fire
  const enriched = filtered.map((a) => ({
    alarm: a,
    nextMs: a.enabled ? computeNextOccurrence(a, now, { includeSnooze: true }) : null,
  }));
  enriched.sort((x, y) => {
    if (x.alarm.enabled !== y.alarm.enabled) return x.alarm.enabled ? -1 : 1;
    if (x.nextMs && y.nextMs) return x.nextMs - y.nextMs;
    return x.nextMs ? -1 : 1;
  });

  listEl.innerHTML = '';
  for (const { alarm, nextMs } of enriched) {
    const tag = getTagMeta(alarm.tag);
    const s = alarm.schedule;
    const isSnoozed = Boolean(alarm.snoozedUntil && alarm.snoozedUntil > now);
    const times = normalizeTimes(s.times);

    const primaryHeadline = s.type === 'interval'
      ? `Every ${s.intervalValue}${s.intervalUnit[0]}`
      : formatTime12Or24(times[0], settings.hour12);

    const extraTimes = s.type !== 'interval' && times.length > 1 ? `+${times.length - 1} more` : '';

    const badges = [];
    badges.push(`<span class="badge badge-accent">${s.type.toUpperCase()}</span>`);
    if (isSnoozed) badges.push(`<span class="badge badge-warn">Snoozed</span>`);
    if (alarm.challenge?.type && alarm.challenge.type !== 'none') {
      badges.push(`<span class="badge">${alarm.challenge.type}</span>`);
    }
    if (alarm.sound?.silent) {
      badges.push(`<span class="badge">Silent</span>`);
    } else if (alarm.sound?.id === 'custom') {
      badges.push(`<span class="badge">🎧 Custom</span>`);
    } else {
      const sndMeta = getSoundMeta(alarm.sound?.id || 'sunrise');
      badges.push(`<span class="badge">${sndMeta.icon} ${sndMeta.name}</span>`);
    }
    if (s.skipDates?.length > 0) badges.push(`<span class="badge">${s.skipDates.length} skip</span>`);
    if (s.endMode === 'count') badges.push(`<span class="badge">${alarm.firedCount || 0}/${s.maxOccurrences}</span>`);

    const card = document.createElement('article');
    card.className = `alarm-card${alarm.enabled ? '' : ' disabled'}`;
    card.style.setProperty('--tag-color', tag.color);
    card.innerHTML = `
      <div class="alarm-top">
        <div class="alarm-time-block">
          <div class="alarm-main-time">
            <span>${escapeHtml(primaryHeadline)}</span>
            ${extraTimes ? `<small>${extraTimes}</small>` : ''}
          </div>
          <div class="alarm-label">${escapeHtml(alarm.label || 'Alarm')}</div>
        </div>
        <label class="switch" title="${alarm.enabled ? 'Disable alarm' : 'Enable alarm'}">
          <input type="checkbox" ${alarm.enabled ? 'checked' : ''} data-toggle-id="${alarm.id}">
          <span class="switch-track"></span>
        </label>
      </div>
      <div class="alarm-summary">${escapeHtml(describeAlarm(alarm, settings.hour12))}</div>
      <div class="alarm-badges">${badges.join('')}</div>
      <div class="alarm-footer">
        <span class="alarm-next">${alarm.enabled ? (nextMs ? formatRelativeCountdown(nextMs, now) : 'Completed') : 'Paused'}</span>
        <div class="alarm-actions">
          <button class="btn btn-ghost btn-xs" data-act="test" title="Test ringing">Test</button>
          <button class="btn btn-ghost btn-xs" data-act="dup" title="Duplicate">Copy</button>
          <button class="btn btn-ghost btn-xs" data-act="edit" title="Edit">Edit</button>
          <button class="btn btn-ghost btn-xs" data-act="del" title="Delete" style="color:var(--danger);">Del</button>
        </div>
      </div>
    `;

    card.querySelector('[data-toggle-id]').addEventListener('change', async (e) => {
      alarm.enabled = e.target.checked;
      if (!alarm.enabled) alarm.snoozedUntil = null;
      await persistAlarms();
      renderAlarms();
      renderNextAlarmPill();
      showToast(alarm.enabled ? 'Alarm enabled' : 'Alarm paused');
    });
    card.querySelector('[data-act="test"]').addEventListener('click', () => triggerTestAlarm(alarm));
    card.querySelector('[data-act="dup"]').addEventListener('click', async () => {
      const copy = JSON.parse(JSON.stringify(alarm));
      copy.id = createId('alm');
      copy.label = `${alarm.label} (Copy)`;
      copy.firedCount = 0;
      copy.snoozedUntil = null;
      copy.snoozeCount = 0;
      copy.createdAt = Date.now();
      alarms.push(copy);
      await persistAlarms();
      renderAlarms();
      showToast('Alarm duplicated');
    });
    card.querySelector('[data-act="edit"]').addEventListener('click', () => modal.open(alarm, { edit: true }));
    card.querySelector('[data-act="del"]').addEventListener('click', async () => {
      alarms = alarms.filter((a) => a.id !== alarm.id);
      await persistAlarms();
      renderAlarms();
      renderNextAlarmPill();
      showToast('Alarm deleted');
    });

    listEl.appendChild(card);
  }
}

async function persistAlarms() {
  await saveAlarms(alarms);
  sendBgMessage({ type: 'SYNC_ALARMS' });
}

function triggerTestAlarm(alarm) {
  sendBgMessage({ type: 'TEST_ALARM', alarm });
  showToast('Launching test alarm...');
}

// ── World Clocks ────────────────────────────────────────────────────────────
async function removeWorldClock(tz) {
  worldClocks = worldClocks.filter((x) => x !== tz);
  await saveWorldClocks(worldClocks);
  renderWorldClocks(worldClocks, settings, removeWorldClock);
}

// ── Timers ──────────────────────────────────────────────────────────────────
async function persistTimers() {
  await saveTimers(timers);
  sendBgMessage({ type: 'SYNC_TIMERS' });
}

function renderTimersList() {
  renderTimers(timers, {
    async onToggle(id) {
      const t = timers.find((x) => x.id === id);
      if (!t) return;
      if (t.status === 'running') {
        t.remainingMs = Math.max(0, t.endMs - Date.now());
        t.status = 'paused';
      } else {
        t.status = 'running';
        t.endMs = Date.now() + t.remainingMs;
      }
      await persistTimers();
      renderTimersList();
    },
    async onStopDone(id) {
      sendBgMessage({ type: 'STOP_SOUND' });
      const t = timers.find((x) => x.id === id);
      if (t) {
        t.status = 'paused';
        t.remainingMs = t.durationMs;
      }
      await persistTimers();
      renderTimersList();
    },
    async onReset(id) {
      const t = timers.find((x) => x.id === id);
      if (!t) return;
      t.status = 'paused';
      t.remainingMs = t.durationMs;
      await persistTimers();
      renderTimersList();
    },
    async onDelete(id) {
      timers = timers.filter((x) => x.id !== id);
      await persistTimers();
      renderTimersList();
    },
  });
}

async function createTimer(totalSeconds, label = '') {
  const durationMs = Math.max(1000, totalSeconds * 1000);
  const soundId = document.getElementById('timer-sound-select')?.value || 'chime';
  const t = {
    id: createId('tmr'),
    label: label.trim() || 'Timer',
    durationMs,
    remainingMs: durationMs,
    endMs: Date.now() + durationMs,
    status: 'running',
    soundId,
  };
  timers.unshift(t);
  await persistTimers();
  renderTimersList();
  showToast(`Timer started (${label.trim() || `${Math.round(totalSeconds / 60)}m`})`);
}

// ── History ─────────────────────────────────────────────────────────────────
function renderHistory() {
  const el = document.getElementById('history-list');
  if (!el) return;
  if (!history || history.length === 0) {
    el.innerHTML = '<div class="muted text-xs">No events recorded yet.</div>';
    return;
  }
  const eventLabels = {
    fired: ['Fired', 'badge-accent'],
    snoozed: ['Snoozed', 'badge-warn'],
    dismissed: ['Dismissed', 'badge-success'],
    muted: ['Muted', 'badge'],
    timer_done: ['Timer Done', 'badge-success'],
  };
  el.innerHTML = history.slice(0, 25).map((h) => {
    const [lbl, cls] = eventLabels[h.event] || [h.event, 'badge'];
    const ts = new Date(h.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    return `
      <div class="history-item">
        <div style="min-width:0;">
          <div style="font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(h.label)}</div>
          <div class="dim text-xs">${ts}</div>
        </div>
        <span class="badge ${cls}">${lbl}</span>
      </div>
    `;
  }).join('');
}

// ── Alarm Modal Instance ────────────────────────────────────────────────────
const modal = createAlarmModal({
  getSettings: () => settings,
  showToast,
  async onSave(alarm, isEdit) {
    if (isEdit) {
      const idx = alarms.findIndex((a) => a.id === alarm.id);
      if (idx !== -1) alarms[idx] = alarm;
    } else {
      alarms.push(alarm);
    }
    await persistAlarms();
    renderAlarms();
    renderNextAlarmPill();
    showToast(isEdit ? 'Alarm updated' : 'Alarm created');
    switchView('alarms');
  },
  async onDelete(id) {
    alarms = alarms.filter((a) => a.id !== id);
    await persistAlarms();
    renderAlarms();
    renderNextAlarmPill();
    showToast('Alarm deleted');
  },
  onTest(alarm) {
    triggerTestAlarm(alarm);
  },
});

// ── Wire UI Events ──────────────────────────────────────────────────────────
function bindEvents() {
  document.querySelectorAll('.nav-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  document.getElementById('btn-new-alarm-top')?.addEventListener('click', () => modal.open());
  document.getElementById('btn-see-templates')?.addEventListener('click', () => switchView('alarms'));
  document.getElementById('next-alarm-pill')?.addEventListener('click', () => switchView('alarms'));

  document.getElementById('btn-expand-tab')?.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.tabs?.create) {
      chrome.tabs.create({ url: chrome.runtime.getURL('ui/app.html#full') });
    } else {
      window.open('app.html#full', '_blank');
    }
  });

  document.getElementById('btn-theme-quick')?.addEventListener('click', async () => {
    const order = ['dark', 'oled', 'light'];
    const next = order[(order.indexOf(settings.theme) + 1) % order.length];
    settings.theme = next;
    await saveSettings(settings);
    applyTheme();
    showToast(`Theme: ${next.toUpperCase()}`);
  });

  document.getElementById('btn-mute-toggle')?.addEventListener('click', async () => {
    settings.muteAll = !settings.muteAll;
    await saveSettings(settings);
    applyTheme();
    sendBgMessage({ type: 'SYNC_ALARMS' });
    showToast(settings.muteAll ? 'All alarms muted' : 'Alarms unmuted');
  });

  document.querySelectorAll('[data-clock-style]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      settings.clockStyle = btn.dataset.clockStyle;
      await saveSettings(settings);
      renderMainClock(settings);
    });
  });

  // Clock Timezone Picker (inline on Clock view + Settings)
  async function updateClockTimezone(newTz) {
    settings.clockTimezone = newTz || 'local';
    await saveSettings(settings);
    applyTheme();
    renderMainClock(settings);
    renderWorldClocks(worldClocks, settings, removeWorldClock);
    showToast(settings.clockTimezone === 'local' ? 'Using browser timezone' : `Clock set to ${settings.clockTimezone}`);
  }

  document.getElementById('clock-tz-btn')?.addEventListener('click', () => {
    document.getElementById('clock-tz-picker')?.classList.toggle('hidden');
  });
  document.getElementById('clock-tz-inline')?.addEventListener('change', (e) => {
    updateClockTimezone(e.target.value);
    document.getElementById('clock-tz-picker')?.classList.add('hidden');
  });
  document.getElementById('btn-clock-tz-reset')?.addEventListener('click', () => {
    updateClockTimezone('local');
    document.getElementById('clock-tz-picker')?.classList.add('hidden');
  });
  document.getElementById('set-clock-tz')?.addEventListener('change', (e) => {
    updateClockTimezone(e.target.value);
  });
  document.getElementById('btn-set-tz-reset')?.addEventListener('click', () => {
    updateClockTimezone('local');
  });

  // Quick relative alarm buttons
  document.querySelectorAll('[data-quick-min]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mins = Number(btn.dataset.quickMin);
      const target = new Date(Date.now() + mins * 60000);
      const hh = String(target.getHours()).padStart(2, '0');
      const mm = String(target.getMinutes()).padStart(2, '0');
      const ss = String(target.getSeconds()).padStart(2, '0');
      const alm = createDefaultAlarm({
        label: mins >= 60 ? `In ${mins / 60} hour` : `In ${mins} min`,
        tag: 'habit',
        schedule: {
          type: 'once',
          date: toLocalDateKey(target),
          times: [`${hh}:${mm}:${ss}`],
        },
        sound: { id: settings.defaultSound || 'sunrise' },
        options: { autoDeleteAfterFire: true },
      });
      alarms.push(alm);
      await persistAlarms();
      renderNextAlarmPill();
      showToast(`Alarm set for +${mins >= 60 ? '1h' : `${mins}m`}`);
    });
  });

  // Ring Banner
  document.getElementById('btn-banner-open')?.addEventListener('click', () => {
    if (typeof chrome !== 'undefined' && chrome.windows?.create) {
      chrome.windows.create({ url: chrome.runtime.getURL('ui/ring.html'), type: 'popup', width: 460, height: 600, focused: true });
    } else {
      window.open('ring.html', '_blank');
    }
  });
  document.getElementById('btn-banner-dismiss')?.addEventListener('click', () => {
    sendBgMessage({ type: 'DISMISS_RING', alarmId: activeRing?.alarmId });
    activeRing = null;
    renderRingBanner();
  });

  // Alarms toolbar
  document.getElementById('alarm-search')?.addEventListener('input', (e) => {
    searchQuery = e.target.value;
    renderAlarms();
  });
  document.getElementById('btn-toggle-templates')?.addEventListener('click', () => {
    document.getElementById('templates-drawer')?.classList.toggle('hidden');
  });
  document.getElementById('btn-close-templates')?.addEventListener('click', () => {
    document.getElementById('templates-drawer')?.classList.add('hidden');
  });

  // World clocks
  document.getElementById('btn-add-world')?.addEventListener('click', async () => {
    const sel = document.getElementById('world-tz-select');
    const tz = sel?.value;
    if (!tz) return;
    if (worldClocks.includes(tz)) {
      showToast('City already added');
      return;
    }
    worldClocks.push(tz);
    await saveWorldClocks(worldClocks);
    renderWorldClocks(worldClocks, settings, removeWorldClock);
    showToast('World clock added');
  });

  // Timer / Stopwatch subtabs
  document.querySelectorAll('[data-timer-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.timerSubtab;
      document.querySelectorAll('[data-timer-subtab]').forEach((b) => b.classList.toggle('active', b === btn));
      document.getElementById('subtab-countdown')?.classList.toggle('hidden', target !== 'countdown');
      document.getElementById('subtab-stopwatch')?.classList.toggle('hidden', target !== 'stopwatch');
    });
  });

  document.getElementById('btn-start-timer')?.addEventListener('click', () => {
    const h = Math.max(0, Number(document.getElementById('timer-h')?.value) || 0);
    const m = Math.max(0, Number(document.getElementById('timer-m')?.value) || 0);
    const s = Math.max(0, Number(document.getElementById('timer-s')?.value) || 0);
    const total = h * 3600 + m * 60 + s;
    if (total <= 0) {
      showToast('Enter a duration > 0s');
      return;
    }
    const labelEl = document.getElementById('timer-label-input');
    createTimer(total, labelEl?.value || '');
    if (labelEl) labelEl.value = '';
  });

  document.querySelectorAll('[data-timer-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sec = Number(btn.dataset.timerPreset);
      createTimer(sec, btn.textContent.trim());
    });
  });

  stopwatch.bind();

  // Settings
  document.getElementById('set-theme')?.addEventListener('change', async (e) => {
    settings.theme = e.target.value;
    await saveSettings(settings);
    applyTheme();
  });
  document.querySelectorAll('#accent-swatches .swatch').forEach((sw) => {
    sw.addEventListener('click', async () => {
      settings.accent = sw.dataset.accent;
      await saveSettings(settings);
      applyTheme();
    });
  });
  document.getElementById('set-hour12')?.addEventListener('change', async (e) => {
    settings.hour12 = e.target.checked;
    await saveSettings(settings);
    renderMainClock(settings);
    renderAlarms();
  });
  document.getElementById('set-seconds')?.addEventListener('change', async (e) => {
    settings.showSeconds = e.target.checked;
    await saveSettings(settings);
    renderMainClock(settings);
  });
  document.getElementById('set-badge')?.addEventListener('change', async (e) => {
    settings.showBadgeCount = e.target.checked;
    await saveSettings(settings);
    sendBgMessage({ type: 'SYNC_ALARMS' });
  });

  // Sound preview helpers for Timer & Settings
  let uiPreviewPlaying = null;
  async function toggleUiSoundPreview(soundId, btnEl) {
    if (uiPreviewPlaying === btnEl) {
      stopAlarmSound();
      btnEl.textContent = 'Preview';
      uiPreviewPlaying = null;
      return;
    }
    if (uiPreviewPlaying) {
      uiPreviewPlaying.textContent = 'Preview';
    }
    uiPreviewPlaying = btnEl;
    btnEl.textContent = 'Stop';
    await playAlarmSound({ soundId, volume: 0.8, fadeInSeconds: 0, loop: false });
    setTimeout(() => {
      if (uiPreviewPlaying === btnEl) {
        stopAlarmSound();
        btnEl.textContent = 'Preview';
        uiPreviewPlaying = null;
      }
    }, 3400);
  }

  document.getElementById('set-default-sound')?.addEventListener('change', async (e) => {
    settings.defaultSound = e.target.value;
    await saveSettings(settings);
    const meta = getSoundMeta(settings.defaultSound);
    showToast(`Default tone: ${meta.name}`);
  });
  document.getElementById('btn-preview-default-sound')?.addEventListener('click', (e) => {
    const id = document.getElementById('set-default-sound')?.value || 'sunrise';
    toggleUiSoundPreview(id, e.currentTarget);
  });
  document.getElementById('btn-preview-timer-sound')?.addEventListener('click', (e) => {
    const id = document.getElementById('timer-sound-select')?.value || 'chime';
    toggleUiSoundPreview(id, e.currentTarget);
  });

  // Bulk actions & Backup
  document.getElementById('btn-disable-all')?.addEventListener('click', async () => {
    alarms.forEach((a) => { a.enabled = false; a.snoozedUntil = null; });
    await persistAlarms();
    renderAlarms();
    renderNextAlarmPill();
    showToast('All alarms paused');
  });
  document.getElementById('btn-enable-all')?.addEventListener('click', async () => {
    alarms.forEach((a) => { a.enabled = true; });
    await persistAlarms();
    renderAlarms();
    renderNextAlarmPill();
    showToast('All alarms resumed');
  });
  document.getElementById('btn-export-json')?.addEventListener('click', () => {
    const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), alarms, settings, worldClocks }, null, 2);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `chronoflow-backup-${toLocalDateKey(new Date())}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('Backup exported');
  });
  document.getElementById('btn-import-json')?.addEventListener('click', () => {
    document.getElementById('import-file-input')?.click();
  });
  document.getElementById('import-file-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const data = JSON.parse(await file.text());
      if (Array.isArray(data.alarms)) {
        alarms = data.alarms.map((a) => createDefaultAlarm(a));
        await persistAlarms();
      }
      if (data.settings) {
        settings = { ...settings, ...data.settings };
        await saveSettings(settings);
      }
      if (Array.isArray(data.worldClocks)) {
        worldClocks = data.worldClocks;
        await saveWorldClocks(worldClocks);
      }
      applyTheme();
      renderAlarms();
      renderNextAlarmPill();
      showToast(`Imported ${alarms.length} alarm(s)`);
    } catch {
      showToast('Invalid backup JSON file');
    }
    e.target.value = '';
  });
  document.getElementById('btn-clear-history')?.addEventListener('click', async () => {
    await clearHistory();
    history = [];
    renderHistory();
    showToast('History cleared');
  });

  // Live storage sync across popup/tabs/service-worker
  if (typeof chrome !== 'undefined' && chrome.storage?.onChanged) {
    chrome.storage.onChanged.addListener(async (changes, area) => {
      if (area !== 'local') return;
      if (changes[STORAGE_KEYS.alarms]) {
        alarms = await getAlarms();
        renderAlarms();
        renderNextAlarmPill();
      }
      if (changes[STORAGE_KEYS.activeRing]) {
        activeRing = await getActiveRing();
        renderRingBanner();
      }
      if (changes[STORAGE_KEYS.history]) {
        history = await getHistory();
        if (activeView === 'settings') renderHistory();
      }
      if (changes[STORAGE_KEYS.timers]) {
        timers = await getTimers();
        if (activeView === 'timer') renderTimersList();
      }
    });
  }
}

// ── Boot ────────────────────────────────────────────────────────────────────
async function init() {
  initAnalogTicks();
  populateTimezoneSelect();
  populateClockTimezoneSelects();
  populateSoundSelects();

  [alarms, settings, worldClocks, timers, history, activeRing] = await Promise.all([
    getAlarms(),
    getSettings(),
    getWorldClocks(),
    getTimers(),
    getHistory(),
    getActiveRing(),
  ]);

  applyTheme();
  renderTemplates('clock-templates-grid', ALARM_TEMPLATES.slice(0, 4));
  renderTemplates('alarms-templates-grid', ALARM_TEMPLATES);
  renderMainClock(settings);
  renderNextAlarmPill();
  renderRingBanner();
  renderAlarms();
  renderWorldClocks(worldClocks, settings, removeWorldClock);
  renderTimersList();
  renderHistory();
  bindEvents();

  // Smooth animation loop
  let lastSecond = -1;
  function loop() {
    const now = new Date();
    renderMainClock(settings);
    if (stopwatch.isRunning()) stopwatch.tick();
    const sec = now.getSeconds();
    if (sec !== lastSecond) {
      lastSecond = sec;
      renderNextAlarmPill();
      if (activeView === 'world') renderWorldClocks(worldClocks, settings, removeWorldClock);
      if (activeView === 'timer') {
        triggerLocalTimerChimeIfNeeded(timers, async () => {
          await persistTimers();
          renderTimersList();
        });
        renderTimersList();
      }
    }
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
}

init();
