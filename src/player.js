import { audioRun } from './db.js';

const SILENCE = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';
const MAX_RUN = 5400; // seconds joined into one file, so playback survives a locked screen

export class Player extends EventTarget {
  constructor() {
    super();
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.playing = false; // what the listener asked for
    this.waiting = false; // asked for, but the audio is not ready yet
    this.i = 0;
    this.rate = 1;
    this.token = 0;
    this.audio.addEventListener('timeupdate', () => this.sync());
    this.audio.addEventListener('ended', () => this.track && this.advance(this.track.to));
    // Headphones unplugged, a call came in, or lock-screen pause.
    this.audio.addEventListener('pause', () => { if (this.track && !this.audio.ended && !this.switching && this.playing) { this.playing = false; this.changed(); } });
    this.audio.addEventListener('error', () => { if (this.track) { this.pause(); this.emit('failed', new Error('audio')); } });
    setInterval(() => { if (this.playing && this.track) this.sync(); }, 120);
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
  changed() { this.emit('change'); }

  open({ book, segs, durs }) {
    this.close();
    Object.assign(this, { book, segs, durs, i: Math.min(book.pos?.i ?? 0, segs.length - 1), off: book.pos?.off ?? 0 });
  }
  close() { this.stopSound(); this.playing = this.waiting = false; this.book = null; this.token++; }

  // chapters
  range(ch) { const c = this.book.chapters, k = c.indexOf(ch); return [ch.start, c[k + 1]?.start ?? this.segs.length]; }
  chapterAt(i) { let r = this.book.chapters[0]; for (const c of this.book.chapters) { if (c.start <= i) r = c; else break; } return r; }
  /** The sentence that follows i, stepping over chapters marked to skip; -1 at the end. */
  after(i) {
    let n = i + 1;
    while (n < this.segs.length) {
      const ch = this.chapterAt(n);
      if (ch.skip && ch.start === n) n = this.range(ch)[1]; else return n;
    }
    return -1;
  }
  len(i) { return this.durs[i] ?? this.segs[i].t.length * 0.068 + 0.35; }
  chapterTime() {
    const [a, b] = this.range(this.chapterAt(this.i));
    let at = 0, total = 0;
    for (let k = a; k < b; k++) { if (k < this.i) at += this.len(k); total += this.len(k); }
    return { at: at + (this.off || 0), total };
  }

  stopSound() {
    this.switching = true;
    this.audio.pause();
    this.track = null;
    speechSynthesis?.cancel();
    this.switching = false;
  }

  unlock() { // iOS only lets a page start sound later if it did so once inside a tap
    if (this.unlocked) return;
    this.unlocked = true;
    this.audio.src = SILENCE;
    this.audio.play().catch(() => {});
  }

  toggle() { this.playing ? this.pause() : this.play(); }
  play(i = this.i, off = i === this.i ? this.off : 0) {
    this.unlock();
    this.playing = true;
    this.start(i, off);
  }
  pause() {
    this.playing = this.waiting = false;
    this.token++;
    this.switching = true;
    this.audio.pause();
    this.switching = false;
    speechSynthesis?.cancel();
    this.changed();
  }
  go(i, off = 0) { // move without changing whether we are playing
    i = Math.max(0, Math.min(i, this.segs.length - 1));
    if (this.playing) return this.start(i, off);
    this.track = null;
    this.i = i; this.off = off;
    this.emit('seg'); this.changed();
  }

  async start(i, off = 0) {
    const token = ++this.token;
    this.i = i; this.off = off;
    this.emit('seg');
    if (this.book.voice === 'device') { this.stopSound(); this.waiting = false; this.changed(); return this.speak(i, token); }
    const t = this.track;
    if (t && i >= t.from && i < t.to) {
      this.audio.currentTime = t.at[i - t.from] + off;
      this.waiting = false;
      this.changed();
      return this.sound(token);
    }
    this.stopSound();
    if (!this.durs[i]) { this.waiting = true; this.changed(); return; }
    this.waiting = false;
    this.changed();
    let to = i, sum = 0, from = i;
    while (to < this.segs.length && this.durs[to] && sum < MAX_RUN && (to === i || this.after(to - 1) === to)) sum += this.durs[to++];
    while (from > this.chapterAt(i).start && this.durs[from - 1]) from--;
    const parts = await audioRun(this.book.id, this.book.voice, from, to - 1);
    if (token !== this.token) return;
    const at = [];
    let s = 0;
    for (let k = from; k < to; k++) { at.push(s); s += this.durs[k]; }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = URL.createObjectURL(new Blob(parts, { type: 'audio/mpeg' }));
    this.switching = true;
    this.audio.src = this.url;
    const target = at[i - from] + off;
    if (target > 0) {
      await new Promise((r) => { this.audio.addEventListener('loadedmetadata', r, { once: true }); this.audio.addEventListener('error', r, { once: true }); this.audio.load(); });
      if (token !== this.token) { this.switching = false; return; }
      this.audio.currentTime = target;
    }
    this.track = { from, to, at };
    this.switching = false;
    return this.sound(token);
  }

  async sound(token) {
    this.audio.preservesPitch = true;
    this.audio.defaultPlaybackRate = this.audio.playbackRate = this.rate;
    try { await this.audio.play(); } catch (e) {
      if (token === this.token && e.name !== 'AbortError') this.pause(); // the browser wants another tap
    }
  }

  setRate(r) {
    this.rate = r;
    this.audio.playbackRate = this.audio.defaultPlaybackRate = r;
    if (this.playing && this.book.voice === 'device') this.start(this.i);
  }

  sync() {
    const t = this.track;
    if (!t || this.audio.seeking) return;
    const now = this.audio.currentTime + 0.02;
    let k = Math.max(0, Math.min(this.i - t.from, t.at.length - 1));
    while (k + 1 < t.at.length && t.at[k + 1] <= now) k++;
    while (k > 0 && t.at[k] > now) k--;
    this.off = Math.max(0, now - t.at[k]);
    const i = t.from + k;
    if (i !== this.i) {
      const from = this.i;
      this.i = i;
      this.emit('seg', { from });
    }
    this.emit('time');
  }

  advance(next) {
    const n = this.after(next - 1);
    if (!this.playing) return;
    if (n < 0) { this.pause(); this.emit('finished'); return; }
    const from = this.i;
    this.start(n);
    this.emit('seg', { from });
  }

  /** The preparer finished sentence i. */
  ready(i) { if (this.waiting && i === this.i) this.start(i, this.off); }

  skip(sec) {
    let i = this.i, t = (this.off || 0) + sec;
    while (t < 0 && i > 0) t += this.len(--i);
    while (t >= this.len(i) && i < this.segs.length - 1) t -= this.len(i++);
    this.go(i, this.book.voice === 'device' ? 0 : Math.max(0, Math.min(t, this.len(i) - 0.05)));
  }
  seekChapter(sec) {
    const [a, b] = this.range(this.chapterAt(this.i));
    let i = a;
    while (i < b - 1 && sec >= this.len(i)) sec -= this.len(i++);
    this.go(i, this.durs[i] ? Math.min(sec, this.len(i) - 0.05) : 0);
  }
  jumpChapter(dir) {
    const c = this.book.chapters, k = c.indexOf(this.chapterAt(this.i));
    // Like any music player: "back" first returns to the start of this chapter.
    if (dir < 0 && this.chapterTime().at > 4) return this.go(c[k].start);
    let n = k + dir;
    while (c[n]?.skip) n += dir;
    if (c[n]) this.go(c[n].start);
  }

  // Built-in system voice: instant and offline, but cannot be saved or play with the screen locked.
  speak(i, token) {
    const u = new SpeechSynthesisUtterance(this.segs[i].t);
    const want = this.book.lang === 'cs' ? 'cs' : 'en';
    const v = speechSynthesis.getVoices().filter((x) => x.lang.toLowerCase().startsWith(want));
    u.voice = v.find((x) => /premium|enhanced|vylepšen|prémiov/i.test(x.name)) ?? v.find((x) => x.localService) ?? v[0] ?? null;
    u.lang = want === 'cs' ? 'cs-CZ' : 'en-US';
    u.rate = this.rate;
    u.onend = () => { if (token === this.token) this.advance(i + 1); };
    u.onerror = (e) => { if (token === this.token && !/interrupted|canceled/.test(e.error)) { this.pause(); this.emit('failed', new Error('device-voice')); } };
    this.utterance = u; // Safari drops events if this is garbage-collected
    speechSynthesis.speak(u);
  }
}
