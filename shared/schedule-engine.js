/**
 * ChronoFlow Schedule Engine
 * Pure, deterministic scheduling logic supporting all alarm combinations:
 * - once (single or multiple times on a specific date or next occurrence)
 * - daily (every N days, multiple times)
 * - weekly (every N weeks, any weekday combo, multiple times)
 * - monthly (every N months, day-of-month multi-select + last day, OR ordinal weekday, multiple times)
 * - yearly (every N years, month multi-select + day/last-day, OR ordinal weekday in month, multiple times)
 * - interval (every N minutes/hours/days/weeks, optional weekday filter & active time window incl. overnight)
 * Plus global constraints: startDate, endMode (never | date | count), skipDates, clampToLastDay.
 */

export const DAY_NAMES_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const DAY_NAMES_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTH_NAMES_FULL = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const ORDINAL_LABELS = {
  1: '1st',
  2: '2nd',
  3: '3rd',
  4: '4th',
  [-1]: 'Last',
};

export const ALARM_TAGS = [
  { id: 'wake', label: 'Wake', color: '#6366f1' },
  { id: 'work', label: 'Work', color: '#0ea5e9' },
  { id: 'health', label: 'Health', color: '#10b981' },
  { id: 'study', label: 'Study', color: '#f59e0b' },
  { id: 'habit', label: 'Habit', color: '#ec4899' },
  { id: 'bill', label: 'Finance', color: '#8b5cf6' },
  { id: 'custom', label: 'Other', color: '#64748b' },
];

export function pad2(n) {
  return String(Math.floor(Math.abs(n))).padStart(2, '0');
}

export function toLocalDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseLocalDateKey(key) {
  if (!key || typeof key !== 'string') return null;
  const m = key.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0);
}

export function parseTimeStr(str) {
  if (!str || typeof str !== 'string') return { h: 7, m: 0, s: 0, secs: 7 * 3600 };
  const parts = str.trim().split(':').map(Number);
  const h = Math.max(0, Math.min(23, Number.isFinite(parts[0]) ? parts[0] : 0));
  const m = Math.max(0, Math.min(59, Number.isFinite(parts[1]) ? parts[1] : 0));
  const s = Math.max(0, Math.min(59, Number.isFinite(parts[2]) ? parts[2] : 0));
  return { h, m, s, secs: h * 3600 + m * 60 + s };
}

export function normalizeTimeStr(str) {
  const { h, m, s } = parseTimeStr(str);
  return s > 0 ? `${pad2(h)}:${pad2(m)}:${pad2(s)}` : `${pad2(h)}:${pad2(m)}`;
}

export function normalizeTimes(times) {
  const list = Array.isArray(times) && times.length > 0 ? times : ['07:00'];
  const unique = new Map();
  for (const t of list) {
    const parsed = parseTimeStr(t);
    const key = parsed.s > 0
      ? `${pad2(parsed.h)}:${pad2(parsed.m)}:${pad2(parsed.s)}`
      : `${pad2(parsed.h)}:${pad2(parsed.m)}`;
    unique.set(key, parsed.secs);
  }
  return [...unique.entries()].sort((a, b) => a[1] - b[1]).map(([k]) => k);
}

export function daysInMonth(year, monthIndex0) {
  return new Date(year, monthIndex0 + 1, 0).getDate();
}

export function getOrdinalDayOfMonth(year, monthIndex0, ordinalWeek, weekday) {
  const dim = daysInMonth(year, monthIndex0);
  if (ordinalWeek === -1) {
    const last = new Date(year, monthIndex0, dim);
    const diff = (last.getDay() - weekday + 7) % 7;
    return dim - diff;
  }
  const first = new Date(year, monthIndex0, 1);
  const diff = (weekday - first.getDay() + 7) % 7;
  const day = 1 + diff + (ordinalWeek - 1) * 7;
  return day <= dim ? day : null;
}

function localDayStart(y, m0, d) {
  return new Date(y, m0, d, 0, 0, 0, 0);
}

