/**
 * Web Audio API synthesized alarm sound engine.
 * Works 100% offline with zero external audio assets.
 * Features 16 built-in synthesized alarm tones (including Hen Hooter / Rooster Crow)
 * plus custom uploaded audio blobs from IndexedDB.
 */

export const BUILTIN_SOUNDS = [
  { id: 'sunrise',  icon: '🌅', name: 'Sunrise Bell',    desc: 'Warm ascending chime' },
  { id: 'rooster',  icon: '🐓', name: 'Hen Hooter',      desc: 'Rooster cock-a-doodle-doo crow' },
  { id: 'chime',    icon: '🔔', name: 'Crystal Chime',   desc: 'Soft glassy ding' },
  { id: 'digital',  icon: '📟', name: 'Digital Pulse',   desc: 'Modern crisp double-beep' },
  { id: 'classic',  icon: '⏰', name: 'Classic Ring',    desc: 'Vintage twin-bell ring' },
  { id: 'marimba',  icon: '🎵', name: 'Sunny Marimba',   desc: 'Bouncy wooden melody' },
  { id: 'radar',    icon: '📡', name: 'Sonar Radar',     desc: 'Sharp rhythmic wake ping' },
  { id: 'lofi',     icon: '☁️', name: 'Ambient Chord',   desc: 'Lush dreamy synth pad' },
  { id: 'harp',     icon: '🎶', name: 'Gentle Harp',     desc: 'Calming arpeggio notes' },
  { id: 'bell',     icon: '🧘', name: 'Zen Bowl',        desc: 'Resonant meditation gong' },
  { id: 'musicbox', icon: '✨', name: 'Music Box',       desc: 'Delicate sparkling chime' },
  { id: 'cuckoo',   icon: '🐦', name: 'Cuckoo Clock',    desc: 'Playful two-tone call' },
  { id: 'arcade',   icon: '🕹️', name: 'Retro 8-Bit',     desc: 'Cheerful pixel wake-up' },
  { id: 'train',    icon: '🚂', name: 'Express Horn',    desc: 'Dual-chord brass hooter' },
  { id: 'foghorn',  icon: '🚢', name: 'Ship Foghorn',    desc: 'Deep booming bass horn' },
  { id: 'siren',    icon: '🚨', name: 'Urgent Wake',     desc: 'High-energy rising alarm' },
];

export function getSoundMeta(id) {
  return BUILTIN_SOUNDS.find((s) => s.id === id) || BUILTIN_SOUNDS[0];
}

let audioCtx = null;
let masterGain = null;
let loopTimer = null;
let customAudioEl = null;
let customObjectUrl = null;
let noiseBuffer = null;
let playing = false;

function getCtx() {
  if (!audioCtx || audioCtx.state === 'closed') {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = new AudioCtx();
    noiseBuffer = null;
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getNoiseBuffer(ctx) {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) return noiseBuffer;
  const len = Math.floor(ctx.sampleRate * 1.2);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  noiseBuffer = buf;
  return buf;
}

function playTone(ctx, dest, freq, startOffset, duration, type = 'sine', gainPeak = 0.25, freqEnd = null) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (freqEnd !== null) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + duration);
  }
  g.gain.setValueAtTime(0.0001, now);
  g.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.03, duration * 0.15));
  g.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(g);
  g.connect(dest);
  osc.start(now);
  osc.stop(now + duration + 0.05);
}

/**
 * Formant-filtered expressive vocal syllable (used for Hen Hooter / Rooster Crow).
 */
