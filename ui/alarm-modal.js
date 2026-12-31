import {
  ALARM_TAGS,
  DAY_NAMES_FULL,
  DAY_NAMES_SHORT,
  MONTH_NAMES_SHORT,
  ORDINAL_LABELS,
  computeNextOccurrences,
  createDefaultAlarm,
  describeAlarm,
  formatTime12Or24,
  normalizeTimes,
  toLocalDateKey,
} from '../shared/schedule-engine.js';
import { BUILTIN_SOUNDS, playAlarmSound, stopAlarmSound } from '../shared/sounds.js';
import { getCustomAudio, listCustomAudios, saveCustomAudio } from '../shared/storage.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatPreviewTs(ms, hour12) {
  const d = new Date(ms);
  const dateStr = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const timeStr = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit', hour12 });
  return `${dateStr}, ${timeStr}`;
}

export function createAlarmModal({ getSettings, onSave, onDelete, onTest, showToast }) {
  const backdrop = document.getElementById('alarm-modal');
  const titleEl = document.getElementById('modal-title');
  const bodyEl = document.getElementById('modal-body');
  const summaryEl = document.getElementById('modal-live-summary');
  const nextEl = document.getElementById('modal-live-next');
  const deleteBtn = document.getElementById('modal-delete-btn');

  let draft = null;
  let isEditing = false;
  let customAudios = [];
  let previewPlaying = false;

  async function refreshCustomAudios() {
    customAudios = await listCustomAudios();
  }

  function updateLivePreview() {
    if (!draft) return;
    const hour12 = getSettings().hour12;
    summaryEl.textContent = describeAlarm(draft, hour12);
    const nexts = computeNextOccurrences(draft, 3, Date.now());
    if (nexts.length === 0) {
      nextEl.innerHTML = `<span class="next-chip" style="color:var(--danger);">No upcoming occurrences — adjust schedule</span>`;
    } else {
      nextEl.innerHTML = nexts
        .map((ms, i) => `<span class="next-chip">${i === 0 ? 'Next: ' : ''}${formatPreviewTs(ms, hour12)}</span>`)
        .join('');
    }
  }

  function stopPreview() {
    if (previewPlaying) {
      stopAlarmSound();
      previewPlaying = false;
      const btn = bodyEl.querySelector('#m-preview-sound');
      if (btn) btn.textContent = 'Preview';
    }
  }

  function renderScheduleSection() {
    const s = draft.schedule;
    const hour12 = getSettings().hour12;

    const timesEditorHtml = s.type === 'interval' ? '' : `
      <div class="field">
        <div class="field-label">
          <span>Alarm Time(s) — add multiple times to split a day</span>
        </div>
        <div class="times-chips" id="m-times-chips">
          ${normalizeTimes(s.times).map((t) => `
            <span class="time-chip">
              ${formatTime12Or24(t, hour12)}
              ${s.times.length > 1 ? `<button type="button" data-rm-time="${t}" title="Remove">×</button>` : ''}
            </span>
          `).join('')}
        </div>
        <div class="inline-row">
          <input id="m-time-input" class="input" type="time" step="1" value="${escapeHtml(s.times[0] || '07:00')}">
          <button id="m-add-time" type="button" class="btn btn-sm">+ Add Time</button>
        </div>
      </div>
    `;

    let specificHtml = '';

    if (s.type === 'once') {
      specificHtml = `
        <div class="field">
          <label class="field-label" for="m-once-date">Specific Date (leave blank for next occurrence)</label>
          <div class="inline-row">
            <input id="m-once-date" class="input" type="date" value="${escapeHtml(s.date || '')}">
            <button id="m-clear-once-date" type="button" class="btn btn-sm btn-ghost">Next</button>
          </div>
        </div>
      `;
    } else if (s.type === 'daily') {
      specificHtml = `
        <div class="field">
          <label class="field-label">Repeat Interval</label>
          <div class="inline-row">
            <span class="muted text-xs">Every</span>
            <input id="m-daily-interval" class="input" type="number" min="1" max="365" value="${s.interval || 1}" style="width:76px;text-align:center;">
            <span class="muted text-xs">day(s)</span>
          </div>
        </div>
      `;
    } else if (s.type === 'weekly') {
      specificHtml = `
        <div class="field">
          <div class="field-label">
            <span>Days of Week</span>
            <span style="display:flex;gap:4px;">
              <button type="button" class="btn btn-ghost btn-xs" data-wd-preset="weekdays">Weekdays</button>
              <button type="button" class="btn btn-ghost btn-xs" data-wd-preset="weekends">Weekends</button>
              <button type="button" class="btn btn-ghost btn-xs" data-wd-preset="all">All</button>
            </span>
          </div>
          <div class="weekday-grid">
            ${DAY_NAMES_SHORT.map((d, idx) => `
              <button type="button" class="wd-btn ${s.daysOfWeek.includes(idx) ? 'active' : ''}" data-wd="${idx}">${d.slice(0, 2)}</button>
            `).join('')}
          </div>
        </div>
        <div class="field">
          <div class="inline-row">
            <span class="muted text-xs">Repeat every</span>
            <input id="m-weekly-interval" class="input" type="number" min="1" max="52" value="${s.interval || 1}" style="width:72px;text-align:center;">
            <span class="muted text-xs">week(s)</span>
          </div>
        </div>
      `;
    } else if (s.type === 'monthly') {
      specificHtml = `
        <div class="row-2" style="align-items:center;">
          <div class="inline-row">
            <span class="muted text-xs">Every</span>
            <input id="m-monthly-interval" class="input" type="number" min="1" max="24" value="${s.interval || 1}" style="width:68px;text-align:center;">
            <span class="muted text-xs">month(s)</span>
          </div>
          <div class="clock-style-toggle" style="margin:0;justify-self:end;">
            <button type="button" class="seg-btn ${s.monthlyMode === 'days' ? 'active' : ''}" data-mm="days">By Day</button>
            <button type="button" class="seg-btn ${s.monthlyMode === 'ordinal' ? 'active' : ''}" data-mm="ordinal">Weekday</button>
          </div>
        </div>
        ${s.monthlyMode === 'days' ? `
          <div class="field">
            <label class="field-label">Select Day(s) of Month</label>
            <div class="dom-grid">
              ${Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `
                <button type="button" class="dom-btn ${s.daysOfMonth.includes(d) ? 'active' : ''}" data-dom="${d}">${d}</button>
              `).join('')}
            </div>
            <label class="check-row mt-1"><input id="m-last-day" type="checkbox" ${s.includeLastDay ? 'checked' : ''}> Also fire on last day of month</label>
            <label class="check-row"><input id="m-clamp-day" type="checkbox" ${s.clampToLastDay !== false ? 'checked' : ''}> Shift 29–31 to last day in shorter months</label>
          </div>
        ` : `
          <div class="row-2">
            <div class="field">
              <label class="field-label">Which Week</label>
              <select id="m-ord-week" class="select">
                ${[1, 2, 3, 4, -1].map((w) => `<option value="${w}" ${Number(s.ordinalWeek) === w ? 'selected' : ''}>${ORDINAL_LABELS[w]}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label class="field-label">Weekday</label>
              <select id="m-ord-wd" class="select">
                ${DAY_NAMES_FULL.map((name, i) => `<option value="${i}" ${Number(s.ordinalWeekday) === i ? 'selected' : ''}>${name}</option>`).join('')}
              </select>
            </div>
          </div>
        `}
      `;
    } else if (s.type === 'yearly') {
      specificHtml = `
        <div class="row-2" style="align-items:center;">
          <div class="inline-row">
            <span class="muted text-xs">Every</span>
            <input id="m-yearly-interval" class="input" type="number" min="1" max="20" value="${s.interval || 1}" style="width:68px;text-align:center;">
            <span class="muted text-xs">year(s)</span>
          </div>
          <div class="clock-style-toggle" style="margin:0;justify-self:end;">
            <button type="button" class="seg-btn ${s.yearlyMode === 'date' ? 'active' : ''}" data-ym="date">By Date</button>
            <button type="button" class="seg-btn ${s.yearlyMode === 'ordinal' ? 'active' : ''}" data-ym="ordinal">Weekday</button>
          </div>
        </div>
        <div class="field">
          <label class="field-label">Month(s)</label>
          <div class="months-grid">
            ${MONTH_NAMES_SHORT.map((mName, i) => `
              <button type="button" class="dom-btn ${s.months.includes(i + 1) ? 'active' : ''}" data-month="${i + 1}">${mName}</button>
            `).join('')}
          </div>
        </div>
        ${s.yearlyMode === 'date' ? `
          <div class="field">
            <label class="field-label">Day(s) of Selected Month(s)</label>
            <div class="dom-grid">
              ${Array.from({ length: 31 }, (_, i) => i + 1).map((d) => `
                <button type="button" class="dom-btn ${s.daysOfMonth.includes(d) ? 'active' : ''}" data-dom="${d}">${d}</button>
              `).join('')}
            </div>
            <label class="check-row mt-1"><input id="m-last-day" type="checkbox" ${s.includeLastDay ? 'checked' : ''}> Last day of month</label>
          </div>
        ` : `
          <div class="row-2">
            <div class="field">
              <label class="field-label">Which Week</label>
              <select id="m-ord-week" class="select">
                ${[1, 2, 3, 4, -1].map((w) => `<option value="${w}" ${Number(s.ordinalWeek) === w ? 'selected' : ''}>${ORDINAL_LABELS[w]}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label class="field-label">Weekday</label>
              <select id="m-ord-wd" class="select">
                ${DAY_NAMES_FULL.map((name, i) => `<option value="${i}" ${Number(s.ordinalWeekday) === i ? 'selected' : ''}>${name}</option>`).join('')}
              </select>
            </div>
          </div>
        `}
      `;
    } else if (s.type === 'interval') {
      specificHtml = `
        <div class="field">
          <label class="field-label">Repeat Every</label>
          <div class="row-2">
            <input id="m-int-val" class="input" type="number" min="1" max="999" value="${s.intervalValue || 60}">
            <select id="m-int-unit" class="select">
              <option value="minutes" ${s.intervalUnit === 'minutes' ? 'selected' : ''}>Minutes</option>
              <option value="hours" ${s.intervalUnit === 'hours' ? 'selected' : ''}>Hours</option>
              <option value="days" ${s.intervalUnit === 'days' ? 'selected' : ''}>Days</option>
              <option value="weeks" ${s.intervalUnit === 'weeks' ? 'selected' : ''}>Weeks</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label class="check-row"><input id="m-win-enabled" type="checkbox" ${s.activeWindow?.enabled ? 'checked' : ''}> Only inside active time window (overnight supported)</label>
          ${s.activeWindow?.enabled ? `
            <div class="row-2 mt-1">
              <div class="field"><label class="field-label">From</label><input id="m-win-start" class="input" type="time" value="${escapeHtml(s.activeWindow.start || '09:00')}"></div>
              <div class="field"><label class="field-label">To</label><input id="m-win-end" class="input" type="time" value="${escapeHtml(s.activeWindow.end || '18:00')}"></div>
            </div>
          ` : ''}
        </div>
        <div class="field">
          <label class="check-row"><input id="m-filter-wd" type="checkbox" ${s.filterWeekdays ? 'checked' : ''}> Only on specific days of week</label>
          ${s.filterWeekdays ? `
            <div class="weekday-grid mt-1">
              ${DAY_NAMES_SHORT.map((d, idx) => `
                <button type="button" class="wd-btn ${s.daysOfWeek.includes(idx) ? 'active' : ''}" data-wd="${idx}">${d.slice(0, 2)}</button>
              `).join('')}
            </div>
          ` : ''}
        </div>
      `;
    }

    return timesEditorHtml + specificHtml;
  }

  function renderModal() {
    const d = draft;
    const s = d.schedule;
    const hasCustomAudio = customAudios.length > 0;

    bodyEl.innerHTML = `
      <!-- Label & Tag -->
      <div class="field">
        <label class="field-label" for="m-label">Label</label>
        <input id="m-label" class="input" placeholder="e.g. Morning Workout, Pay Rent, Drink Water" value="${escapeHtml(d.label)}">
      </div>

      <div class="field">
        <label class="field-label">Category</label>
        <div class="tag-picker">
          ${ALARM_TAGS.map((t) => `
            <button type="button" class="tag-btn ${d.tag === t.id ? 'active' : ''}" data-tag="${t.id}">
              <span class="dot" style="background:${t.color}"></span>${t.label}
            </button>
          `).join('')}
        </div>
      </div>

      <!-- Schedule Type Tabs -->
      <div class="field">
        <label class="field-label">Schedule Combination Mode</label>
        <div class="mode-tabs">
          ${['once', 'daily', 'weekly', 'monthly', 'yearly', 'interval'].map((m) => `
            <button type="button" class="mode-tab ${s.type === m ? 'active' : ''}" data-mode="${m}">${m[0].toUpperCase() + m.slice(1)}</button>
          `).join('')}
        </div>
      </div>

      <div id="m-schedule-area" style="display:flex;flex-direction:column;gap:10px;">
        ${renderScheduleSection()}
      </div>

      <!-- Global Date Range & Skip Dates -->
      <details class="accordion" ${s.startDate || s.endMode !== 'never' || s.skipDates?.length ? 'open' : ''}>
        <summary>Date Limits &amp; Skip Dates</summary>
        <div class="accordion-body">
          <div class="field">
            <label class="field-label" for="m-start-date">Start Date (optional)</label>
            <input id="m-start-date" class="input" type="date" value="${escapeHtml(s.startDate || '')}">
          </div>
          <div class="row-2">
            <div class="field">
              <label class="field-label">End Condition</label>
              <select id="m-end-mode" class="select">
                <option value="never" ${s.endMode === 'never' ? 'selected' : ''}>Never</option>
                <option value="date" ${s.endMode === 'date' ? 'selected' : ''}>On Date</option>
                <option value="count" ${s.endMode === 'count' ? 'selected' : ''}>After N Times</option>
              </select>
            </div>
            ${s.endMode === 'date' ? `
              <div class="field">
                <label class="field-label">End Date</label>
                <input id="m-end-date" class="input" type="date" value="${escapeHtml(s.endDate || '')}">
              </div>
            ` : s.endMode === 'count' ? `
              <div class="field">
                <label class="field-label">Max Occurrences</label>
                <input id="m-max-occ" class="input" type="number" min="1" max="1000" value="${s.maxOccurrences || 10}">
              </div>
            ` : '<div></div>'}
          </div>
          <div class="field">
            <label class="field-label">Skip / Exception Dates (Holidays)</label>
            <div class="times-chips">
              ${(s.skipDates || []).map((dk) => `
                <span class="time-chip">${dk}<button type="button" data-rm-skip="${dk}">×</button></span>
              `).join('')}
            </div>
            <div class="inline-row">
              <input id="m-skip-input" class="input" type="date" value="${toLocalDateKey(new Date())}">
              <button id="m-add-skip" type="button" class="btn btn-sm">+ Skip</button>
            </div>
          </div>
        </div>
      </details>

      <!-- Sound & Volume -->
      <details class="accordion" open>
        <summary>Sound, Volume &amp; Fade-In (${BUILTIN_SOUNDS.length} Tones)</summary>
        <div class="accordion-body">
          <div class="flex-between">
            <span class="field-label">Pick a tone (tap to preview)</span>
            <button id="m-preview-sound" type="button" class="btn btn-xs">${previewPlaying ? 'Stop' : 'Play Selected'}</button>
          </div>
          <div class="tone-grid" id="m-tone-grid">
            ${BUILTIN_SOUNDS.map((snd) => `
              <button type="button" class="tone-card ${d.sound.id === snd.id ? 'active' : ''}" data-tone-id="${snd.id}">
                <span class="tone-emoji">${snd.icon}</span>
                <span class="tone-info">
                  <div class="tone-name">${escapeHtml(snd.name)}</div>
                  <div class="tone-desc">${escapeHtml(snd.desc)}</div>
                </span>
              </button>
            `).join('')}
            ${hasCustomAudio ? customAudios.map((ca) => `
              <button type="button" class="tone-card ${d.sound.id === 'custom' && d.sound.customAudioId === ca.id ? 'active' : ''}" data-tone-id="custom:${ca.id}">
                <span class="tone-emoji">🎧</span>
                <span class="tone-info">
                  <div class="tone-name">${escapeHtml(ca.name)}</div>
                  <div class="tone-desc">Custom upload</div>
                </span>
              </button>
            `).join('') : ''}
          </div>
          <div class="inline-row">
            <label class="btn btn-xs" style="cursor:pointer;">
              Upload Custom Audio
              <input id="m-upload-audio" type="file" accept="audio/*" class="hidden">
            </label>
            <span class="dim text-xs">MP3 / WAV / OGG stored offline</span>
          </div>
          <div class="row-2">
            <div class="field">
              <div class="field-label"><span>Volume</span><span id="m-vol-val">${Math.round((d.sound.volume ?? 0.8) * 100)}%</span></div>
              <input id="m-vol" type="range" min="0.1" max="1" step="0.05" value="${d.sound.volume ?? 0.8}">
            </div>
            <div class="field">
              <div class="field-label"><span>Fade-in</span><span id="m-fade-val">${d.sound.fadeInSeconds ?? 0}s</span></div>
              <input id="m-fade" type="range" min="0" max="60" step="5" value="${d.sound.fadeInSeconds ?? 0}">
            </div>
          </div>
          <div class="row-2">
            <label class="check-row"><input id="m-loop" type="checkbox" ${d.sound.loop !== false ? 'checked' : ''}> Loop sound</label>
            <label class="check-row"><input id="m-silent" type="checkbox" ${d.sound.silent ? 'checked' : ''}> Silent (visual only)</label>
          </div>
        </div>
      </details>

      <!-- Snooze & Dismiss Challenge -->
      <details class="accordion">
        <summary>Snooze, Challenge &amp; Alerts</summary>
        <div class="accordion-body">
          <label class="check-row"><input id="m-snooze-en" type="checkbox" ${d.snooze.enabled !== false ? 'checked' : ''}> Enable Snooze</label>
          ${d.snooze.enabled !== false ? `
            <div class="row-2">
              <div class="field">
                <label class="field-label">Snooze Duration (min)</label>
                <input id="m-snooze-min" class="input" type="number" min="1" max="60" value="${d.snooze.minutes || 5}">
              </div>
              <div class="field">
                <label class="field-label">Max Snoozes (0 = ∞)</label>
                <input id="m-snooze-max" class="input" type="number" min="0" max="20" value="${d.snooze.maxCount || 0}">
              </div>
            </div>
          ` : ''}

          <div class="row-2">
            <div class="field">
              <label class="field-label">Dismiss Challenge</label>
              <select id="m-chal-type" class="select">
                <option value="none" ${d.challenge.type === 'none' ? 'selected' : ''}>None (1-click)</option>
                <option value="math" ${d.challenge.type === 'math' ? 'selected' : ''}>Math Problem</option>
                <option value="phrase" ${d.challenge.type === 'phrase' ? 'selected' : ''}>Type a Phrase</option>
                <option value="hold" ${d.challenge.type === 'hold' ? 'selected' : ''}>Hold Button (3s)</option>
              </select>
            </div>
            ${d.challenge.type === 'math' ? `
              <div class="field">
                <label class="field-label">Difficulty</label>
                <select id="m-chal-diff" class="select">
                  <option value="easy" ${d.challenge.difficulty === 'easy' ? 'selected' : ''}>Easy</option>
                  <option value="medium" ${d.challenge.difficulty === 'medium' ? 'selected' : ''}>Medium</option>
                  <option value="hard" ${d.challenge.difficulty === 'hard' ? 'selected' : ''}>Hard</option>
                </select>
              </div>
            ` : d.challenge.type === 'phrase' ? `
              <div class="field">
                <label class="field-label">Phrase to Type</label>
                <input id="m-chal-phrase" class="input" value="${escapeHtml(d.challenge.phrase || 'I am awake and ready')}">
              </div>
            ` : '<div></div>'}
          </div>

          <div class="row-2">
            <div class="field">
              <label class="field-label">Pre-alarm Reminder</label>
              <select id="m-pre-min" class="select">
                ${[0, 5, 10, 15, 30].map((v) => `<option value="${v}" ${Number(d.options.preAlertMinutes) === v ? 'selected' : ''}>${v === 0 ? 'None' : `${v} min before`}</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label class="field-label">Auto-silence (min)</label>
              <input id="m-auto-sil" class="input" type="number" min="0" max="60" value="${d.options.autoSilenceMinutes ?? 5}">
            </div>
          </div>

          <div class="field">
            <label class="field-label">Note (shown when ringing)</label>
            <input id="m-note" class="input" placeholder="Optional reminder note..." value="${escapeHtml(d.note || '')}">
          </div>

          <label class="check-row"><input id="m-open-win" type="checkbox" ${d.options.openRingingWindow !== false ? 'checked' : ''}> Open ringing popup window</label>
          <label class="check-row"><input id="m-show-notif" type="checkbox" ${d.options.showNotification !== false ? 'checked' : ''}> Show desktop notification</label>
          <label class="check-row"><input id="m-auto-del" type="checkbox" ${d.options.autoDeleteAfterFire ? 'checked' : ''}> Auto-delete after final occurrence</label>
        </div>
      </details>
    `;

    bindModalEvents();
    updateLivePreview();
  }

  function bindModalEvents() {
    const s = draft.schedule;

    bodyEl.querySelector('#m-label')?.addEventListener('input', (e) => { draft.label = e.target.value; });
    bodyEl.querySelector('#m-note')?.addEventListener('input', (e) => { draft.note = e.target.value; });

    bodyEl.querySelectorAll('[data-tag]').forEach((btn) => {
      btn.addEventListener('click', () => {
        draft.tag = btn.dataset.tag;
        bodyEl.querySelectorAll('[data-tag]').forEach((b) => b.classList.toggle('active', b === btn));
      });
    });

    bodyEl.querySelectorAll('[data-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.type = btn.dataset.mode;
        if (s.type === 'interval' && !s.anchorMs) s.anchorMs = Date.now();
        renderModal();
      });
    });

    // Multiple times
    bodyEl.querySelector('#m-add-time')?.addEventListener('click', () => {
      const val = bodyEl.querySelector('#m-time-input')?.value;
      if (!val) return;
      s.times = normalizeTimes([...s.times, val]);
      renderModal();
    });
    bodyEl.querySelectorAll('[data-rm-time]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (s.times.length <= 1) return;
        s.times = s.times.filter((t) => t !== btn.dataset.rmTime);
        renderModal();
      });
    });
    // Also update single time directly if user edits the time picker when only 1 time exists
    bodyEl.querySelector('#m-time-input')?.addEventListener('change', (e) => {
      if (s.times.length === 1 && e.target.value) {
        s.times = normalizeTimes([e.target.value]);
        const chipWrap = bodyEl.querySelector('#m-times-chips');
        if (chipWrap) {
          chipWrap.innerHTML = `<span class="time-chip">${formatTime12Or24(s.times[0], getSettings().hour12)}</span>`;
        }
        updateLivePreview();
      }
    });

    // Once
    bodyEl.querySelector('#m-once-date')?.addEventListener('change', (e) => { s.date = e.target.value; updateLivePreview(); });
    bodyEl.querySelector('#m-clear-once-date')?.addEventListener('click', () => { s.date = ''; renderModal(); });

    // Daily
    bodyEl.querySelector('#m-daily-interval')?.addEventListener('input', (e) => {
      s.interval = Math.max(1, Number(e.target.value) || 1);
      updateLivePreview();
    });

    // Weekly
    bodyEl.querySelectorAll('[data-wd]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const d = Number(btn.dataset.wd);
        if (s.daysOfWeek.includes(d)) {
          if (s.daysOfWeek.length > 1) s.daysOfWeek = s.daysOfWeek.filter((x) => x !== d);
        } else {
          s.daysOfWeek = [...s.daysOfWeek, d].sort((a, b) => a - b);
        }
        renderModal();
      });
    });
    bodyEl.querySelectorAll('[data-wd-preset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.dataset.wdPreset;
        s.daysOfWeek = p === 'weekdays' ? [1, 2, 3, 4, 5] : p === 'weekends' ? [0, 6] : [0, 1, 2, 3, 4, 5, 6];
        renderModal();
      });
    });
    bodyEl.querySelector('#m-weekly-interval')?.addEventListener('input', (e) => {
      s.interval = Math.max(1, Number(e.target.value) || 1);
      updateLivePreview();
    });

    // Monthly & Yearly
    bodyEl.querySelector('#m-monthly-interval')?.addEventListener('input', (e) => {
      s.interval = Math.max(1, Number(e.target.value) || 1);
      updateLivePreview();
    });
    bodyEl.querySelector('#m-yearly-interval')?.addEventListener('input', (e) => {
      s.interval = Math.max(1, Number(e.target.value) || 1);
      updateLivePreview();
    });
    bodyEl.querySelectorAll('[data-mm]').forEach((btn) => {
      btn.addEventListener('click', () => { s.monthlyMode = btn.dataset.mm; renderModal(); });
    });
    bodyEl.querySelectorAll('[data-ym]').forEach((btn) => {
      btn.addEventListener('click', () => { s.yearlyMode = btn.dataset.ym; renderModal(); });
    });
    bodyEl.querySelectorAll('[data-dom]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const day = Number(btn.dataset.dom);
        if (s.daysOfMonth.includes(day)) {
          if (s.daysOfMonth.length > 1 || s.includeLastDay) {
            s.daysOfMonth = s.daysOfMonth.filter((x) => x !== day);
          }
        } else {
          s.daysOfMonth = [...s.daysOfMonth, day].sort((a, b) => a - b);
        }
        renderModal();
      });
    });
    bodyEl.querySelectorAll('[data-month]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const m = Number(btn.dataset.month);
        if (s.months.includes(m)) {
          if (s.months.length > 1) s.months = s.months.filter((x) => x !== m);
        } else {
          s.months = [...s.months, m].sort((a, b) => a - b);
        }
        renderModal();
      });
    });
    bodyEl.querySelector('#m-last-day')?.addEventListener('change', (e) => {
      s.includeLastDay = e.target.checked;
      updateLivePreview();
    });
    bodyEl.querySelector('#m-clamp-day')?.addEventListener('change', (e) => {
      s.clampToLastDay = e.target.checked;
      updateLivePreview();
    });
    bodyEl.querySelector('#m-ord-week')?.addEventListener('change', (e) => {
      s.ordinalWeek = Number(e.target.value);
      updateLivePreview();
    });
    bodyEl.querySelector('#m-ord-wd')?.addEventListener('change', (e) => {
      s.ordinalWeekday = Number(e.target.value);
      updateLivePreview();
    });

    // Interval
    bodyEl.querySelector('#m-int-val')?.addEventListener('input', (e) => {
      s.intervalValue = Math.max(1, Number(e.target.value) || 1);
      updateLivePreview();
    });
    bodyEl.querySelector('#m-int-unit')?.addEventListener('change', (e) => {
      s.intervalUnit = e.target.value;
      updateLivePreview();
    });
    bodyEl.querySelector('#m-win-enabled')?.addEventListener('change', (e) => {
      s.activeWindow = { ...s.activeWindow, enabled: e.target.checked };
      renderModal();
    });
    bodyEl.querySelector('#m-win-start')?.addEventListener('change', (e) => {
      s.activeWindow.start = e.target.value;
      updateLivePreview();
    });
    bodyEl.querySelector('#m-win-end')?.addEventListener('change', (e) => {
      s.activeWindow.end = e.target.value;
      updateLivePreview();
    });
    bodyEl.querySelector('#m-filter-wd')?.addEventListener('change', (e) => {
      s.filterWeekdays = e.target.checked;
      renderModal();
    });

    // Date constraints & skip dates
    bodyEl.querySelector('#m-start-date')?.addEventListener('change', (e) => { s.startDate = e.target.value; updateLivePreview(); });
    bodyEl.querySelector('#m-end-mode')?.addEventListener('change', (e) => { s.endMode = e.target.value; renderModal(); });
    bodyEl.querySelector('#m-end-date')?.addEventListener('change', (e) => { s.endDate = e.target.value; updateLivePreview(); });
    bodyEl.querySelector('#m-max-occ')?.addEventListener('input', (e) => { s.maxOccurrences = Math.max(1, Number(e.target.value) || 1); updateLivePreview(); });
    bodyEl.querySelector('#m-add-skip')?.addEventListener('click', () => {
      const val = bodyEl.querySelector('#m-skip-input')?.value;
      if (!val) return;
      s.skipDates = [...new Set([...(s.skipDates || []), val])].sort();
      renderModal();
    });
    bodyEl.querySelectorAll('[data-rm-skip]').forEach((btn) => {
      btn.addEventListener('click', () => {
        s.skipDates = (s.skipDates || []).filter((x) => x !== btn.dataset.rmSkip);
        renderModal();
      });
    });

    // Sound tone grid (click selects & plays instant preview)
    async function playCurrentDraftPreview() {
      let blob = null;
      if (draft.sound.id === 'custom' && draft.sound.customAudioId) {
        const rec = await getCustomAudio(draft.sound.customAudioId);
        blob = rec?.blob || null;
      }
      previewPlaying = true;
      const pBtn = bodyEl.querySelector('#m-preview-sound');
      if (pBtn) pBtn.textContent = 'Stop';
      await playAlarmSound({
        soundId: draft.sound.id,
        customBlob: blob,
        volume: draft.sound.volume ?? 0.8,
        fadeInSeconds: 0,
        loop: false,
      });
      setTimeout(() => {
        if (previewPlaying) stopPreview();
      }, 3600);
    }

    bodyEl.querySelectorAll('#m-tone-grid [data-tone-id]').forEach((card) => {
      card.addEventListener('click', async () => {
        const val = card.dataset.toneId;
        if (val.startsWith('custom:')) {
          const cid = val.slice(7);
          const rec = customAudios.find((c) => c.id === cid);
          draft.sound.id = 'custom';
          draft.sound.customAudioId = cid;
          draft.sound.customAudioName = rec?.name || 'Custom Audio';
        } else {
          draft.sound.id = val;
          draft.sound.customAudioId = null;
          draft.sound.customAudioName = '';
        }
        bodyEl.querySelectorAll('#m-tone-grid [data-tone-id]').forEach((b) => {
          b.classList.toggle('active', b === card);
        });
        await playCurrentDraftPreview();
      });
    });

    bodyEl.querySelector('#m-preview-sound')?.addEventListener('click', async () => {
      if (previewPlaying) {
        stopPreview();
        return;
      }
      await playCurrentDraftPreview();
    });
    bodyEl.querySelector('#m-upload-audio')?.addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (file.size > 12 * 1024 * 1024) {
        showToast('Audio file must be under 12 MB');
        return;
      }
      const id = `aud_${Date.now().toString(36)}`;
      await saveCustomAudio(id, file.name, file);
      await refreshCustomAudios();
      draft.sound.id = 'custom';
      draft.sound.customAudioId = id;
      draft.sound.customAudioName = file.name;
      showToast(`Uploaded "${file.name}"`);
      renderModal();
    });
    bodyEl.querySelector('#m-vol')?.addEventListener('input', (e) => {
      draft.sound.volume = Number(e.target.value);
      bodyEl.querySelector('#m-vol-val').textContent = `${Math.round(draft.sound.volume * 100)}%`;
    });
    bodyEl.querySelector('#m-fade')?.addEventListener('input', (e) => {
      draft.sound.fadeInSeconds = Number(e.target.value);
      bodyEl.querySelector('#m-fade-val').textContent = `${draft.sound.fadeInSeconds}s`;
    });
    bodyEl.querySelector('#m-loop')?.addEventListener('change', (e) => { draft.sound.loop = e.target.checked; });
    bodyEl.querySelector('#m-silent')?.addEventListener('change', (e) => { draft.sound.silent = e.target.checked; });

    // Snooze & Challenge & Options
    bodyEl.querySelector('#m-snooze-en')?.addEventListener('change', (e) => { draft.snooze.enabled = e.target.checked; renderModal(); });
    bodyEl.querySelector('#m-snooze-min')?.addEventListener('input', (e) => { draft.snooze.minutes = Math.max(1, Number(e.target.value) || 5); });
    bodyEl.querySelector('#m-snooze-max')?.addEventListener('input', (e) => { draft.snooze.maxCount = Math.max(0, Number(e.target.value) || 0); });
    bodyEl.querySelector('#m-chal-type')?.addEventListener('change', (e) => { draft.challenge.type = e.target.value; renderModal(); });
    bodyEl.querySelector('#m-chal-diff')?.addEventListener('change', (e) => { draft.challenge.difficulty = e.target.value; });
    bodyEl.querySelector('#m-chal-phrase')?.addEventListener('input', (e) => { draft.challenge.phrase = e.target.value; });
    bodyEl.querySelector('#m-pre-min')?.addEventListener('change', (e) => { draft.options.preAlertMinutes = Number(e.target.value); });
    bodyEl.querySelector('#m-auto-sil')?.addEventListener('input', (e) => { draft.options.autoSilenceMinutes = Math.max(0, Number(e.target.value) || 0); });
    bodyEl.querySelector('#m-open-win')?.addEventListener('change', (e) => { draft.options.openRingingWindow = e.target.checked; });
    bodyEl.querySelector('#m-show-notif')?.addEventListener('change', (e) => { draft.options.showNotification = e.target.checked; });
    bodyEl.querySelector('#m-auto-del')?.addEventListener('change', (e) => { draft.options.autoDeleteAfterFire = e.target.checked; });
  }

  async function open(alarmOrOverrides = null, { edit = false } = {}) {
    await refreshCustomAudios();
    isEditing = edit;
    if (edit) {
      draft = JSON.parse(JSON.stringify(alarmOrOverrides));
    } else {
      const overrides = alarmOrOverrides ? { ...alarmOrOverrides } : {};
      if (!overrides.sound?.id) {
        overrides.sound = { ...(overrides.sound || {}), id: getSettings().defaultSound || 'sunrise' };
      }
      draft = createDefaultAlarm(overrides);
    }
    titleEl.textContent = edit ? 'Edit Alarm Combination' : 'New Alarm Combination';
    deleteBtn.classList.toggle('hidden', !edit);
    backdrop.classList.add('open');
    renderModal();
    bodyEl.scrollTop = 0;
  }

  function close() {
    stopPreview();
    backdrop.classList.remove('open');
    draft = null;
  }

  document.getElementById('modal-close')?.addEventListener('click', close);
  document.getElementById('modal-cancel-btn')?.addEventListener('click', close);
  backdrop?.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  document.getElementById('modal-save-btn')?.addEventListener('click', () => {
    if (!draft) return;
    stopPreview();
    draft.label = draft.label.trim() || 'Alarm';
    draft.enabled = true;
    draft.snoozedUntil = null;
    if (draft.schedule.type === 'interval' && !draft.schedule.anchorMs) {
      draft.schedule.anchorMs = Date.now();
    }
    onSave(draft, isEditing);
    close();
  });
  deleteBtn?.addEventListener('click', () => {
    if (!draft || !isEditing) return;
    stopPreview();
    onDelete(draft.id);
    close();
  });
  document.getElementById('modal-test-btn')?.addEventListener('click', () => {
    if (!draft) return;
    stopPreview();
    onTest(draft);
  });

  return { open, close };
}