function makeLocalDateTime(y, m0, d, timeStr) {
  const { h, m, s } = parseTimeStr(timeStr);
  return new Date(y, m0, d, h, m, s, 0);
}

function dayDiff(dateA, dateB) {
  // UTC-normalized calendar day difference (immune to DST 23h/25h days)
  const utcA = Date.UTC(dateA.getFullYear(), dateA.getMonth(), dateA.getDate());
  const utcB = Date.UTC(dateB.getFullYear(), dateB.getMonth(), dateB.getDate());
  return Math.round((utcA - utcB) / 86400000);
}

function startOfWeekSunday(date) {
  const d = localDayStart(date.getFullYear(), date.getMonth(), date.getDate());
  d.setDate(d.getDate() - d.getDay());
  return d;
}

function isInsideActiveWindow(date, windowCfg) {
  if (!windowCfg || !windowCfg.enabled) return true;
  const secs = date.getHours() * 3600 + date.getMinutes() * 60 + date.getSeconds();
  const start = parseTimeStr(windowCfg.start || '09:00').secs;
  const end = parseTimeStr(windowCfg.end || '18:00').secs;
  if (start === end) return true;
  if (start < end) {
    return secs >= start && secs <= end;
  }
  // Overnight window (e.g. 22:00 -> 06:00)
  return secs >= start || secs <= end;
}

