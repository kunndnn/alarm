import { computeNextOccurrence, describeAlarm } from '../shared/schedule-engine.js';
import {
  getAlarms,
  saveAlarms,
  getSettings,
  getTimers,
  saveTimers,
  pushHistory,
  getActiveRing,
  setActiveRing,
} from '../shared/storage.js';

const OFFSCREEN_PATH = 'offscreen/offscreen.html';
let ringWindowId = null;

// ── Offscreen Document Management (MV3 Audio) ───────────────────────────────
async function ensureOffscreen() {
  try {
    const existing = await chrome.offscreen.hasDocument?.();
    if (existing) return;
    await chrome.offscreen.createDocument({
      url: OFFSCREEN_PATH,
      reasons: ['AUDIO_PLAYBACK'],
      justification: 'Play alarm and timer audio alerts reliably in the background.',
    });
  } catch (err) {
    // Document may already exist
    if (!String(err?.message || '').includes('single offscreen')) {
      console.warn('Offscreen creation note:', err);
    }
  }
}

async function startOffscreenSound(sound) {
  await ensureOffscreen();
  try {
    await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'PLAY_SOUND',
      sound,
    });
  } catch (err) {
    console.warn('Failed to start offscreen sound:', err);
  }
}

async function stopOffscreenSound() {
  try {
    const exists = await chrome.offscreen.hasDocument?.();
    if (!exists) return;
    await chrome.runtime.sendMessage({
      target: 'offscreen',
      type: 'STOP_SOUND',
    });
  } catch { /* ignore */ }
}

// ── Badge & Alarm Synchronization ───────────────────────────────────────────
async function updateBadge(alarms, settings, activeRing) {
  try {
    if (activeRing) {
      await chrome.action.setBadgeText({ text: '!' });
      await chrome.action.setBadgeBackgroundColor({ color: '#f43f5e' });
      return;
    }
    if (!settings.showBadgeCount) {
      await chrome.action.setBadgeText({ text: '' });
      return;
    }
    if (settings.muteAll) {
      await chrome.action.setBadgeText({ text: 'M' });
      await chrome.action.setBadgeBackgroundColor({ color: '#64748b' });
      return;
    }
    const activeCount = alarms.filter((a) => a.enabled).length;
    await chrome.action.setBadgeText({ text: activeCount > 0 ? String(activeCount) : '' });
    await chrome.action.setBadgeBackgroundColor({ color: '#6366f1' });
  } catch { /* ignore */ }
}

async function syncAllAlarms() {
  const [alarms, settings, activeRing] = await Promise.all([
    getAlarms(),
    getSettings(),
    getActiveRing(),
  ]);

  // Clear existing alm:* and pre:* chrome alarms
  const existing = await chrome.alarms.getAll();
  for (const ca of existing) {
    if (ca.name.startsWith('alm:') || ca.name.startsWith('pre:')) {
      await chrome.alarms.clear(ca.name);
    }
  }

  const now = Date.now();
  for (const alarm of alarms) {
    if (!alarm.enabled) continue;
    const isSnoozed = alarm.snoozedUntil && alarm.snoozedUntil > now;
    const nextMs = isSnoozed
      ? alarm.snoozedUntil
      : computeNextOccurrence(alarm, now);
    if (!nextMs) continue;

    await chrome.alarms.create(`alm:${alarm.id}`, { when: nextMs });

    const preMin = Number(alarm.options?.preAlertMinutes) || 0;
    if (!isSnoozed && preMin > 0) {
      const preMs = nextMs - preMin * 60000;
      if (preMs > now + 5000) {
        await chrome.alarms.create(`pre:${alarm.id}`, { when: preMs });
      }
    }
  }

  // Ensure watchdog exists
  const hasWatchdog = existing.some((a) => a.name === 'sys:watchdog');
  if (!hasWatchdog) {
    await chrome.alarms.create('sys:watchdog', { periodInMinutes: 15 });
  }

  await updateBadge(alarms, settings, activeRing);
}

async function syncAllTimers() {
  const timers = await getTimers();
  const existing = await chrome.alarms.getAll();
  for (const ca of existing) {
    if (ca.name.startsWith('tmr:')) {
      await chrome.alarms.clear(ca.name);
    }
  }
  const now = Date.now();
  for (const t of timers) {
    if (t.status === 'running' && t.endMs > now) {
      await chrome.alarms.create(`tmr:${t.id}`, { when: t.endMs });
    }
  }
}

// ── Ringing Window Management ───────────────────────────────────────────────
async function openRingWindow() {
  const url = chrome.runtime.getURL('ui/ring.html');
  try {
    if (ringWindowId !== null) {
      try {
        const win = await chrome.windows.get(ringWindowId);
        if (win) {
          await chrome.windows.update(ringWindowId, { focused: true });
          return;
        }
      } catch {
        ringWindowId = null;
      }
    }
    const win = await chrome.windows.create({
      url,
      type: 'popup',
      width: 460,
      height: 600,
      focused: true,
    });
    ringWindowId = win?.id ?? null;
  } catch {
    await chrome.tabs.create({ url, active: true });
  }
}

