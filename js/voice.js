// Voice, beeps and recordings.
let ctx = null;
let settings = { tts: true, beeps: true, recorded: true, voice: '', rate: 1, countIn: 5, nextUp: true, natural: '' };
export function setVoiceSettings(s) { settings = { ...settings, ...(s || {}) }; }
export function voiceSettings() { return settings; }

function audioCtx() { ctx = ctx || new (window.AudioContext || window.webkitAudioContext)(); return ctx; }
/** Call from a tap (START) so iOS lets us make sound later. */
export function unlockAudio() {
  try {
    audioCtx();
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

// ---------------------------------------------------------------- sound effects (synthesised, no files)
export const SFX = [
  ['beep', 'Beep'], ['double', 'Double beep'], ['low', 'Low beep'], ['chirp', 'Rising chirp'],
  ['bell', 'Bell'], ['whistle', 'Whistle'], ['breath', 'Breathing (plays through the rest)'], ['none', 'No sound'],
];
export const DEFAULT_SFX = { ex: { start: 'beep', end: 'low' }, rest: { start: 'breath', end: 'none' } };
function tone(freq, start, dur, vol = 0.28, type = 'sine', toFreq = null) {
  const t = ctx.currentTime + start;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (toFreq) o.frequency.exponentialRampToValueAtTime(toFreq, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + dur + 0.05);
}
let noiseBuf = null;
function noise() {
  if (noiseBuf) return noiseBuf;
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return noiseBuf;
}
function breathOnce(start = 0) {
  // one slow breath: soft inhale (rising), pause, longer exhale (falling)
  const mk = (t0, len, f0, f1, peak) => {
    const t = ctx.currentTime + t0;
    const src = ctx.createBufferSource(); src.buffer = noise();
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 0.9;
    bp.frequency.setValueAtTime(f0, t); bp.frequency.linearRampToValueAtTime(f1, t + len);
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + len * 0.45); g.gain.linearRampToValueAtTime(0.0001, t + len);
    src.connect(bp); bp.connect(g); g.connect(ctx.destination); src.start(t); src.stop(t + len + 0.05);
  };
  mk(start, 1.7, 700, 1300, 0.22);
  mk(start + 2.0, 2.4, 1100, 500, 0.18);
}
let breathTimer = null;
export function stopBreathing() { clearInterval(breathTimer); breathTimer = null; }
/** Plays a sound effect. 'breath' loops until stopBreathing() unless once = true. */
export function sfx(id, once = false) {
  if (!settings.beeps || !ctx || !id || id === 'none') return;
  try {
    switch (id) {
      case 'beep': tone(880, 0, 0.18); break;
      case 'double': tone(880, 0, 0.12); tone(880, 0.17, 0.14); break;
      case 'low': tone(330, 0, 0.45, 0.32, 'triangle'); break;
      case 'chirp': tone(520, 0, 0.28, 0.25, 'sine', 1240); break;
      case 'bell': [1, 2.76, 5.4].forEach((m, i) => tone(660 * m, 0, 1.6 / (i + 1), 0.22 / (i + 1))); break;
      case 'whistle': tone(1900, 0, 0.18, 0.16, 'sine', 2300); tone(2300, 0.22, 0.35, 0.16, 'sine', 1800); break;
      case 'breath': breathOnce(); if (!once) { stopBreathing(); breathTimer = setInterval(breathOnce, 5200); } break;
    }
  } catch { }
}
/** Count-in tick: n seconds left (higher pitch on the last one). */
export function tick(n) { if (settings.beeps && ctx) try { tone(n === 1 ? 1175 : 740, 0, 0.11, 0.22); } catch { } }

/** How natural a voice is likely to sound (same scoring as Omma's Voice): neural / enhanced / Google / online voices first, Australian English preferred. */
export function voiceScore(v) {
  const n = v.name || '', lang = (v.lang || '').replace('_', '-').toLowerCase();
  let s = 0;
  if (/neural|natural|premium|enhanced|wavenet|online|siri/i.test(n)) s += 4;
  if (/google|samsung/i.test(n)) s += 2;
  if (v.localService === false) s += 2;
  if (lang === 'en-au') s += 1.5; else if (lang === 'en-gb' || lang === 'en-us') s += 0.5;
  if (/compact|espeak|robot|novelty|bad news|bells|bubbles|cellos|zarvox|whisper|trinoids|organ|jester|albert|bahh|boing|wobble|superstar|good news/i.test(n)) s -= 6;
  if (v.default) s += 0.25;
  return s;
}
/** English voices, most natural first. */
export function voices() {
  if (!('speechSynthesis' in window)) return [];
  return speechSynthesis.getVoices().filter(v => /^en/i.test(v.lang))
    .sort((a, b) => voiceScore(b) - voiceScore(a) || a.name.localeCompare(b.name));
}
/** The voice to use: the one picked in Settings, else the most natural English voice on the phone. */
function chosenVoice() {
  const all = speechSynthesis.getVoices();
  return all.find(x => x.voiceURI === settings.voice) || all.find(x => x.name === settings.voice) || voices()[0] || null;
}

export function speak(text) {
  if (!settings.tts || !text) return;
  if (naturalOn()) return speakNatural(text);
  phoneSpeak(text);
}
function phoneSpeak(text) {
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    const v = chosenVoice();
    if (v) { u.voice = v; u.lang = v.lang; }   // iOS and Android ignore the voice unless lang matches too
    else u.lang = 'en-AU';
    u.rate = +settings.rate || 1;
    speechSynthesis.speak(u);
  } catch { }
}
export function stopSpeaking() { try { speechSynthesis.cancel(); } catch { } stopNatural(); }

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