function ordinalSuffix(n) {
  const mod100 = n % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${n}th`;
  switch (n % 10) {
    case 1: return `${n}st`;
    case 2: return `${n}nd`;
    case 3: return `${n}rd`;
    default: return `${n}th`;
  }
}

export function createId(prefix = 'alm') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createDefaultAlarm(overrides = {}) {
  const now = new Date();
  const defaultAnchor = new Date(now.getTime());
  defaultAnchor.setSeconds(0, 0);

  const base = {
    id: createId('alm'),
    label: 'Alarm',
    note: '',
    tag: 'wake',
    enabled: true,
    createdAt: Date.now(),
    firedCount: 0,
    lastFiredAt: null,
    snoozeCount: 0,
    snoozedUntil: null,

    // Schedule config
    schedule: {
      type: 'daily', // once | daily | weekly | monthly | yearly | interval
      times: ['07:00'],
      date: toLocalDateKey(now), // for once
      interval: 1, // every N days/weeks/months/years

      // weekly (also usable as weekday filter for interval)
      daysOfWeek: [1, 2, 3, 4, 5],

      // monthly
      monthlyMode: 'days', // days | ordinal
      daysOfMonth: [1],
      includeLastDay: false,
      clampToLastDay: true,
      ordinalWeek: 1, // 1..4 or -1 (last)
      ordinalWeekday: 1, // 0..6

      // yearly
      yearlyMode: 'date', // date | ordinal
      months: [now.getMonth() + 1], // 1..12

      // interval (every N min/hours/days/weeks)
      intervalValue: 60,
      intervalUnit: 'minutes', // minutes | hours | days | weeks
      anchorMs: defaultAnchor.getTime(),
      activeWindow: {
        enabled: false,
        start: '09:00',
        end: '18:00',
      },
      filterWeekdays: false,

      // Global constraints
      startDate: '', // YYYY-MM-DD or ''
      endMode: 'never', // never | date | count
      endDate: '', // YYYY-MM-DD or ''
      maxOccurrences: 10,
      skipDates: [], // ['YYYY-MM-DD']
    },

    // Sound & Notification
    sound: {
      id: 'sunrise', // built-in sound id or 'custom'
      customAudioId: null,
      customAudioName: '',
      volume: 0.8,
      fadeInSeconds: 10,
      loop: true,
      silent: false,
    },

    // Snooze & Dismiss
    snooze: {
      enabled: true,
      minutes: 5,
      maxCount: 0, // 0 = unlimited
    },
    challenge: {
      type: 'none', // none | math | phrase | hold
      difficulty: 'easy', // easy | medium | hard
      phrase: 'I am awake and ready',
      holdSeconds: 3,
    },
    options: {
      preAlertMinutes: 0, // 0 | 5 | 10 | 15 | 30
      autoSilenceMinutes: 5, // 0 = never
      autoDeleteAfterFire: false,
      openRingingWindow: true,
      showNotification: true,
    },
  };

  return deepMergeAlarm(base, overrides);
}

function deepMergeAlarm(base, over) {
  const out = { ...base, ...over };
  if (over.schedule) {
    out.schedule = {
      ...base.schedule,
      ...over.schedule,
      activeWindow: {
        ...base.schedule.activeWindow,
        ...(over.schedule.activeWindow || {}),
      },
    };
  }
  if (over.sound) out.sound = { ...base.sound, ...over.sound };
  if (over.snooze) out.snooze = { ...base.snooze, ...over.snooze };
  if (over.challenge) out.challenge = { ...base.challenge, ...over.challenge };
  if (over.options) out.options = { ...base.options, ...over.options };
  out.schedule.times = normalizeTimes(out.schedule.times);
  if (!Array.isArray(out.schedule.skipDates)) out.schedule.skipDates = [];
  if (!Array.isArray(out.schedule.daysOfWeek)) out.schedule.daysOfWeek = [1, 2, 3, 4, 5];
  if (!Array.isArray(out.schedule.daysOfMonth)) out.schedule.daysOfMonth = [1];
  if (!Array.isArray(out.schedule.months)) out.schedule.months = [1];
  return out;
}

function getSkipSet(schedule) {
  return new Set((schedule.skipDates || []).filter(Boolean));
}

function matchesMonthlyDay(year, monthIndex0, day, schedule) {
  const dim = daysInMonth(year, monthIndex0);
  if (schedule.monthlyMode === 'ordinal') {
    const target = getOrdinalDayOfMonth(year, monthIndex0, Number(schedule.ordinalWeek) || 1, Number(schedule.ordinalWeekday) || 0);
    return target === day;
  }
  if (schedule.includeLastDay && day === dim) return true;
  const doms = schedule.daysOfMonth && schedule.daysOfMonth.length > 0 ? schedule.daysOfMonth : [1];
  for (const raw of doms) {
    const d = Math.max(1, Math.min(31, Number(raw)));
    if (d === day) return true;
    if (schedule.clampToLastDay && d > dim && day === dim) return true;
  }
  return false;
}

function matchesYearlyDay(year, monthIndex0, day, schedule) {
  const month1 = monthIndex0 + 1;
  const months = schedule.months && schedule.months.length > 0 ? schedule.months : [1];
  if (!months.includes(month1)) return false;

  const dim = daysInMonth(year, monthIndex0);
  if (schedule.yearlyMode === 'ordinal') {
    const target = getOrdinalDayOfMonth(year, monthIndex0, Number(schedule.ordinalWeek) || 1, Number(schedule.ordinalWeekday) || 0);
    return target === day;
  }
  if (schedule.includeLastDay && day === dim) return true;
  const doms = schedule.daysOfMonth && schedule.daysOfMonth.length > 0 ? schedule.daysOfMonth : [1];
  for (const raw of doms) {
    const d = Math.max(1, Math.min(31, Number(raw)));
    if (d === day) return true;
    if (schedule.clampToLastDay && d > dim && day === dim) return true;
  }
  return false;
}

/**
 * Computes the next scheduled fire timestamp (ms) strictly after `afterMs`.
 * Ignores `snoozedUntil` unless `includeSnooze` is true.
 */
export function computeNextOccurrence(alarm, afterMs = Date.now(), { includeSnooze = false } = {}) {
  if (!alarm || !alarm.schedule) return null;

  if (includeSnooze && alarm.snoozedUntil && alarm.snoozedUntil > afterMs) {
    return alarm.snoozedUntil;
  }

  const s = alarm.schedule;

  // Check count expiry
  if (s.endMode === 'count' && s.maxOccurrences > 0 && (alarm.firedCount || 0) >= s.maxOccurrences) {
    return null;
  }

  const endDateObj = s.endMode === 'date' && s.endDate ? parseLocalDateKey(s.endDate) : null;
  const endLimitMs = endDateObj
    ? new Date(endDateObj.getFullYear(), endDateObj.getMonth(), endDateObj.getDate(), 23, 59, 59, 999).getTime()
    : Infinity;

  const startDateObj = s.startDate ? parseLocalDateKey(s.startDate) : null;
  const minDay = startDateObj ? localDayStart(startDateObj.getFullYear(), startDateObj.getMonth(), startDateObj.getDate()) : null;

  const skipSet = getSkipSet(s);
  const times = normalizeTimes(s.times);

  const afterDate = new Date(afterMs);
  const searchStart = minDay && minDay.getTime() > afterMs
    ? minDay
    : localDayStart(afterDate.getFullYear(), afterDate.getMonth(), afterDate.getDate());

  const anchorDate = minDay || localDayStart(
    new Date(alarm.createdAt || afterMs).getFullYear(),
    new Date(alarm.createdAt || afterMs).getMonth(),
    new Date(alarm.createdAt || afterMs).getDate(),
  );

  // ── 1. ONE-TIME ─────────────────────────────────────────────────────────────
  if (s.type === 'once') {
    if (s.date) {
      const d = parseLocalDateKey(s.date);
      if (!d) return null;
      const dateKey = toLocalDateKey(d);
      if (skipSet.has(dateKey)) return null;
      for (const t of times) {
        const dt = makeLocalDateTime(d.getFullYear(), d.getMonth(), d.getDate(), t);
        if (dt.getTime() > afterMs && dt.getTime() <= endLimitMs) {
          return dt.getTime();
        }
      }
      return null;
    }
    // No explicit date: find next upcoming time across today or tomorrow
    for (let offset = 0; offset <= 2; offset++) {
      const d = new Date(searchStart.getFullYear(), searchStart.getMonth(), searchStart.getDate() + offset);
      if (skipSet.has(toLocalDateKey(d))) continue;
      for (const t of times) {
        const dt = makeLocalDateTime(d.getFullYear(), d.getMonth(), d.getDate(), t);
        if (dt.getTime() > afterMs && dt.getTime() <= endLimitMs) {
          return dt.getTime();
        }
      }
    }
    return null;
  }

  // ── 2. CUSTOM INTERVAL (every N min / hrs / days / weeks) ──────────────────
  if (s.type === 'interval') {
    const val = Math.max(1, Number(s.intervalValue) || 1);
    const unitMsMap = {
      minutes: 60 * 1000,
      hours: 3600 * 1000,
      days: 86400 * 1000,
      weeks: 7 * 86400 * 1000,
    };
    const stepMs = val * (unitMsMap[s.intervalUnit] || 60000);
    const baseAnchor = Number.isFinite(s.anchorMs) ? s.anchorMs : (alarm.createdAt || afterMs);
    const effectiveAfter = minDay ? Math.max(afterMs, minDay.getTime() - 1) : afterMs;

    let stepIndex = 0;
    if (effectiveAfter >= baseAnchor) {
      stepIndex = Math.floor((effectiveAfter - baseAnchor) / stepMs) + 1;
    }

    const weekdaySet = s.filterWeekdays && s.daysOfWeek.length > 0 ? new Set(s.daysOfWeek) : null;
    const maxIterations = 20000;

    for (let i = 0; i < maxIterations; i++) {
      const candMs = baseAnchor + (stepIndex + i) * stepMs;
      if (candMs > endLimitMs) return null;
      if (candMs <= afterMs) continue;

      const d = new Date(candMs);
      if (skipSet.has(toLocalDateKey(d))) continue;
      if (weekdaySet && !weekdaySet.has(d.getDay())) continue;
      if (!isInsideActiveWindow(d, s.activeWindow)) continue;
      return candMs;
    }
    return null;
  }

  // ── 3. DAILY (every N days) ────────────────────────────────────────────────
  if (s.type === 'daily') {
    const interval = Math.max(1, Math.floor(Number(s.interval) || 1));
    for (let offset = 0; offset < 1500; offset++) {
      const d = new Date(searchStart.getFullYear(), searchStart.getMonth(), searchStart.getDate() + offset);
      if (d.getTime() > endLimitMs) return null;
      const diff = dayDiff(d, anchorDate);
      if (diff < 0 || diff % interval !== 0) continue;
      if (skipSet.has(toLocalDateKey(d))) continue;
      for (const t of times) {
        const dt = makeLocalDateTime(d.getFullYear(), d.getMonth(), d.getDate(), t);
        if (dt.getTime() > afterMs && dt.getTime() <= endLimitMs) return dt.getTime();
      }
    }
    return null;
  }

  // ── 4. WEEKLY (every N weeks on selected days) ─────────────────────────────
  if (s.type === 'weekly') {
    const interval = Math.max(1, Math.floor(Number(s.interval) || 1));
    const days = new Set(s.daysOfWeek && s.daysOfWeek.length > 0 ? s.daysOfWeek : [0, 1, 2, 3, 4, 5, 6]);
    const anchorWeekStart = startOfWeekSunday(anchorDate);

    for (let offset = 0; offset < 1500; offset++) {
      const d = new Date(searchStart.getFullYear(), searchStart.getMonth(), searchStart.getDate() + offset);
      if (d.getTime() > endLimitMs) return null;
      if (!days.has(d.getDay())) continue;
      const weeksDiff = Math.floor(dayDiff(startOfWeekSunday(d), anchorWeekStart) / 7);
      if (weeksDiff < 0 || weeksDiff % interval !== 0) continue;
      if (skipSet.has(toLocalDateKey(d))) continue;
      for (const t of times) {
        const dt = makeLocalDateTime(d.getFullYear(), d.getMonth(), d.getDate(), t);
        if (dt.getTime() > afterMs && dt.getTime() <= endLimitMs) return dt.getTime();
      }
    }
    return null;
  }

  // ── 5. MONTHLY (every N months, day-list/last-day OR ordinal weekday) ─────
  if (s.type === 'monthly') {
    const interval = Math.max(1, Math.floor(Number(s.interval) || 1));
    const anchorMonthIndex = anchorDate.getFullYear() * 12 + anchorDate.getMonth();
    const startYear = searchStart.getFullYear();
    const startMonth = searchStart.getMonth();

    for (let mOffset = 0; mOffset < 240; mOffset++) {
      const totalMonths = startYear * 12 + startMonth + mOffset;
      const monthDiff = totalMonths - anchorMonthIndex;
      if (monthDiff < 0 || monthDiff % interval !== 0) continue;

      const year = Math.floor(totalMonths / 12);
      const month0 = totalMonths % 12;
      const firstOfMonth = localDayStart(year, month0, 1);
      if (firstOfMonth.getTime() > endLimitMs) return null;

      const dim = daysInMonth(year, month0);
      const startDay = mOffset === 0 ? searchStart.getDate() : 1;

      for (let day = startDay; day <= dim; day++) {
        if (!matchesMonthlyDay(year, month0, day, s)) continue;
        const d = localDayStart(year, month0, day);
        if (d.getTime() > endLimitMs) return null;
        if (skipSet.has(toLocalDateKey(d))) continue;
        for (const t of times) {
          const dt = makeLocalDateTime(year, month0, day, t);
          if (dt.getTime() > afterMs && dt.getTime() <= endLimitMs) return dt.getTime();
        }
      }
    }
    return null;
  }

  // ── 6. YEARLY (every N years, month+day OR ordinal weekday in month) ──────
  if (s.type === 'yearly') {
    const interval = Math.max(1, Math.floor(Number(s.interval) || 1));
    const anchorYear = anchorDate.getFullYear();
    const startYear = searchStart.getFullYear();

    for (let yOffset = 0; yOffset < 100; yOffset++) {
      const year = startYear + yOffset;
      const yDiff = year - anchorYear;
      if (yDiff < 0 || yDiff % interval !== 0) continue;
      if (localDayStart(year, 0, 1).getTime() > endLimitMs) return null;

      const startM = yOffset === 0 ? searchStart.getMonth() : 0;
      for (let month0 = startM; month0 < 12; month0++) {
        const months = s.months && s.months.length > 0 ? s.months : [1];
        if (!months.includes(month0 + 1)) continue;
        const dim = daysInMonth(year, month0);
        const startD = yOffset === 0 && month0 === searchStart.getMonth() ? searchStart.getDate() : 1;

        for (let day = startD; day <= dim; day++) {
          if (!matchesYearlyDay(year, month0, day, s)) continue;
          const d = localDayStart(year, month0, day);
          if (d.getTime() > endLimitMs) return null;
          if (skipSet.has(toLocalDateKey(d))) continue;
          for (const t of times) {
            const dt = makeLocalDateTime(year, month0, day, t);
            if (dt.getTime() > afterMs && dt.getTime() <= endLimitMs) return dt.getTime();
          }
        }
      }
    }
    return null;
  }

  return null;
}

/**
 * Returns the next `count` occurrence timestamps (ms) for previewing complex combinations.
 */
export function computeNextOccurrences(alarm, count = 3, afterMs = Date.now()) {
  const results = [];
  let cursor = afterMs;
  const maxRemaining = alarm?.schedule?.endMode === 'count' && alarm.schedule.maxOccurrences > 0
    ? Math.max(0, alarm.schedule.maxOccurrences - (alarm.firedCount || 0))
    : count;
  const limit = Math.min(count, maxRemaining);

  for (let i = 0; i < limit; i++) {
    const next = computeNextOccurrence(alarm, cursor, { includeSnooze: false });
    if (!next) break;
    results.push(next);
    cursor = next;
  }
  return results;
}

export function formatTime12Or24(timeStr, hour12 = true) {
  const { h, m, s } = parseTimeStr(timeStr);
  const secPart = s > 0 ? `:${pad2(s)}` : '';
  if (!hour12) return `${pad2(h)}:${pad2(m)}${secPart}`;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${pad2(m)}${secPart} ${period}`;
}