function playCrowSyllable(ctx, dest, startOffset, duration, freqCurve, formantFreq, gainPeak = 0.3, vibratoRate = 28, vibratoDepth = 22) {
  const now = ctx.currentTime + startOffset;

  const osc1 = ctx.createOscillator();
  osc1.type = 'sawtooth';
  const osc2 = ctx.createOscillator();
  osc2.type = 'triangle';

  // Pitch contour
  freqCurve.forEach(([ratio, f], i) => {
    const t = now + ratio * duration;
    if (i === 0) {
      osc1.frequency.setValueAtTime(f, t);
      osc2.frequency.setValueAtTime(f * 1.012, t);
    } else {
      osc1.frequency.exponentialRampToValueAtTime(Math.max(60, f), t);
      osc2.frequency.exponentialRampToValueAtTime(Math.max(60, f * 1.012), t);
    }
  });

  // Subtle vocal flutter / rasp LFO
  const lfo = ctx.createOscillator();
  const lfoGain = ctx.createGain();
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(vibratoRate, now);
  lfoGain.gain.setValueAtTime(vibratoDepth, now);
  lfo.connect(lfoGain);
  lfoGain.connect(osc1.frequency);
  lfoGain.connect(osc2.frequency);

  // Breath noise for natural rooster raspiness
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);
  const noiseFilter = ctx.createBiquadFilter();
  noiseFilter.type = 'bandpass';
  noiseFilter.frequency.setValueAtTime(formantFreq * 1.25, now);
  noiseFilter.Q.setValueAtTime(4.0, now);
  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(0.055, now);

  // Formant bandpass filter emulating rooster syrinx resonance
  const formant = ctx.createBiquadFilter();
  formant.type = 'bandpass';
  formant.frequency.setValueAtTime(formantFreq, now);
  formant.Q.setValueAtTime(2.6, now);

  const env = ctx.createGain();
  env.gain.setValueAtTime(0.0001, now);
  env.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.025, duration * 0.12));
  env.gain.setValueAtTime(gainPeak * 0.92, now + duration * 0.72);
  env.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  const osc2Gain = ctx.createGain();
  osc2Gain.gain.setValueAtTime(0.45, now);

  osc1.connect(formant);
  osc2.connect(osc2Gain);
  osc2Gain.connect(formant);
  noise.connect(noiseFilter);
  noiseFilter.connect(noiseGain);
  noiseGain.connect(env);
  formant.connect(env);
  env.connect(dest);

  osc1.start(now);
  osc2.start(now);
  lfo.start(now);
  noise.start(now);

  const stopAt = now + duration + 0.04;
  osc1.stop(stopAt);
  osc2.stop(stopAt);
  lfo.stop(stopAt);
  noise.stop(stopAt);
}

