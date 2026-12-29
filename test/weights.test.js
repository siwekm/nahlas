import test from 'node:test';
import assert from 'node:assert/strict';
import { toHalf, halfWeights } from '../src/weights.js';

const fromHalf = (h) => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 31 ? s * Infinity : e ? s * 2 ** (e - 15) * (1 + m / 1024) : s * 2 ** -14 * (m / 1024); };

test('16-bit rounding', () => {
  for (const [v, h] of [[0, 0], [1, 0x3c00], [-2, 0xc000], [65504, 0x7bff], [2 ** -24, 1], [2 ** -14, 0x400], [1e9, 0x7c00], [1 + 1 / 2048, 0x3c00], [1 + 3 / 2048, 0x3c02]]) assert.equal(toHalf(v), h, String(v));
  for (let i = 0; i < 20000; i++) { const v = Math.fround((Math.random() - 0.5) * 8); assert.ok(Math.abs(fromHalf(toHalf(v)) - v) <= Math.max(2 ** -25, Math.abs(v) / 2048)); }
});

test('weights at odd offsets, split across stored parts', async () => {
  const vals = Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i) * 3), PART = 777;
  const file = new Uint8Array(21 + 4000);
  file.set(new Uint8Array(vals.buffer), 21);
  const part = async (k) => file.slice(k * PART, (k + 1) * PART);
  const map = { size: 2016, map: [[21, 300, 0], [21 + 1200, 700, 608]] };
  const out = new Uint16Array((await halfWeights(map, part, PART, null)).buffer);
  for (let i = 0; i < 1000; i++) assert.equal(out[i < 300 ? i : 304 + i - 300], toHalf(vals[i]));
});