export function describeAlarm(alarm, hour12 = true) {
  const s = alarm.schedule;
  const times = normalizeTimes(s.times);
  const timesText = times.length <= 3
    ? times.map((t) => formatTime12Or24(t, hour12)).join(', ')
    : `${times.slice(0, 2).map((t) => formatTime12Or24(t, hour12)).join(', ')} +${times.length - 2} more`;

  let base = '';

  if (s.type === 'once') {
    if (s.date) {
      const d = parseLocalDateKey(s.date);
      const dText = d
        ? d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
        : s.date;
      base = `Once on ${dText} at ${timesText}`;
    } else {
      base = `Once at ${timesText}`;
    }
  } else if (s.type === 'daily') {
    const n = Math.max(1, Number(s.interval) || 1);
    base = n === 1 ? `Every day at ${timesText}` : `Every ${n} days at ${timesText}`;
  } else if (s.type === 'weekly') {
    const n = Math.max(1, Number(s.interval) || 1);
    const sorted = [...new Set(s.daysOfWeek || [])].sort((a, b) => a - b);
    let daysLabel;
    if (sorted.length === 7) daysLabel = 'every day';
    else if (sorted.join(',') === '1,2,3,4,5') daysLabel = 'weekdays';
    else if (sorted.join(',') === '0,6') daysLabel = 'weekends';
    else daysLabel = sorted.map((d) => DAY_NAMES_SHORT[d]).join(', ');
    base = n === 1 ? `Weekly on ${daysLabel} at ${timesText}` : `Every ${n} wks on ${daysLabel} at ${timesText}`;
  } else if (s.type === 'monthly') {
    const n = Math.max(1, Number(s.interval) || 1);
    const prefix = n === 1 ? 'Monthly' : `Every ${n} mos`;
    if (s.monthlyMode === 'ordinal') {
      const ord = ORDINAL_LABELS[Number(s.ordinalWeek) || 1] || '1st';
      const wd = DAY_NAMES_FULL[Number(s.ordinalWeekday) || 0] || 'Monday';
      base = `${prefix} on the ${ord} ${wd} at ${timesText}`;
    } else {
      const parts = [...new Set(s.daysOfMonth || [1])].sort((a, b) => a - b).map(ordinalSuffix);
      if (s.includeLastDay) parts.push('last day');
      base = `${prefix} on the ${parts.join(', ')} at ${timesText}`;
    }
  } else if (s.type === 'yearly') {
    const n = Math.max(1, Number(s.interval) || 1);
    const prefix = n === 1 ? 'Yearly' : `Every ${n} yrs`;
    const mList = [...new Set(s.months || [1])].sort((a, b) => a - b).map((m) => MONTH_NAMES_SHORT[m - 1]).join(', ');
    if (s.yearlyMode === 'ordinal') {
      const ord = ORDINAL_LABELS[Number(s.ordinalWeek) || 1] || '1st';
      const wd = DAY_NAMES_FULL[Number(s.ordinalWeekday) || 0] || 'Thursday';
      base = `${prefix} · ${ord} ${wd} of ${mList} at ${timesText}`;
    } else {
      const parts = [...new Set(s.daysOfMonth || [1])].sort((a, b) => a - b).map(ordinalSuffix);
      if (s.includeLastDay) parts.push('last day');
      base = `${prefix} on ${mList} (${parts.join(', ')}) at ${timesText}`;
    }
  } else if (s.type === 'interval') {
    const v = Math.max(1, Number(s.intervalValue) || 1);
    const u = v === 1 ? s.intervalUnit.replace(/s$/, '') : s.intervalUnit;
    base = `Every ${v} ${u}`;
    if (s.activeWindow?.enabled) {
      base += ` (${formatTime12Or24(s.activeWindow.start, hour12)}–${formatTime12Or24(s.activeWindow.end, hour12)})`;
    }
    if (s.filterWeekdays && s.daysOfWeek?.length > 0 && s.daysOfWeek.length < 7) {
      const sorted = [...new Set(s.daysOfWeek)].sort((a, b) => a - b);
      const label = sorted.join(',') === '1,2,3,4,5' ? 'weekdays'
        : sorted.join(',') === '0,6' ? 'weekends'
          : sorted.map((d) => DAY_NAMES_SHORT[d]).join(', ');
      base += ` · ${label}`;
    }
  }

  const extras = [];
  if (s.startDate) extras.push(`from ${s.startDate}`);
  if (s.endMode === 'date' && s.endDate) extras.push(`until ${s.endDate}`);
  if (s.endMode === 'count' && s.maxOccurrences > 0) extras.push(`${s.maxOccurrences}× max`);
  if (s.skipDates?.length > 0) extras.push(`skip ${s.skipDates.length} date${s.skipDates.length > 1 ? 's' : ''}`);

  return extras.length > 0 ? `${base} · ${extras.join(' · ')}` : base;
}