const SOUND_PATTERNS = {
  sunrise: {
    cycleMs: 2600,
    play(ctx, dest) {
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((f, i) => {
        playTone(ctx, dest, f, i * 0.28, 1.15, 'sine', 0.22);
        playTone(ctx, dest, f * 2, i * 0.28, 0.55, 'triangle', 0.06);
      });
    },
  },

  // Classic Hen Hooter / Rooster Crow ("Cock-a-doodle-doooo!")
  rooster: {
    cycleMs: 2500,
    play(ctx, dest) {
      // 1. "Cock-" short rising call
      playCrowSyllable(ctx, dest, 0.00, 0.16, [[0, 490], [0.5, 860], [1, 780]], 1150, 0.42, 32, 18);
      // 2. "-a-" quick lift
      playCrowSyllable(ctx, dest, 0.19, 0.13, [[0, 680], [0.6, 1080], [1, 960]], 1350, 0.44, 34, 20);
      // 3. "-doo-dle-" bright peak
      playCrowSyllable(ctx, dest, 0.35, 0.26, [[0, 920], [0.35, 1480], [0.7, 1340], [1, 1040]], 1550, 0.5, 30, 26);
      // 4. "-dooooooo!" long proud crow falling slightly with flutter
      playCrowSyllable(ctx, dest, 0.64, 1.12, [[0, 1180], [0.18, 1490], [0.55, 1410], [0.85, 1160], [1, 740]], 1480, 0.54, 26, 30);
    },
  },

  chime: {
    cycleMs: 2200,
    play(ctx, dest) {
      playTone(ctx, dest, 1174.66, 0, 1.4, 'sine', 0.24);
      playTone(ctx, dest, 1760, 0.02, 0.9, 'sine', 0.1);
      playTone(ctx, dest, 880, 0.45, 1.3, 'sine', 0.16);
    },
  },

  digital: {
    cycleMs: 1400,
    play(ctx, dest) {
      playTone(ctx, dest, 1320, 0, 0.12, 'square', 0.11);
      playTone(ctx, dest, 1320, 0.18, 0.12, 'square', 0.11);
      playTone(ctx, dest, 1760, 0.42, 0.12, 'square', 0.12);
      playTone(ctx, dest, 1760, 0.60, 0.12, 'square', 0.12);
    },
  },

  classic: {
    cycleMs: 1800,
    play(ctx, dest) {
      for (let i = 0; i < 8; i++) {
        playTone(ctx, dest, i % 2 === 0 ? 1550 : 1280, i * 0.08, 0.075, 'triangle', 0.26);
      }
      playTone(ctx, dest, 3100, 0, 0.65, 'sine', 0.05);
    },
  },

  marimba: {
    cycleMs: 2000,
    play(ctx, dest) {
      const seq = [
        [523.25, 0.00], [659.25, 0.16], [783.99, 0.32],
        [659.25, 0.48], [1046.5, 0.68], [783.99, 0.92],
      ];
      seq.forEach(([f, t]) => {
        playTone(ctx, dest, f, t, 0.28, 'sine', 0.28);
        playTone(ctx, dest, f * 3.98, t, 0.08, 'triangle', 0.05);
      });
    },
  },

  radar: {
    cycleMs: 1700,
    play(ctx, dest) {
      [0, 0.22, 0.44].forEach((t) => {
        playTone(ctx, dest, 1980, t, 0.12, 'sine', 0.22);
        playTone(ctx, dest, 990, t, 0.12, 'triangle', 0.08);
      });
      playTone(ctx, dest, 2350, 0.85, 0.36, 'sine', 0.18);
    },
  },

  lofi: {
    cycleMs: 3200,
    play(ctx, dest) {
      const chord = [261.63, 329.63, 392.0, 493.88, 587.33];
      chord.forEach((f, i) => {
        playTone(ctx, dest, f, i * 0.06, 2.4, 'triangle', 0.1);
      });
    },
  },

  harp: {
    cycleMs: 2400,
    play(ctx, dest) {
      const notes = [392.0, 493.88, 587.33, 783.99, 987.77, 1174.66];
      notes.forEach((f, i) => {
        playTone(ctx, dest, f, i * 0.16, 0.9, 'sine', 0.18);
      });
    },
  },

  bell: {
    cycleMs: 3600,
    play(ctx, dest) {
      playTone(ctx, dest, 220, 0, 3.2, 'sine', 0.28);
      playTone(ctx, dest, 441.5, 0, 2.5, 'sine', 0.14);
      playTone(ctx, dest, 665, 0, 1.8, 'sine', 0.08);
    },
  },

  musicbox: {
    cycleMs: 2500,
    play(ctx, dest) {
      const seq = [
        [1046.5, 0.00], [1318.5, 0.24], [1567.98, 0.48],
        [1396.91, 0.72], [1174.66, 0.96], [1046.5, 1.24],
      ];
      seq.forEach(([f, t]) => {
        playTone(ctx, dest, f, t, 0.85, 'sine', 0.16);
        playTone(ctx, dest, f * 2, t, 0.25, 'sine', 0.05);
      });
    },
  },

  cuckoo: {
    cycleMs: 2100,
    play(ctx, dest) {
      // Classic "Cuck-oo! Cuck-oo!"
      playTone(ctx, dest, 880, 0.00, 0.20, 'sine', 0.28, 860);
      playTone(ctx, dest, 698.46, 0.24, 0.34, 'sine', 0.30, 680);
      playTone(ctx, dest, 880, 0.88, 0.20, 'sine', 0.28, 860);
      playTone(ctx, dest, 698.46, 1.12, 0.36, 'sine', 0.30, 680);
    },
  },

  arcade: {
    cycleMs: 1850,
    play(ctx, dest) {
      const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5];
      notes.forEach((f, i) => {
        playTone(ctx, dest, f, i * 0.13, 0.11, 'square', 0.10);
      });
    },
  },

  train: {
    cycleMs: 2400,
    play(ctx, dest) {
      // Dual-chord express hooter: short-short-long
      const playHorn = (offset, dur) => {
        playTone(ctx, dest, 277.18, offset, dur, 'sawtooth', 0.14);
        playTone(ctx, dest, 349.23, offset, dur, 'sawtooth', 0.12);
        playTone(ctx, dest, 415.30, offset, dur, 'triangle', 0.10);
      };
      playHorn(0.0, 0.28);
      playHorn(0.38, 0.28);
      playHorn(0.80, 0.92);
    },
  },

  foghorn: {
    cycleMs: 3000,
    play(ctx, dest) {
      playTone(ctx, dest, 82.41, 0, 1.9, 'sawtooth', 0.24, 78);
      playTone(ctx, dest, 123.47, 0, 1.9, 'triangle', 0.16, 118);
      playTone(ctx, dest, 164.81, 0, 1.5, 'sine', 0.14);
    },
  },

  siren: {
    cycleMs: 1300,
    play(ctx, dest) {
      playTone(ctx, dest, 680, 0, 0.48, 'sawtooth', 0.16, 1380);
      playTone(ctx, dest, 1380, 0.5, 0.48, 'sawtooth', 0.16, 680);
    },
  },
};

