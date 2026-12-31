/**
 * Storage wrapper for chrome.storage.local + IndexedDB for custom audio files.
 */

const STORAGE_KEYS = {
  alarms: 'cf_alarms',
  settings: 'cf_settings',
  worldClocks: 'cf_world_clocks',
  timers: 'cf_timers',
  history: 'cf_history',
  activeRing: 'cf_active_ring',
};

export const DEFAULT_SETTINGS = {
  theme: 'dark', // dark | oled | light
  accent: 'indigo', // indigo | cyan | emerald | amber | rose
  hour12: true,
  showSeconds: true,
  clockStyle: 'both', // both | digital | analog
  clockTimezone: 'local', // 'local' (browser default) or IANA timezone string
  muteAll: false,
  defaultSound: 'sunrise',
  defaultSnoozeMinutes: 5,
  showBadgeCount: true,
};

export const DEFAULT_WORLD_CLOCKS = [
  'America/New_York',
  'Europe/London',
  'Asia/Tokyo',
];

function hasChromeStorage() {
  return typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local;
}

async function getRaw(key, fallback) {
  if (!hasChromeStorage()) {
    try {
      const val = localStorage.getItem(key);
      return val ? JSON.parse(val) : fallback;
    } catch {
      return fallback;
    }
  }
  const res = await chrome.storage.local.get(key);
  return res[key] !== undefined ? res[key] : fallback;
}

async function setRaw(key, value) {
  if (!hasChromeStorage()) {
    localStorage.setItem(key, JSON.stringify(value));
    return;
  }
  await chrome.storage.local.set({ [key]: value });
}

export async function getAlarms() {
  const list = await getRaw(STORAGE_KEYS.alarms, []);
  return Array.isArray(list) ? list : [];
}

export async function saveAlarms(alarms) {
  await setRaw(STORAGE_KEYS.alarms, alarms);
}

export async function getSettings() {
  const s = await getRaw(STORAGE_KEYS.settings, {});
  return { ...DEFAULT_SETTINGS, ...(s || {}) };
}

export async function saveSettings(settings) {
  await setRaw(STORAGE_KEYS.settings, { ...DEFAULT_SETTINGS, ...settings });
}

export async function getWorldClocks() {
  const list = await getRaw(STORAGE_KEYS.worldClocks, DEFAULT_WORLD_CLOCKS);
  return Array.isArray(list) ? list : DEFAULT_WORLD_CLOCKS;
}

export async function saveWorldClocks(list) {
  await setRaw(STORAGE_KEYS.worldClocks, list);
}

export async function getTimers() {
  const list = await getRaw(STORAGE_KEYS.timers, []);
  return Array.isArray(list) ? list : [];
}

export async function saveTimers(list) {
  await setRaw(STORAGE_KEYS.timers, list);
}

export async function getHistory() {
  const list = await getRaw(STORAGE_KEYS.history, []);
  return Array.isArray(list) ? list : [];
}

export async function pushHistory(entry) {
  const list = await getHistory();
  list.unshift({
    id: `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    ...entry,
  });
  await setRaw(STORAGE_KEYS.history, list.slice(0, 100));
}

export async function clearHistory() {
  await setRaw(STORAGE_KEYS.history, []);
}

export async function getActiveRing() {
  return getRaw(STORAGE_KEYS.activeRing, null);
}

export async function setActiveRing(ringState) {
  await setRaw(STORAGE_KEYS.activeRing, ringState);
}

// ── IndexedDB for custom audio files ────────────────────────────────────────
const DB_NAME = 'chronoflow_audio_db';
const STORE_NAME = 'custom_sounds';

function openAudioDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveCustomAudio(id, name, blob) {
  const db = await openAudioDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put({ id, name, blob, savedAt: Date.now() });
    tx.oncomplete = () => resolve({ id, name });
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCustomAudio(id) {
  if (!id) return null;
  try {
    const db = await openAudioDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function listCustomAudios() {
  try {
    const db = await openAudioDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result || []).map(({ id, name, savedAt }) => ({ id, name, savedAt })));
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function deleteCustomAudio(id) {
  try {
    const db = await openAudioDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch { /* ignore */ }
}

export { STORAGE_KEYS };
