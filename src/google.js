// Google's Chirp 3 HD voices, called straight from the reader's device with the reader's own key.
import { unwav } from './sound.js';

const API = 'https://texttospeech.googleapis.com/v1/';
export const WOMEN = ['Achernar', 'Aoede', 'Autonoe', 'Callirrhoe', 'Despina', 'Erinome', 'Gacrux', 'Kore', 'Laomedeia', 'Leda', 'Pulcherrima', 'Sulafat', 'Vindemiatrix', 'Zephyr'];
export const MEN = ['Achird', 'Algenib', 'Algieba', 'Alnilam', 'Charon', 'Enceladus', 'Fenrir', 'Iapetus', 'Orus', 'Puck', 'Rasalgethi', 'Sadachbia', 'Sadaltager', 'Schedar', 'Umbriel', 'Zubenelgenubi'];
export const isGoogle = (voice) => /^g:/.test(voice ?? '');

// Prices from cloud.google.com/text-to-speech/pricing, December 2026.
const FREE = 1e6, PER_CHAR = 30 / 1e6;
export const LIMITS = [500000, 950000, 2000000, 5000000];
export const LIMIT = 950000; // a little under the free amount
/** Dollars for n more characters when `used` were already sent this month. */
export const cost = (n, used = 0) => (Math.max(0, used + n - FREE) - Math.max(0, used - FREE)) * PER_CHAR;
/** Google's billing months follow Pacific time. */
export const month = (d = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit' }).format(d).slice(0, 7);
export const length = (text) => [...text].length;

async function problem(res) {
  const { error } = await res.json().catch(() => ({}));
  const why = `${error?.message ?? ''} ${(error?.details ?? []).map((d) => d.reason ?? '').join(' ')}`;
  if (/sentences? that (are|is) too long|sentence.{0,40}too long/i.test(why)) return 'too-long';
  if (/API_KEY_INVALID|API key not valid|API key expired/i.test(why)) return 'cloud-key';
  if (/BILLING/i.test(why)) return 'cloud-billing';
  if (/SERVICE_DISABLED|has not been used|is disabled/i.test(why)) return 'cloud-off';
  if (res.status === 401 || res.status === 403) return 'cloud-blocked';
  if (res.status === 429 || res.status >= 500) return 'cloud-busy';
  return `cloud-other: HTTP ${res.status} ${why}`;
}

/** Null when the key works, otherwise the reason. Listing voices costs nothing. */
export async function checkKey(key, get = fetch) {
  let res;
  try { res = await get(API + 'voices?languageCode=cs-CZ', { headers: { 'X-Goog-Api-Key': key }, signal: AbortSignal.timeout(20000) }); } catch { return 'cloud-net'; }
  return res.ok ? null : problem(res);
}

function halves(text) {
  const mid = text.length / 2;
  let best = -1;
  for (const re of [/[,;:–—]\s/g, /\s/g]) {
    for (const m of text.matchAll(re)) if (Math.abs(m.index - mid) < Math.abs(best - mid)) best = m.index;
    if (best > text.length * 0.2 && best < text.length * 0.8) break;
  }
  return best > 0 ? [text.slice(0, best + 1).trim(), text.slice(best + 1).trim()] : null;
}

/**
 * Text to samples. `spend(n)` books characters before they are sent and throws at the limit;
 * a refused request gives them back.
 */
export async function speak(text, { key, voice, lang, spend, get = fetch, wait = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  if (!/[\p{L}\p{N}]/u.test(text)) return { wav: new Float32Array(2400), sr: 24000 }; // "* * *"
  const locale = lang === 'cs' ? 'cs-CZ' : 'en-US', n = length(text);
  const body = JSON.stringify({ input: { text }, voice: { languageCode: locale, name: `${locale}-Chirp3-HD-${voice.slice(2)}` }, audioConfig: { audioEncoding: 'LINEAR16' } });
  for (let turn = 0; ; turn++) {
    await spend(n);
    let why, res;
    try {
      res = await get(API + 'text:synthesize', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key }, body, signal: AbortSignal.timeout(40000) });
      if (res.ok) {
        const { audioContent } = await res.json();
        if (!audioContent) throw new Error('cloud-audio');
        return unwav(Uint8Array.from(atob(audioContent), (c) => c.charCodeAt(0)));
      }
    } catch (e) {
      if (e.message === 'cloud-audio') throw e;
      why = 'cloud-net';
      // No connection: nothing was spent. A lost or late answer stays counted, as Google may bill it.
      if (!res && e.name === 'TypeError') await spend(-n);
    }
    if (!why) { why = await problem(res); await spend(-n); }
    if (why === 'too-long') {
      const two = halves(text);
      if (!two) throw new Error('cloud-other: ' + why);
      const [a, b] = [await speak(two[0], { key, voice, lang, spend, get, wait }), await speak(two[1], { key, voice, lang, spend, get, wait })];
      const wav = new Float32Array(a.wav.length + b.wav.length);
      wav.set(a.wav); wav.set(b.wav, a.wav.length);
      return { wav, sr: a.sr };
    }
    if (turn >= 4 || !/cloud-(net|busy)/.test(why) || (why === 'cloud-net' && globalThis.navigator?.onLine === false)) throw new Error(why);
    await wait(1000 * 2 ** turn);
  }
}