export function stopAlarmSound() {
  playing = false;
  if (loopTimer) {
    clearInterval(loopTimer);
    clearTimeout(loopTimer);
    loopTimer = null;
  }
  if (masterGain && audioCtx) {
    try {
      const now = audioCtx.currentTime;
      masterGain.gain.cancelScheduledValues(now);
      masterGain.gain.setValueAtTime(Math.max(0.0001, masterGain.gain.value), now);
      masterGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
    } catch { /* ignore */ }
  }
  if (customAudioEl) {
    try {
      customAudioEl.pause();
      customAudioEl.currentTime = 0;
    } catch { /* ignore */ }
    customAudioEl = null;
  }
  if (customObjectUrl) {
    try { URL.revokeObjectURL(customObjectUrl); } catch { /* ignore */ }
    customObjectUrl = null;
  }
}

export async function playAlarmSound({
  soundId = 'sunrise',
  customBlob = null,
  volume = 0.8,
  fadeInSeconds = 0,
  loop = true,
} = {}) {
  stopAlarmSound();
  playing = true;
  const targetVol = Math.max(0, Math.min(1, Number(volume)));

  if (soundId === 'custom' && customBlob) {
    try {
      customObjectUrl = URL.createObjectURL(customBlob);
      const el = new Audio(customObjectUrl);
      customAudioEl = el;
      el.loop = loop;
      el.volume = fadeInSeconds > 0 ? 0.05 : targetVol;
      await el.play();
      if (fadeInSeconds > 0) {
        const steps = 20;
        const stepMs = (fadeInSeconds * 1000) / steps;
        let step = 0;
        loopTimer = setInterval(() => {
          if (!playing || !customAudioEl) {
            clearInterval(loopTimer);
            return;
          }
          step++;
          customAudioEl.volume = Math.min(targetVol, 0.05 + ((targetVol - 0.05) * step) / steps);
          if (step >= steps) clearInterval(loopTimer);
        }, stepMs);
      }
      return;
    } catch {
      soundId = 'sunrise';
    }
  }

  const ctx = getCtx();
  masterGain = ctx.createGain();
  masterGain.connect(ctx.destination);

  const now = ctx.currentTime;
  if (fadeInSeconds > 0) {
    masterGain.gain.setValueAtTime(0.02, now);
    masterGain.gain.linearRampToValueAtTime(Math.max(0.02, targetVol), now + fadeInSeconds);
  } else {
    masterGain.gain.setValueAtTime(Math.max(0.01, targetVol), now);
  }

  const pattern = SOUND_PATTERNS[soundId] || SOUND_PATTERNS.sunrise;
  pattern.play(ctx, masterGain);

  if (loop) {
    loopTimer = setInterval(() => {
      if (!playing) return;
      pattern.play(ctx, masterGain);
    }, pattern.cycleMs);
  } else {
    loopTimer = setTimeout(() => {
      playing = false;
    }, pattern.cycleMs + 400);
  }
}

export function playTimerDoneChime(soundId = 'chime', volume = 0.75) {
  return playAlarmSound({ soundId, volume, fadeInSeconds: 0, loop: false });
}
