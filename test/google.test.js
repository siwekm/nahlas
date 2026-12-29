import test from 'node:test';
import assert from 'node:assert/strict';
import { speak, cost, month, checkKey, WOMEN, MEN } from '../src/google.js';
import { pace, mp3, unwav } from '../src/sound.js';

function wavBytes(sec, sr = 24000) {
  const n = sec * sr, b = new Uint8Array(44 + n * 2), v = new DataView(b.buffer);
  const s = (at, t) => [...t].forEach((c, i) => { b[at + i] = c.charCodeAt(0); });
  s(0, 'RIFF'); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint32(24, sr, true); s(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.sin(i / 20) * 9000, true);
  return b;
}
const good = () => Response.json({ audioContent: Buffer.from(wavBytes(1)).toString('base64') });
const bad = (status, message, reason) => () => Response.json({ error: { message, details: [{ reason }] } }, { status });
function rig(answers) {
  const r = { sent: [], used: 0, waits: [] };
  r.opt = { key: 'k', voice: 'g:Kore', lang: 'cs', wait: async (ms) => { r.waits.push(ms); }, spend: async (n) => { r.used += n; }, get: async (url, o) => { r.sent.push([url, o]); return (answers.length > 1 ? answers.shift() : answers[0])(); } };
  return r;
}

test('asks for the right voice and keeps the key out of the address', async () => {
  const r = rig([good]), out = await speak('Dobrý den.', r.opt);
  assert.equal(out.sr, 24000); assert.equal(out.wav.length, 24000);
  const [url, o] = r.sent[0], b = JSON.parse(o.body);
  assert.ok(!url.includes('key')); assert.equal(o.headers['X-Goog-Api-Key'], 'k');
  assert.deepEqual(b.voice, { languageCode: 'cs-CZ', name: 'cs-CZ-Chirp3-HD-Kore' });
  assert.equal(r.used, 10);
  assert.equal(new Set([...WOMEN, ...MEN]).size, 30);
});
test('retries when Google is busy and counts the text once', async () => {
  const r = rig([bad(429, 'Quota exceeded'), bad(503, 'down'), good]);
  await speak('Ahoj.', r.opt);
  assert.equal(r.used, 5); assert.deepEqual(r.waits, [1000, 2000]);
});
test('names the reason and does not retry a bad key', async () => {
  for (const [a, why] of [[bad(400, 'API key not valid.', 'API_KEY_INVALID'), 'cloud-key'], [bad(403, 'API has not been used in project', 'SERVICE_DISABLED'), 'cloud-off'], [bad(403, 'This API method requires billing to be enabled', 'BILLING_DISABLED'), 'cloud-billing'], [bad(403, 'blocked', 'API_KEY_SERVICE_BLOCKED'), 'cloud-blocked']]) {
    const r = rig([a]);
    await assert.rejects(speak('Ahoj.', r.opt), { message: why });
    assert.equal(r.sent.length, 1); assert.equal(r.used, 0);
    assert.equal(await checkKey('k', r.opt.get), why);
  }
});
test('a dead connection costs nothing, a lost answer stays counted', async () => {
  const dead = rig([() => { throw new TypeError('Failed to fetch'); }]);
  await assert.rejects(speak('Ahoj.', dead.opt), { message: 'cloud-net' });
  assert.equal(dead.used, 0); assert.equal(dead.sent.length, 5);
  const late = rig([() => { throw new DOMException('late', 'TimeoutError'); }, good]);
  await speak('Ahoj.', late.opt);
  assert.equal(late.used, 10);
});
test('at the limit nothing is sent', async () => {
  const r = rig([good]); r.opt.spend = async () => { throw new Error('cloud-limit'); };
  await assert.rejects(speak('Ahoj.', r.opt), { message: 'cloud-limit' });
  assert.equal(r.sent.length, 0);
});
test('splits a sentence Google finds too long', async () => {
  const text = 'První část věty, která nekončí, a potom druhá část, která pokračuje dál';
  const r = rig([bad(400, 'This request contains sentences that are too long.'), good, good]);
  assert.equal((await speak(text, r.opt)).wav.length, 48000);
  assert.equal(r.sent.slice(1).map(([, o]) => JSON.parse(o.body).input.text).join(' '), text);
});
test('ornaments are silent and free', async () => { const r = rig([good]); await speak('* * *', r.opt); assert.equal(r.sent.length, 0); });
test('cost starts only after the free amount', () => {
  assert.equal(cost(500000, 0), 0); assert.equal(cost(500000, 500000), 0);
  assert.ok(Math.abs(cost(500000, 1000000) - 15) < 1e-9); assert.ok(Math.abs(cost(500000, 750000) - 7.5) < 1e-9);
  assert.equal(month(new Date('2027-01-01T05:00:00Z')), '2026-12');
});
test('MP3 length is exact at both sample rates', () => {
  for (const sr of [24000, 44100]) {
    const { wav } = unwav(wavBytes(2, sr)), pcm = pace(wav, sr, 0.3), { bytes, d } = mp3(pcm, sr);
    assert.ok(d >= pcm.length / sr && d < pcm.length / sr + 0.16, `${sr}: ${d} vs ${pcm.length / sr}`);
    assert.ok(Math.abs(bytes.length / d - 8000) < 60);
  }
});
