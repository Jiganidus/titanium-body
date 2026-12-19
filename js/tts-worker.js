// Natural voice engine: Piper (open-source, MIT) neural text-to-speech running on the phone.
// Runs in a Web Worker so the workout timer never stutters. Messages:
//   {type:'load', voice:{model, config}}   -> 'progress' {loaded,total} ... then 'ready' {sampleRate}
//   {type:'say', id, text}                  -> 'audio' {id, pcm: Float32Array, sampleRate}  or 'error' {id, message}
// Model files are kept in the Cache Storage ('tb-voice-models') so they download once.
/* global ort, createPiperPhonemize */
const V = 'p1';   // vendor files never change; a fixed tag keeps them cached across app updates
importScripts(`../vendor/ort/ort.wasm.min.js?${V}`, `../vendor/piper/piper_phonemize.js?${V}`);
ort.env.wasm.wasmPaths = new URL('../vendor/ort/', self.location).href;
ort.env.wasm.numThreads = 1;   // GitHub Pages can't enable cross-origin isolation, so no threads
ort.env.wasm.proxy = false;

let session = null, cfg = null, phon = null, phonLine = null, loading = null;
const PIPER_BASE = new URL('../vendor/piper/', self.location).href;

async function fetchCached(url, onProgress) {
  const cache = await caches.open('tb-voice-models');
  const hit = await cache.match(url);
  if (hit) return hit.arrayBuffer();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status})`);
  const total = +(res.headers.get('Content-Length') || 0);
  const reader = res.body.getReader(); const parts = []; let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read(); if (done) break;
    parts.push(value); loaded += value.length; onProgress?.(loaded, total);
  }
  const blob = new Blob(parts);
  try { await cache.put(url, new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } })); } catch { /* storage full: still works this time */ }
  return blob.arrayBuffer();
}

async function makePhonemizer() {
  phon = await createPiperPhonemize({
    print: line => { const r = phonLine; phonLine = null; r?.resolve(line); },
    printErr: () => { },
    locateFile: f => PIPER_BASE + f + `?${V}`,
  });
}
async function phonemes(text) {
  if (!phon) await makePhonemizer();
  const run = () => new Promise((resolve, reject) => {
    phonLine = { resolve, reject };
    phon.callMain(['-l', cfg.espeak.voice, '--input', JSON.stringify([{ text }]), '--espeak_data', '/espeak-ng-data']);
    setTimeout(() => { if (phonLine) { phonLine = null; reject(new Error('phonemizer gave no answer')); } }, 4000);
  });
  try { return JSON.parse(await run()).phoneme_ids; }
  catch { await makePhonemizer(); return JSON.parse(await run()).phoneme_ids; }   // a fresh instance if the old one is spent
}

async function load(voice) {
  const cfgBuf = await fetchCached(voice.config);
  cfg = JSON.parse(new TextDecoder().decode(cfgBuf));
  const model = await fetchCached(voice.model, (loaded, total) => postMessage({ type: 'progress', loaded, total }));
  postMessage({ type: 'progress', loaded: 1, total: 1, stage: 'starting' });
  session = await ort.InferenceSession.create(model, { executionProviders: ['wasm'] });
  await makePhonemizer();
  return cfg.audio.sample_rate;
}

async function synth(text) {
  const ids = await phonemes(text);
  const inf = cfg.inference || {};
  const feeds = {
    input: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
    input_lengths: new ort.Tensor('int64', BigInt64Array.from([BigInt(ids.length)]), [1]),
    scales: new ort.Tensor('float32', Float32Array.from([inf.noise_scale ?? 0.667, inf.length_scale ?? 1, inf.noise_w ?? 0.8]), [3]),
  };
  if (cfg.num_speakers > 1) feeds.sid = new ort.Tensor('int64', BigInt64Array.from([0n]), [1]);
  const out = await session.run(feeds);
  return out.output.data;
}

let queue = Promise.resolve();
self.onmessage = e => {
  const m = e.data;
  if (m.type === 'load') {
    loading = load(m.voice).then(sr => postMessage({ type: 'ready', sampleRate: sr }))
      .catch(err => postMessage({ type: 'failed', message: String(err?.message || err) }));
    return;
  }
  if (m.type === 'say') {
    queue = queue.then(async () => {
      try {
        await loading; if (!session) throw new Error('voice not loaded');
        const t0 = performance.now();
        const pcm = await synth(m.text);
        postMessage({ type: 'audio', id: m.id, pcm, sampleRate: cfg.audio.sample_rate, ms: Math.round(performance.now() - t0) }, [pcm.buffer]);
      } catch (err) { postMessage({ type: 'error', id: m.id, message: String(err?.message || err) }); }
    });
  }
};
