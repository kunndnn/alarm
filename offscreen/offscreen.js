import { playAlarmSound, stopAlarmSound } from '../shared/sounds.js';
import { getCustomAudio } from '../shared/storage.js';

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== 'offscreen') return;

  if (msg.type === 'PLAY_SOUND') {
    (async () => {
      let customBlob = null;
      if (msg.sound?.id === 'custom' && msg.sound?.customAudioId) {
        const record = await getCustomAudio(msg.sound.customAudioId);
        if (record?.blob) customBlob = record.blob;
      }
      await playAlarmSound({
        soundId: msg.sound?.id || 'sunrise',
        customBlob,
        volume: msg.sound?.volume ?? 0.8,
        fadeInSeconds: msg.sound?.fadeInSeconds ?? 0,
        loop: msg.sound?.loop !== false,
      });
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'STOP_SOUND') {
    stopAlarmSound();
    sendResponse({ ok: true });
  }
});
