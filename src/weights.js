// Feeds model weights from the parts they were stored in, without ever holding the whole file twice.

const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
export function toHalf(v) { // for browsers without Float16Array
  f32[0] = v;
  const x = u32[0], sign = (x >>> 16) & 0x8000, exp = ((x >>> 23) & 255) - 112;
  let man = x & 0x7fffff;
  if (exp >= 31) return sign | 0x7c00;
  if (exp <= 0) {
    if (exp < -10) return sign;
    man |= 0x800000;
    const s = 14 - exp, r = man >>> s, rest = man & ((1 << s) - 1), mid = 1 << (s - 1);
    return sign | (r + (rest > mid || (rest === mid && r & 1) ? 1 : 0));
  }
  const r = (exp << 10) | (man >>> 13), rest = man & 0x1fff;
  return sign | (r + (rest > 0x1000 || (rest === 0x1000 && r & 1) ? 1 : 0));
}

/** part(n) resolves to the n-th stored piece, each partSize bytes. Returns 16-bit weights laid out as the graph expects. */
export async function halfWeights({ size, map }, part, partSize, native = globalThis.Float16Array) {
  const out = new Uint8Array(size), CHUNK = 1 << 20;
  const buf = new Uint8Array(CHUNK * 4), floats = new Float32Array(buf.buffer);
  let have = -1, bytes;
  for (const [src, count, dst] of map) {
    for (let done = 0; done < count; done += CHUNK) {
      const n = Math.min(CHUNK, count - done);
      for (let at = 0; at < n * 4;) {
        const pos = src + done * 4 + at, k = Math.floor(pos / partSize);
        if (k !== have) { bytes = null; bytes = await part(k); have = k; }
        const from = pos - k * partSize, len = Math.min(n * 4 - at, bytes.length - from);
        if (len <= 0) throw new Error('voice-missing');
        buf.set(bytes.subarray(from, from + len), at);
        at += len;
      }
      if (native) new native(out.buffer, dst + done * 2, n).set(floats.subarray(0, n));
      else { const o = new Uint16Array(out.buffer, dst + done * 2, n); for (let i = 0; i < n; i++) o[i] = toHalf(floats[i]); }
    }
  }
  return out;
}