// ---------------------------------------------------------------- natural voice (Piper, runs on the phone)
const HF = 'https://huggingface.co/rhasspy/piper-voices/resolve/v1.0.0/';
export const NATURAL_VOICES = [
  { id: 'jenny', name: 'Jenny · British, female', path: 'en/en_GB/jenny_dioco/medium/en_GB-jenny_dioco-medium' },
  { id: 'alan', name: 'Alan · British, male', path: 'en/en_GB/alan/medium/en_GB-alan-medium' },
  { id: 'amy', name: 'Amy · American, female', path: 'en/en_US/amy/medium/en_US-amy-medium' },
  { id: 'ryan', name: 'Ryan · American, male', path: 'en/en_US/ryan/medium/en_US-ryan-medium' },
];
const nv = id => NATURAL_VOICES.find(v => v.id === id);
const nat = { worker: null, id: '', state: 'off', progress: 0, error: '', ready: null, seq: 0, pending: new Map(), lines: new Map(), current: null, listeners: new Set() };
export function naturalState() { return { id: nat.id, state: nat.state, progress: nat.progress, error: nat.error }; }
export function onNaturalChange(fn) { nat.listeners.add(fn); return () => nat.listeners.delete(fn); }
const notify = () => nat.listeners.forEach(fn => { try { fn(naturalState()); } catch { } });
function naturalOn() { return !!settings.natural && nat.state === 'ready' && nat.id === settings.natural; }
export function naturalSupported() { return typeof Worker !== 'undefined' && typeof WebAssembly !== 'undefined' && 'caches' in self; }
/** True if this voice's model is already saved on the phone. */
export async function naturalDownloaded(id) {
  try { return !!(await (await caches.open('tb-voice-models')).match(HF + nv(id).path + '.onnx')); } catch { return false; }
}
/** Download (first time) and start a natural voice. Resolves when it can speak. */
export function loadNatural(id, version = '1') {
  if (nat.id === id && nat.ready) return nat.ready;
  if (nat.worker) { nat.worker.terminate(); nat.pending.forEach(p => p.reject(new Error('voice changed'))); nat.pending.clear(); }
  nat.lines.clear(); nat.id = id; nat.state = 'loading'; nat.progress = 0; nat.error = ''; notify();
  const w = nat.worker = new Worker(`js/tts-worker.js?${version}`);
  nat.ready = new Promise((resolve, reject) => {
    w.onmessage = e => {
      const m = e.data;
      if (m.type === 'progress') { nat.progress = m.total ? m.loaded / m.total : 0; notify(); }
      else if (m.type === 'ready') { nat.state = 'ready'; nat.progress = 1; notify(); resolve(); }
      else if (m.type === 'failed') { nat.state = 'failed'; nat.error = m.message; nat.ready = null; notify(); reject(new Error(m.message)); }
      else if (m.type === 'audio' || m.type === 'error') {
        const p = nat.pending.get(m.id); if (!p) return; nat.pending.delete(m.id);
        if (m.type === 'error') return p.reject(new Error(m.message));
        const c = audioCtx(), buf = c.createBuffer(1, m.pcm.length, m.sampleRate); buf.copyToChannel(m.pcm, 0);
        p.resolve(buf);
      }
    };
    w.onerror = e => { nat.state = 'failed'; nat.error = e.message || 'could not start'; nat.ready = null; notify(); reject(new Error(nat.error)); };
  });
  w.postMessage({ type: 'load', voice: { model: HF + nv(id).path + '.onnx', config: HF + nv(id).path + '.onnx.json' } });
  return nat.ready;
}
/** The spoken audio for a line: made once, then reused. */
function line(text) {
  const key = text.trim();
  if (!nat.lines.has(key)) {
    const pr = new Promise((resolve, reject) => {
      const id = ++nat.seq; nat.pending.set(id, { resolve, reject });
      nat.worker.postMessage({ type: 'say', id, text: key });
    });
    pr.catch(() => nat.lines.delete(key));
    nat.lines.set(key, pr);
  }
  return nat.lines.get(key);
}
/** Make these lines ahead of time (in order). Resolves when all are done or failed. */
export function prepareLines(texts) {
  if (!naturalOn()) return Promise.resolve();
  return Promise.allSettled([...new Set(texts.filter(Boolean).map(t => t.trim()))].map(line));
}
function stopNatural() { try { nat.current?.stop(); } catch { } nat.current = null; }
function playBuffer(buf) {
  stopNatural();
  const c = audioCtx(); if (c.state === 'suspended') c.resume();
  const src = c.createBufferSource(); src.buffer = buf; src.playbackRate.value = +settings.rate || 1;
  src.connect(c.destination); src.start(); nat.current = src;
  src.onended = () => { if (nat.current === src) nat.current = null; };
}
/** Speak with the natural voice; if the line isn't ready within a moment, use the phone's voice so cues stay on time. */
function speakNatural(text) {
  try { speechSynthesis.cancel(); } catch { }
  let done = false;
  const late = setTimeout(() => { done = true; phoneSpeak(text); }, 1200);
  line(text).then(buf => { if (done) return; done = true; clearTimeout(late); playBuffer(buf); })
    .catch(() => { if (!done) { done = true; clearTimeout(late); phoneSpeak(text); } });
}