chrome.windows.onRemoved.addListener((winId) => {
  if (winId === ringWindowId) ringWindowId = null;
});

// ── Triggering Alarm ────────────────────────────────────────────────────────
async function triggerAlarm(alarm, { isTest = false } = {}) {
  const settings = await getSettings();
  const now = Date.now();

  const ringState = {
    alarmId: alarm.id,
    label: alarm.label || 'Alarm',
    note: alarm.note || '',
    tag: alarm.tag || 'wake',
    startedAt: now,
    isTest,
    sound: alarm.sound,
    snooze: alarm.snooze,
    challenge: alarm.challenge,
    snoozeCount: alarm.snoozeCount || 0,
    scheduleSummary: describeAlarm(alarm, settings.hour12),
  };

  if (!isTest) {
    await pushHistory({
      alarmId: alarm.id,
      label: alarm.label || 'Alarm',
      event: settings.muteAll ? 'muted' : 'fired',
      detail: ringState.scheduleSummary,
    });
  }

  if (settings.muteAll && !isTest) {
    return;
  }

  await setActiveRing(ringState);
  await updateBadge(await getAlarms(), settings, ringState);

  const shouldPlaySound = !alarm.sound?.silent;
  if (shouldPlaySound) {
    await startOffscreenSound(alarm.sound || { id: 'sunrise', volume: 0.8, loop: true });
  }

  const autoSilenceMin = Number(alarm.options?.autoSilenceMinutes) || 0;
  if (autoSilenceMin > 0) {
    await chrome.alarms.create(`sil:${alarm.id}`, { when: now + autoSilenceMin * 60000 });
  }

  if (alarm.options?.showNotification !== false) {
    const canSnooze = alarm.snooze?.enabled !== false
      && (!alarm.snooze?.maxCount || (alarm.snoozeCount || 0) < alarm.snooze.maxCount);
    const buttons = [];
    if (canSnooze) {
      buttons.push({ title: `Snooze ${alarm.snooze?.minutes || 5}m` });
    }
    buttons.push({ title: 'Dismiss' });

    try {
      await chrome.notifications.create(`notif:${alarm.id}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: `⏰ ${alarm.label || 'Alarm'}`,
        message: alarm.note || ringState.scheduleSummary,
        priority: 2,
        requireInteraction: true,
        buttons,
      });
    } catch { /* ignore */ }
  }

  if (alarm.options?.openRingingWindow !== false || isTest) {
    await openRingWindow();
  }
}

async function handleAlarmFired(alarmId) {
  const alarms = await getAlarms();
  const idx = alarms.findIndex((a) => a.id === alarmId);
  if (idx === -1) return;

  const alarm = alarms[idx];
  if (!alarm.enabled) return;

  const wasSnoozed = Boolean(alarm.snoozedUntil);
  alarm.snoozedUntil = null;
  alarm.lastFiredAt = Date.now();
  if (!wasSnoozed) {
    alarm.firedCount = (alarm.firedCount || 0) + 1;
    alarm.snoozeCount = 0;
  }

  const nextMs = computeNextOccurrence(alarm, Date.now());
  if (!nextMs) {
    if (alarm.options?.autoDeleteAfterFire) {
      alarms.splice(idx, 1);
    } else {
      alarm.enabled = false;
    }
  }

  await saveAlarms(alarms);
  await triggerAlarm(alarm, { isTest: false });
  await syncAllAlarms();
}

async function handleDismissRing(alarmId) {
  await stopOffscreenSound();
  const activeRing = await getActiveRing();
  const targetId = alarmId || activeRing?.alarmId;
  await setActiveRing(null);
  if (targetId) {
    await chrome.alarms.clear(`sil:${targetId}`);
    try { await chrome.notifications.clear(`notif:${targetId}`); } catch { /* ignore */ }
    if (!activeRing?.isTest) {
      await pushHistory({
        alarmId: targetId,
        label: activeRing?.label || 'Alarm',
        event: 'dismissed',
        detail: 'Alarm dismissed by user',
      });
    }
  }
  const [alarms, settings] = await Promise.all([getAlarms(), getSettings()]);
  await updateBadge(alarms, settings, null);
}

async function handleSnoozeRing(alarmId, customMinutes) {
  await stopOffscreenSound();
  const activeRing = await getActiveRing();
  const targetId = alarmId || activeRing?.alarmId;
  const minutes = Math.max(1, Number(customMinutes || activeRing?.snooze?.minutes || 5));

  await setActiveRing(null);
  if (targetId) {
    await chrome.alarms.clear(`sil:${targetId}`);
    try { await chrome.notifications.clear(`notif:${targetId}`); } catch { /* ignore */ }

    if (!activeRing?.isTest) {
      const alarms = await getAlarms();
      const alarm = alarms.find((a) => a.id === targetId);
      if (alarm) {
        alarm.enabled = true;
        alarm.snoozeCount = (alarm.snoozeCount || 0) + 1;
        alarm.snoozedUntil = Date.now() + minutes * 60000;
        await saveAlarms(alarms);
        await pushHistory({
          alarmId: alarm.id,
          label: alarm.label || 'Alarm',
          event: 'snoozed',
          detail: `Snoozed for ${minutes} min`,
        });
      }
    }
  }

  await syncAllAlarms();
}

async function handleTimerFired(timerId) {
  const timers = await getTimers();
  const timer = timers.find((t) => t.id === timerId);
  if (!timer || timer.status !== 'running') return;

  timer.status = 'done';
  timer.remainingMs = 0;
  await saveTimers(timers);

  const settings = await getSettings();
  if (!settings.muteAll) {
    await startOffscreenSound({
      id: timer.soundId || 'chime',
      volume: 0.8,
      fadeInSeconds: 0,
      loop: true,
    });
    await chrome.alarms.create(`sil:tmr_${timerId}`, { when: Date.now() + 60000 });
  }

  await pushHistory({
    alarmId: timer.id,
    label: timer.label || 'Timer',
    event: 'timer_done',
    detail: 'Countdown timer completed',
  });

  try {
    await chrome.notifications.create(`notif:tmr_${timerId}`, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/icon128.png'),
      title: `⏳ ${timer.label || 'Timer Complete'}`,
      message: 'Your countdown timer has finished!',
      priority: 2,
      requireInteraction: true,
      buttons: [{ title: 'Stop Sound' }],
    });
  } catch { /* ignore */ }
}

// ── Event Listeners ─────────────────────────────────────────────────────────
chrome.alarms.onAlarm.addListener(async (ca) => {
  if (ca.name === 'sys:watchdog') {
    await syncAllAlarms();
    return;
  }
  if (ca.name.startsWith('alm:')) {
    await handleAlarmFired(ca.name.slice(4));
    return;
  }
  if (ca.name.startsWith('pre:')) {
    const alarmId = ca.name.slice(4);
    const alarms = await getAlarms();
    const alarm = alarms.find((a) => a.id === alarmId);
    if (!alarm || !alarm.enabled) return;
    const settings = await getSettings();
    if (settings.muteAll) return;
    try {
      await chrome.notifications.create(`pre_notif:${alarm.id}`, {
        type: 'basic',
        iconUrl: chrome.runtime.getURL('icons/icon128.png'),
        title: `Upcoming: ${alarm.label || 'Alarm'}`,
        message: `Rings in ${alarm.options?.preAlertMinutes || 5} minutes`,
        priority: 1,
      });
    } catch { /* ignore */ }
    return;
  }
  if (ca.name.startsWith('sil:')) {
    await stopOffscreenSound();
    return;
  }
  if (ca.name.startsWith('tmr:')) {
    await handleTimerFired(ca.name.slice(4));
  }
});

chrome.notifications.onButtonClicked.addListener(async (notifId, btnIdx) => {
  if (notifId.startsWith('notif:tmr_')) {
    await stopOffscreenSound();
    await chrome.notifications.clear(notifId);
    return;
  }
  if (notifId.startsWith('notif:')) {
    const alarmId = notifId.slice(6);
    const activeRing = await getActiveRing();
    const canSnooze = activeRing?.snooze?.enabled !== false
      && (!activeRing?.snooze?.maxCount || (activeRing?.snoozeCount || 0) < activeRing.snooze.maxCount);
    if (canSnooze && btnIdx === 0) {
      await handleSnoozeRing(alarmId);
    } else {
      await handleDismissRing(alarmId);
    }
  }
});

chrome.notifications.onClicked.addListener(async (notifId) => {
  if (notifId.startsWith('notif:tmr_')) {
    await stopOffscreenSound();
    await chrome.notifications.clear(notifId);
    return;
  }
  if (notifId.startsWith('notif:')) {
    await openRingWindow();
  }
});

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target === 'offscreen') return;

  (async () => {
    switch (msg?.type) {
      case 'SYNC_ALARMS':
        await syncAllAlarms();
        sendResponse({ ok: true });
        break;
      case 'SYNC_TIMERS':
        await syncAllTimers();
        sendResponse({ ok: true });
        break;
      case 'STOP_SOUND':
        await stopOffscreenSound();
        sendResponse({ ok: true });
        break;
      case 'DISMISS_RING':
        await handleDismissRing(msg.alarmId);
        sendResponse({ ok: true });
        break;
      case 'SNOOZE_RING':
        await handleSnoozeRing(msg.alarmId, msg.minutes);
        sendResponse({ ok: true });
        break;
      case 'TEST_ALARM':
        if (msg.alarm) {
          await triggerAlarm(msg.alarm, { isTest: true });
        }
        sendResponse({ ok: true });
        break;
      case 'PREVIEW_SOUND':
        await startOffscreenSound(msg.sound);
        sendResponse({ ok: true });
        break;
      default:
        sendResponse({ ok: false });
    }
  })();
  return true;
});

chrome.runtime.onInstalled.addListener(async () => {
  await syncAllAlarms();
  await syncAllTimers();
});

chrome.runtime.onStartup.addListener(async () => {
  await syncAllAlarms();
  await syncAllTimers();
});
