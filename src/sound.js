// Sentence audio: trimming, pauses, and MP3 with an exactly known length.
import { Mp3Encoder } from '@breezystack/lamejs';

/** Cut the voice's uneven silence and add a pause of our own choosing. */
export function pace(wav, sr, gap) {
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

export function mp3(pcm, sr) {
  const enc = new Mp3Encoder(1, sr, 64);
  const parts = [];
  for (let i = 0; i < pcm.length; i += 1152) parts.push(enc.encodeBuffer(pcm.subarray(i, i + 1152)));
  parts.push(enc.flush());
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  // Exact length comes from counting frames; the player relies on it for sync.
  // Below 32 kHz a frame holds half as many samples.
  const per = sr >= 32000 ? 1152 : 576;
  let frames = 0;
  for (let i = 0; i + 4 <= out.length; frames++) i += Math.floor((per / 8 * 64000) / sr) + ((out[i + 2] >> 1) & 1);
  return { bytes: out, d: (frames * per) / sr };
}

/** 16-bit mono WAV to samples between -1 and 1. */
export function unwav(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sr = 24000;
  for (let at = 12; at + 8 <= v.byteLength;) {
    const id = v.getUint32(at), size = v.getUint32(at + 4, true);
    if (id === 0x666d7420) sr = v.getUint32(at + 12, true); // 'fmt '
    if (id === 0x64617461) { // 'data'
      const n = Math.min(size, v.byteLength - at - 8) >> 1, wav = new Float32Array(n);
      for (let i = 0; i < n; i++) wav[i] = v.getInt16(at + 8 + i * 2, true) / 32768;
      return { wav, sr };
    }
    at += 8 + size + (size & 1);
  }
  throw new Error('cloud-audio');
}
