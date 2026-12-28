// Supertonic 3 text-to-speech pipeline. Runtime-agnostic: pass in the ONNX
// Runtime module, so the same code runs in the browser worker and in Node tests.

export function normalizeForModel(text, lang) {
  let t = text.normalize('NFKD')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]+/gu, '')
    .replace(/[‐‑‒–—―−]/g, '-')
    .replace(/[“”„‟«»]/g, '"')
    .replace(/[‘’‚‛´`‹›]/g, "'")
    .replace(/[_[\]|/#→←<>{}*•■□●○◆~^\\♥☆♡©®™]/g, ' ')
    .replace(/\s+([,.!?;:])/g, '$1')
    .replace(/"{2,}/g, '"').replace(/'{2,}/g, "'")
    .replace(/\s+/g, ' ').trim();
  if (!/[.!?;:,'")\]}…]$/.test(t)) t += '.';
  return `<${lang}>${t}</${lang}>`;
}

function gaussian(n) {
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const u = Math.max(1e-4, Math.random());
    out[i] = Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * Math.random());
  }
  return out;
}

export class Engine {
  constructor(ort, cfg, indexer, sessions) {
    Object.assign(this, { ort, indexer, ...sessions });
    this.sampleRate = cfg.ae.sample_rate;
    this.chunk = cfg.ae.base_chunk_size * cfg.ttl.chunk_compress_factor;
    this.dim = cfg.ttl.latent_dim * cfg.ttl.chunk_compress_factor;
  }

  style(json) {
    const T = (s) => new this.ort.Tensor('float32', Float32Array.from(s.data.flat(Infinity)), s.dims);
    return { ttl: T(json.style_ttl), dp: T(json.style_dp) };
  }

  /** Returns mono Float32Array samples at this.sampleRate. */
  async speak(text, lang, style, { steps = 8, speed = 1 } = {}) {
    const { Tensor } = this.ort;
    const s = normalizeForModel(text, lang);
    const ids = [];
    for (let i = 0; i < s.length; i++) {
      const id = this.indexer[s.charCodeAt(i)];
      if (id !== undefined && id >= 0) ids.push(BigInt(id)); // characters the model never learned are skipped
    }
    const text_ids = new Tensor('int64', BigInt64Array.from(ids), [1, ids.length]);
    const text_mask = new Tensor('float32', new Float32Array(ids.length).fill(1), [1, 1, ids.length]);

    const { duration } = await this.duration.run({ text_ids, style_dp: style.dp, text_mask });
    const samples = Math.floor((duration.data[0] / speed) * this.sampleRate);
    const len = Math.max(1, Math.ceil(samples / this.chunk));
    const { text_emb } = await this.encoder.run({ text_ids, style_ttl: style.ttl, text_mask });

    const latent_mask = new Tensor('float32', new Float32Array(len).fill(1), [1, 1, len]);
    const total_step = new Tensor('float32', [steps], [1]);
    let latent = new Tensor('float32', gaussian(this.dim * len), [1, this.dim, len]);
    for (let i = 0; i < steps; i++) {
      const out = await this.estimator.run({
        noisy_latent: latent, text_emb, style_ttl: style.ttl, latent_mask, text_mask,
        current_step: new Tensor('float32', [i], [1]), total_step,
      });
      latent = out.denoised_latent;
    }
    const { wav_tts } = await this.vocoder.run({ latent });
    return Float32Array.from(wav_tts.data.subarray(0, Math.min(samples, wav_tts.data.length)));
  }
}
