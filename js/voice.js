// Voice, beeps and recordings.
let ctx = null;
let settings = { tts: true, beeps: true, recorded: true, voice: '', rate: 1 };
export function setVoiceSettings(s) { settings = { ...settings, ...(s || {}) }; }
export function voiceSettings() { return settings; }

/** Call from a tap (START) so iOS lets us make sound later. */
export function unlockAudio() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    const o = ctx.createOscillator(), g = ctx.createGain(); g.gain.value = 0.0001;
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + 0.02);
  } catch { /* no audio */ }
  try { if ('speechSynthesis' in window) { const u = new SpeechSynthesisUtterance(' '); u.volume = 0; speechSynthesis.speak(u); } } catch { }
}

export function beep(freq = 880, dur = 0.12, vol = 0.25) {
  if (!settings.beeps || !ctx) return;
  try {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + dur);
    o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + dur + 0.02);
  } catch { }
}

export function voices() {
  if (!('speechSynthesis' in window)) return [];
  return speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang));
}

export function speak(text) {
  if (!settings.tts || !text || !('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = speechSynthesis.getVoices().find(x => x.name === settings.voice);
    if (v) u.voice = v;
    u.rate = +settings.rate || 1;
    speechSynthesis.speak(u);
  } catch { }
}
export function stopSpeaking() { try { speechSynthesis.cancel(); } catch { } }

const clips = new Map();
export function preloadClip(url) {
  if (!url || clips.has(url)) return;
  const a = new Audio(); a.preload = 'auto'; a.src = url; clips.set(url, a);
}
/** Plays a recorded clip when there is one and recordings are on; otherwise speaks the text. */
export function say(text, clipUrl) {
  if (clipUrl && settings.recorded) {
    const a = clips.get(clipUrl) || new Audio(clipUrl);
    try { stopSpeaking(); a.currentTime = 0; const p = a.play(); if (p) p.catch(() => speak(text)); return; } catch { }
  }
  speak(text);
}

// ---------------------------------------------------------------- recording
export function canRecord() { return !!(navigator.mediaDevices && window.MediaRecorder); }
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm'].find(t => MediaRecorder.isTypeSupported?.(t)) || '';
  const rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
  const chunks = [];
  rec.ondataavailable = e => e.data.size && chunks.push(e.data);
  rec.start();
  return {
    stop: () => new Promise(res => {
      rec.onstop = () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' });
        res({ blob, ext: /mp4/.test(blob.type) ? 'm4a' : 'webm' });
      };
      rec.stop();
    }),
  };
}
