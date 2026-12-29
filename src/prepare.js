// Decides which sentence to synthesize next: what is about to be played first,
// then whatever the reader asked to keep for offline listening.
import dbp, { saveAudio, removeVoice } from './db.js';
import { isGoogle, LIMIT } from './google.js';

const ROOT = new URL(import.meta.env.BASE_URL, location.href).href;

export class Preparer extends EventTarget {
  constructor() {
    super();
    this.calls = new Map();
    this.wanted = new Set(); // chapter ids being downloaded
    this.lanes = 0; // sentences being made right now
    this.run = 0; // goes up when something fails, so one problem is reported once
    this.rate = 0; // seconds of work per second of audio
  }

  get busy() { return this.lanes > 0; }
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

  /** One piece of text as MP3, by whichever engine the voice belongs to. */
  say(text, lang, voice, gap) {
    return isGoogle(voice)
      ? this.call('google', { text, lang, voice, gap, key: localStorage.gkey, limit: Number(localStorage.glimit ?? LIMIT) })
      : this.call('say', { text, lang, voice, gap });
  }

  open(ctx) { this.ctx = ctx; this.wanted.clear(); this.emit('change'); } // ctx: { book, segs, durs, player }
  want(ids) { for (const i of ids) this.wanted.add(i); this.kick(); this.emit('change'); }
  stop() { this.wanted.clear(); this.emit('change'); }

  // Google answers over the network, so a few sentences at once save time; the device can only do one.
  get most() { return isGoogle(this.ctx?.book.voice) ? 3 : 1; }

  pick() {
    const c = this.ctx;
    if (!c || c.book.voice === 'device') return -1;
    const { player, durs, segs } = c;
    const doing = (i) => c.doing?.has(c.book.voice + i);
    if (player.playing) {
      let ahead = 0;
      for (let i = player.i; i >= 0 && i < segs.length && ahead < 150; i = player.after(i)) {
        if (!durs[i] && !doing(i)) return i;
        ahead += player.len(i);
      }
    }
    for (const ch of c.book.chapters) {
      if (!this.wanted.has(ch.id)) continue;
      const [a, b] = player.range(ch);
      let open = false;
      for (let i = a; i < b; i++) if (!durs[i]) { if (!doing(i)) return i; open = true; }
      if (open) continue;
      this.wanted.delete(ch.id);
      this.emit('change');
    }
    return -1;
  }

  kick() {
    while (this.lanes < this.most) {
      const i = this.pick();
      if (i < 0) break;
      this.lanes++;
      this.lane(i, this.run);
    }
  }

  async lane(i, run) {
    try {
      for (; i >= 0 && run === this.run && this.lanes <= this.most; i = this.pick()) {
        const ctx = this.ctx, { book, segs } = ctx, voice = book.voice, lang = book.lang;
        const s = segs[i], next = segs[i + 1], mine = voice + i;
        const gap = s.h ? 0.9 : !next || next.p !== s.p ? 0.55 : 0.22;
        (ctx.doing ??= new Set()).add(mine);
        try {
          const t = performance.now();
          const { bytes, d } = await this.say(s.t, lang, voice, gap);
          const r = (performance.now() - t) / 1000 / d / Math.max(1, this.lanes);
          this.rate = this.rate ? this.rate * 0.9 + r * 0.1 : r;
          if (book.voice !== voice || book.lang !== lang || ctx.gone) continue;
          await saveAudio(book.id, voice, i, bytes, d);
          ctx.durs[i] = d;
        } finally { ctx.doing.delete(mine); }
        if (ctx === this.ctx) this.emit('ready', i);
      }
    } catch (e) {
      if (run !== this.run) { if (this.ctx?.player.waiting) this.kick(); return; }
      this.run++;
      this.lanes = 0;
      e.download = this.wanted.size > 0;
      this.wanted.clear();
      if (e.message !== 'stopped') this.emit('failed', e);
    } finally {
      if (run === this.run) this.lanes--;
      this.emit('change');
    }
  }
}
