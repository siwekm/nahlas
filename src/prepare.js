// Decides which sentence to synthesize next: what is about to be played first,
// then whatever the reader asked to keep for offline listening.
import dbp, { saveAudio, removeVoice } from './db.js';

const ROOT = new URL(import.meta.env.BASE_URL, location.href).href;

export class Preparer extends EventTarget {
  constructor() {
    super();
    this.calls = new Map();
    this.wanted = new Set(); // chapter ids being downloaded
    this.busy = false;
    this.rate = 0; // seconds of work per second of audio
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  call(cmd, args) {
    if (!this.worker) {
      this.worker = new Worker(new URL('./voice.worker.js', import.meta.url), { type: 'module' });
      this.worker.onmessage = ({ data }) => {
        if ('progress' in data) return this.emit('voice', data.progress);
        const c = this.calls.get(data.id);
        this.calls.delete(data.id);
        data.error ? c.reject(new Error(data.error)) : c.resolve(data.ok);
      };
      this.worker.onerror = (e) => {
        for (const c of this.calls.values()) c.reject(new Error(e.message || 'voice-crashed'));
        this.calls.clear();
        this.worker.terminate();
        this.worker = null;
      };
    }
    return new Promise((resolve, reject) => {
      const id = Math.random();
      this.calls.set(id, { resolve, reject });
      this.worker.postMessage({ id, cmd, root: ROOT, ...args });
    });
  }

  async hasVoice() { return Boolean(await (await dbp).get('voice', 'done:onnx/vector_estimator.onnx')); }
  downloadVoice() { return (this.fetching ??= this.call('download').finally(() => { this.fetching = null; })); }

  /** Frees the voice's storage and memory. Audio already prepared keeps playing. */
  async deleteVoice() {
    this.wanted.clear();
    this.worker?.terminate();
    this.worker = null;
    const open = [...this.calls.values()];
    this.calls.clear();
    for (const c of open) c.reject(new Error('stopped'));
    await removeVoice();
    this.emit('change');
  }

  open(ctx) { this.ctx = ctx; this.wanted.clear(); this.emit('change'); } // ctx: { book, segs, durs, player }
  want(ids) { for (const i of ids) this.wanted.add(i); this.kick(); this.emit('change'); }
  stop() { this.wanted.clear(); this.emit('change'); }

  pick() {
    const c = this.ctx;
    if (!c || c.book.voice === 'device') return -1;
    const { player, durs, segs } = c;
    if (player.playing) {
      let ahead = 0;
      for (let i = player.i; i >= 0 && i < segs.length && ahead < 150; i = player.after(i)) {
        if (!durs[i]) return i;
        ahead += durs[i];
      }
    }
    for (const ch of c.book.chapters) {
      if (!this.wanted.has(ch.id)) continue;
      const [a, b] = player.range(ch);
      for (let i = a; i < b; i++) if (!durs[i]) return i;
      this.wanted.delete(ch.id);
      this.emit('change');
    }
    return -1;
  }

  async kick() {
    if (this.busy) return;
    this.busy = true;
    try {
      for (let i; (i = this.pick()) >= 0;) {
        const ctx = this.ctx, { book, segs } = ctx, voice = book.voice, lang = book.lang;
        const s = segs[i], next = segs[i + 1];
        const gap = s.h ? 0.9 : !next || next.p !== s.p ? 0.55 : 0.22;
        const t = performance.now();
        const { bytes, d } = await this.call('say', { text: s.t, lang, voice, gap });
        const r = (performance.now() - t) / 1000 / d;
        this.rate = this.rate ? this.rate * 0.9 + r * 0.1 : r;
        if (book.voice !== voice || book.lang !== lang || ctx.gone) continue;
        await saveAudio(book.id, voice, i, bytes, d);
        ctx.durs[i] = d;
        if (ctx === this.ctx) this.emit('ready', i);
      }
    } catch (e) {
      this.wanted.clear();
      if (e.message !== 'stopped') this.emit('failed', e);
    } finally {
      this.busy = false;
      this.emit('change');
    }
  }
}
