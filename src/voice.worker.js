// Downloads the voice once, then turns sentences into MP3 without any network.
import * as ort from 'onnxruntime-web/webgpu';
import { Mp3Encoder } from '@breezystack/lamejs';
import db from './db.js';
import { Engine } from './engine.js';
import { czechSpoken } from './czech.js';

const BASE = 'https://huggingface.co/Supertone/supertonic-3/resolve/3cadd1ee6394adea1bd021217a0e650ede09a323/';
const VOICES = ['F1', 'F2', 'F3', 'F4', 'F5', 'M1', 'M2', 'M3', 'M4', 'M5'];
const FILES = {
  'onnx/tts.json': 8253, 'onnx/unicode_indexer.json': 277676, ...Object.fromEntries(VOICES.map((v) => [`voice_styles/${v}.json`, 292000])),
  'onnx/duration_predictor.onnx': 3700147, 'onnx/text_encoder.onnx': 36416150, 'onnx/vocoder.onnx': 101424195, 'onnx/vector_estimator.onnx': 256534781,
};
const TOTAL = Object.values(FILES).reduce((a, b) => a + b);
const PART = 8 << 20;

// Stored in parts so an iPad never has to hold a whole file while downloading.
async function fetchFile(d, name, onBytes) {
  const res = await fetch(BASE + name);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const reader = res.body.getReader();
  let buf = new Uint8Array(PART), used = 0, part = 0, size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    onBytes(value.length);
    for (let at = 0; at < value.length;) {
      const n = Math.min(PART - used, value.length - at);
      buf.set(value.subarray(at, at + n), used);
      used += n; at += n;
      if (used === PART) { await d.put('voice', buf, [name, part++]); buf = new Uint8Array(PART); used = 0; }
    }
  }
  if (name.endsWith('.onnx') && size !== FILES[name]) throw new Error(`${name}: incomplete download`);
  if (used) await d.put('voice', buf.slice(0, used), [name, part]);
  await d.put('voice', size, 'done:' + name);
}

async function download() {
  const d = await db;
  let got = 0;
  for (const name of Object.keys(FILES)) {
    if (await d.get('voice', 'done:' + name)) { got += FILES[name]; continue; }
    let last = 0;
    await fetchFile(d, name, (n) => {
      got += n;
      if (got - last > 1e6) { last = got; postMessage({ progress: Math.min(got / TOTAL, 1) }); }
    });
  }
  postMessage({ progress: 1 });
}

async function read(name) {
  const d = await db;
  const size = await d.get('voice', 'done:' + name);
  if (!size) throw new Error('voice-missing');
  const out = new Uint8Array(size);
  for (let part = 0, at = 0; at < size; part++) {
    const b = await d.get('voice', [name, part]);
    if (!b) { await d.delete('voice', 'done:' + name); throw new Error('voice-missing'); }
    out.set(b, at);
    at += b.length;
  }
  return out;
}
const json = async (name) => JSON.parse(new TextDecoder().decode(await read(name)));

let engine, loading;
const styles = {};
const STEPS = 5; // transcription tests show no accuracy gain from the model's default of 8

async function build(gpu) {
  const s = {};
  // The two heavy parts gain most from the GPU; the small ones are quicker on the CPU.
  for (const [k, f, heavy] of [['estimator', 'vector_estimator', 1], ['vocoder', 'vocoder', 1], ['encoder', 'text_encoder'], ['duration', 'duration_predictor']]) {
    s[k] = await ort.InferenceSession.create(await read(`onnx/${f}.onnx`), { executionProviders: [gpu && heavy ? 'webgpu' : 'wasm'], graphOptimizationLevel: 'all' });
  }
  const e = new Engine(ort, await json('onnx/tts.json'), await json('onnx/unicode_indexer.json'), s);
  const wav = await e.speak('Test.', 'en', e.style(await json('voice_styles/F1.json')), { steps: 2 });
  if (!wav.length || !wav.every(Number.isFinite) || !wav.some((v) => Math.abs(v) > 0.01)) {
    for (const x of Object.values(s)) await x.release();
    throw new Error('voice-silent');
  }
  return e;
}
function load(root) {
  return (loading ??= (async () => {
    ort.env.wasm.wasmPaths = { mjs: new URL('ort/ort-wasm-simd-threaded.asyncify.mjs', root).href, wasm: new URL('ort/ort-wasm-simd-threaded.asyncify.wasm', root).href };
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 4) - 1)) : 1;
    const d = await db;
    // If the page died twice while starting on the GPU, stop trying it on this device.
    const tries = (await d.get('kv', 'gpuTries')) ?? 0;
    if (tries < 2 && await navigator.gpu?.requestAdapter().catch(() => null)) {
      await d.put('kv', tries + 1, 'gpuTries');
      try { engine = await build(true); } catch (e) { if (/voice-missing/.test(e.message)) throw e; console.warn('GPU voice failed, using CPU', e); }
      await d.put('kv', engine ? 0 : 2, 'gpuTries');
    }
    engine ??= await build(false);
    return ort.env.wasm.numThreads;
  })().catch((e) => { loading = null; throw e; }));
}

/** Cut the model's uneven silence and add a pause of our own choosing. */
function pace(wav, sr, gap) {
  let peak = 0;
  for (const v of wav) peak = Math.max(peak, Math.abs(v));
  const th = Math.max(0.004, peak * 0.012);
  let a = 0, b = wav.length;
  while (a < b && Math.abs(wav[a]) < th) a++;
  while (b > a && Math.abs(wav[b - 1]) < th) b--;
  a = Math.max(0, a - 0.05 * sr | 0);
  b = Math.min(wav.length, b + 0.08 * sr | 0);
  const n = Math.ceil((b - a + gap * sr) / 1152) * 1152;
  const pcm = new Int16Array(n);
  const gain = peak > 0.98 ? 0.98 / peak : 1;
  for (let i = a; i < b; i++) pcm[i - a] = wav[i] * gain * 32767;
  return pcm;
}

function mp3(pcm, sr) {
  const enc = new Mp3Encoder(1, sr, 64);
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152) parts.push(enc.encodeBuffer(pcm.subarray(i, i + 1152)));
  parts.push(enc.flush());
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  // Exact length comes from counting frames; the player relies on it for sync.
  let frames = 0;
  for (let i = 0; i + 4 <= out.length; frames++) i += Math.floor((144 * 64000) / sr) + ((out[i + 2] >> 1) & 1);
  return { bytes: out, d: (frames * 1152) / sr };
}

const run = {
  download,
  load: ({ root }) => load(root),
  async say({ root, text, lang, voice, gap }) {
    await load(root);
    styles[voice] ??= engine.style(await json(`voice_styles/${voice}.json`));
    const wav = await engine.speak(lang === 'cs' ? czechSpoken(text) : text, lang, styles[voice], { steps: STEPS, speed: 1.05 });
    return mp3(pace(wav, engine.sampleRate, gap), engine.sampleRate);
  },
};

let chain = Promise.resolve();
self.onmessage = ({ data }) => {
  chain = chain.then(async () => {
    try { postMessage({ id: data.id, ok: await run[data.cmd](data) }); } catch (e) { postMessage({ id: data.id, error: String(e?.message ?? e) }); }
  });
};
