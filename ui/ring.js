import { pad2 } from '../shared/schedule-engine.js';
import { getActiveRing, getSettings } from '../shared/storage.js';

let ringState = null;
let settings = { hour12: true, theme: 'dark', accent: 'indigo' };
let mathAnswer = null;
let targetPhrase = '';
let holdComplete = false;

function updateClock() {
  const now = new Date();
  const h = now.getHours();
  const m = now.getMinutes();
  const s = now.getSeconds();
  const el = document.getElementById('ring-clock');
  if (!el) return;
  if (settings.hour12) {
    el.textContent = `${h % 12 || 12}:${pad2(m)}:${pad2(s)} ${h >= 12 ? 'PM' : 'AM'}`;
  } else {
    el.textContent = `${pad2(h)}:${pad2(m)}:${pad2(s)}`;
  }
}

function generateMathProblem(diff = 'easy') {
  const rand = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
  if (diff === 'hard') {
    const a = rand(12, 35);
    const b = rand(6, 15);
    const c = rand(15, 60);
    mathAnswer = a * b - c;
    return `(${a} × ${b}) − ${c}`;
  }
  if (diff === 'medium') {
    const a = rand(18, 89);
    const b = rand(14, 79);
    const c = rand(4, 19);
    mathAnswer = a + b - c;
    return `${a} + ${b} − ${c}`;
  }
  const a = rand(6, 29);
  const b = rand(4, 24);
  mathAnswer = a + b;
  return `${a} + ${b}`;
}