export function formatRelativeCountdown(targetMs, nowMs = Date.now()) {
  if (!targetMs) return 'No upcoming';
  let diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  if (diffSec < 60) return `in ${diffSec}s`;
  const days = Math.floor(diffSec / 86400);
  diffSec %= 86400;
  const hrs = Math.floor(diffSec / 3600);
  diffSec %= 3600;
  const mins = Math.floor(diffSec / 60);
  if (days > 0) return hrs > 0 ? `in ${days}d ${hrs}h` : `in ${days}d`;
  if (hrs > 0) return mins > 0 ? `in ${hrs}h ${mins}m` : `in ${hrs}h`;
  return `in ${mins}m`;
}

export const ALARM_TEMPLATES = [
  {
    id: 'weekday-wake',
    icon: '☀️',
    title: 'Weekday Wake-Up',
    subtitle: 'Mon–Fri at 7:00 AM · Math challenge',
    build: () => ({
      label: 'Morning Wake-Up',
      tag: 'wake',
      schedule: { type: 'weekly', daysOfWeek: [1, 2, 3, 4, 5], times: ['07:00'], interval: 1 },
      sound: { id: 'sunrise', volume: 0.9, fadeInSeconds: 15, loop: true },
      challenge: { type: 'math', difficulty: 'easy' },
    }),
  },
  {
    id: 'hydration',
    icon: '💧',
    title: 'Hydration Reminder',
    subtitle: 'Every 60m (9 AM–6 PM) · Weekdays',
    build: () => ({
      label: 'Drink Water',
      tag: 'health',
      schedule: {
        type: 'interval',
        intervalValue: 60,
        intervalUnit: 'minutes',
        filterWeekdays: true,
        daysOfWeek: [1, 2, 3, 4, 5],
        activeWindow: { enabled: true, start: '09:00', end: '18:00' },
      },
      sound: { id: 'chime', volume: 0.6, fadeInSeconds: 0, loop: false },
      options: { openRingingWindow: false, showNotification: true, autoSilenceMinutes: 1 },
    }),
  },
  {
    id: 'eye-break',
    icon: '👀',
    title: '20-20-20 Eye Break',
    subtitle: 'Every 20m (9 AM–7 PM)',
    build: () => ({
      label: 'Look 20ft away (20s)',
      tag: 'health',
      schedule: {
        type: 'interval',
        intervalValue: 20,
        intervalUnit: 'minutes',
        activeWindow: { enabled: true, start: '09:00', end: '19:00' },
      },
      sound: { id: 'harp', volume: 0.5, fadeInSeconds: 0, loop: false },
      options: { openRingingWindow: false, showNotification: true, autoSilenceMinutes: 1 },
    }),
  },
  {
    id: 'meds-3x',
    icon: '💊',
    title: '3× Daily Routine',
    subtitle: '08:00, 14:00 & 20:00 daily',
    build: () => ({
      label: 'Medication / Vitamins',
      tag: 'health',
      schedule: { type: 'daily', interval: 1, times: ['08:00', '14:00', '20:00'] },
      sound: { id: 'bell', volume: 0.8, fadeInSeconds: 5, loop: true },
    }),
  },
  {
    id: 'biweekly-sync',
    icon: '🗓️',
    title: 'Bi-Weekly Sprint',
    subtitle: 'Every 2 wks · Mon & Wed at 10 AM',
    build: () => ({
      label: 'Bi-Weekly Check-in',
      tag: 'work',
      schedule: { type: 'weekly', interval: 2, daysOfWeek: [1, 3], times: ['10:00'] },
      sound: { id: 'lofi', volume: 0.7, fadeInSeconds: 3, loop: false },
      options: { preAlertMinutes: 10 },
    }),
  },
  {
    id: 'first-monday',
    icon: '📊',
    title: '1st Monday Report',
    subtitle: 'Monthly ordinal weekday · 9:00 AM',
    build: () => ({
      label: 'Monthly Review Report',
      tag: 'work',
      schedule: { type: 'monthly', interval: 1, monthlyMode: 'ordinal', ordinalWeek: 1, ordinalWeekday: 1, times: ['09:00'] },
      sound: { id: 'digital', volume: 0.75, fadeInSeconds: 0, loop: false },
    }),
  },
  {
    id: 'last-day-bills',
    icon: '💳',
    title: 'Month-End Bill Pay',
    subtitle: 'Last day of every month · 6:00 PM',
    build: () => ({
      label: 'Pay Monthly Bills',
      tag: 'bill',
      schedule: { type: 'monthly', interval: 1, monthlyMode: 'days', daysOfMonth: [], includeLastDay: true, times: ['18:00'] },
      sound: { id: 'classic', volume: 0.8, fadeInSeconds: 5, loop: true },
    }),
  },
  {
    id: 'yearly-event',
    icon: '🎂',
    title: 'Yearly Anniversary',
    subtitle: 'Repeats every year on same date',
    build: () => {
      const now = new Date();
      return {
        label: 'Annual Reminder',
        tag: 'habit',
        schedule: {
          type: 'yearly',
          interval: 1,
          yearlyMode: 'date',
          months: [now.getMonth() + 1],
          daysOfMonth: [now.getDate()],
          times: ['09:00'],
        },
        sound: { id: 'harp', volume: 0.8, fadeInSeconds: 5, loop: false },
      };
    },
  },
];