function renderChallenge() {
  const area = document.getElementById('challenge-area');
  const dismissBtn = document.getElementById('btn-dismiss');
  const type = ringState?.challenge?.type || 'none';
  area.innerHTML = '';

  if (type === 'none') {
    dismissBtn.classList.remove('hidden');
    return;
  }

  if (type === 'math') {
    const expr = generateMathProblem(ringState.challenge.difficulty || 'easy');
    area.innerHTML = `
      <div class="challenge-box">
        <div class="field-label" style="justify-content:center;">Solve to dismiss</div>
        <div class="challenge-prompt">${expr} = ?</div>
        <input id="chal-input" class="input" type="number" placeholder="Enter answer..." autofocus style="text-align:center;font-size:16px;font-weight:700;">
        <div id="chal-err" class="challenge-err"></div>
      </div>
    `;
    area.querySelector('#chal-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') dismissBtn.click();
    });
    return;
  }

  if (type === 'phrase') {
    targetPhrase = (ringState.challenge.phrase || 'I am awake and ready').trim();
    area.innerHTML = `
      <div class="challenge-box">
        <div class="field-label" style="justify-content:center;">Type this phrase exactly</div>
        <div class="challenge-prompt" style="font-size:14px;">"${targetPhrase}"</div>
        <input id="chal-input" class="input" type="text" placeholder="Type phrase here..." autofocus autocomplete="off" style="text-align:center;">
        <div id="chal-err" class="challenge-err"></div>
      </div>
    `;
    area.querySelector('#chal-input')?.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') dismissBtn.click();
    });
    return;
  }

  if (type === 'hold') {
    const holdSec = Math.max(2, Number(ringState.challenge.holdSeconds) || 3);
    dismissBtn.classList.add('hidden');
    area.innerHTML = `
      <div class="challenge-box" style="text-align:center;">
        <div class="field-label" style="justify-content:center;margin-bottom:8px;">Hold for ${holdSec} seconds to dismiss</div>
        <button id="hold-btn" class="hold-btn" type="button">
          <span class="hold-fill" id="hold-fill"></span>
          <span class="hold-label" id="hold-label">Press &amp; Hold to Dismiss</span>
        </button>
      </div>
    `;
    const btn = area.querySelector('#hold-btn');
    const fill = area.querySelector('#hold-fill');
    const lbl = area.querySelector('#hold-label');
    let raf = null;
    let start = 0;

    const cancel = () => {
      if (holdComplete) return;
      cancelAnimationFrame(raf);
      fill.style.width = '0%';
      lbl.textContent = 'Press & Hold to Dismiss';
    };

    const tick = () => {
      const pct = Math.min(100, ((performance.now() - start) / (holdSec * 1000)) * 100);
      fill.style.width = `${pct}%`;
      if (pct >= 100) {
        holdComplete = true;
        lbl.textContent = 'Dismissed!';
        doDismiss();
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    const begin = (e) => {
      e.preventDefault();
      if (holdComplete) return;
      start = performance.now();
      lbl.textContent = 'Keep holding...';
      raf = requestAnimationFrame(tick);
    };

    btn.addEventListener('pointerdown', begin);
    btn.addEventListener('pointerup', cancel);
    btn.addEventListener('pointerleave', cancel);
    btn.addEventListener('pointercancel', cancel);
  }
}

function sendMsg(msg) {
  return new Promise((resolve) => {
    if (typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
      chrome.runtime.sendMessage(msg, () => resolve());
    } else {
      resolve();
    }
  });
}

async function doDismiss() {
  await sendMsg({ type: 'DISMISS_RING', alarmId: ringState?.alarmId });
  window.close();
}

async function doSnooze(minutes) {
  await sendMsg({ type: 'SNOOZE_RING', alarmId: ringState?.alarmId, minutes });
  window.close();
}

function tryDismiss() {
  const type = ringState?.challenge?.type || 'none';
  if (type === 'math') {
    const val = Number(document.getElementById('chal-input')?.value);
    if (val !== mathAnswer) {
      document.getElementById('chal-err').textContent = 'Incorrect answer — try again!';
      return;
    }
  } else if (type === 'phrase') {
    const val = (document.getElementById('chal-input')?.value || '').trim().toLowerCase();
    if (val !== targetPhrase.toLowerCase()) {
      document.getElementById('chal-err').textContent = 'Phrase does not match yet.';
      return;
    }
  }
  doDismiss();
}

async function init() {
  [settings, ringState] = await Promise.all([getSettings(), getActiveRing()]);
  document.documentElement.dataset.theme = settings.theme || 'dark';
  document.documentElement.dataset.accent = settings.accent || 'indigo';

  updateClock();
  setInterval(updateClock, 250);

  if (!ringState) {
    document.getElementById('ring-label').textContent = 'No Active Alarm';
    document.getElementById('snooze-section').classList.add('hidden');
    document.getElementById('btn-dismiss').textContent = 'Close Window';
    document.getElementById('btn-dismiss').addEventListener('click', () => window.close());
    return;
  }

  document.getElementById('ring-label').textContent = ringState.label || 'Alarm';
  if (ringState.note) {
    const nEl = document.getElementById('ring-note');
    nEl.textContent = ringState.note;
    nEl.classList.remove('hidden');
  }
  document.getElementById('ring-schedule').textContent = ringState.scheduleSummary || '';

  const snzCfg = ringState.snooze || { enabled: true, minutes: 5, maxCount: 0 };
  const snzCount = ringState.snoozeCount || 0;
  const canSnooze = snzCfg.enabled !== false && (!snzCfg.maxCount || snzCount < snzCfg.maxCount);

  if (!canSnooze) {
    document.getElementById('snooze-section').classList.add('hidden');
  } else {
    const btnSnz = document.getElementById('btn-snooze');
    btnSnz.textContent = `Snooze ${snzCfg.minutes || 5} min`;
    btnSnz.addEventListener('click', () => doSnooze(snzCfg.minutes || 5));
    document.querySelectorAll('[data-snz]').forEach((b) => {
      b.addEventListener('click', () => doSnooze(Number(b.dataset.snz)));
    });
    if (snzCfg.maxCount > 0) {
      document.getElementById('snooze-left').textContent = `${snzCfg.maxCount - snzCount} snooze(s) remaining`;
    }
  }

  document.getElementById('btn-dismiss').addEventListener('click', tryDismiss);
  renderChallenge();
}

init();
