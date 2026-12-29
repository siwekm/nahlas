import '@fontsource-variable/literata/wght.css';
import '@fontsource-variable/hanken-grotesk/wght.css';
import './style.css';
import dbp, { durations, removeAudio, removeBook, audioRun, usage, spent } from './db.js';
import { t, uiLang, setUiLang } from './i18n.js';
import { Player } from './player.js';
import { Preparer } from './prepare.js';
import { readPdf } from './extract.js';
import { isGoogle, checkKey, cost, month, length, WOMEN, MEN, LIMIT, LIMITS } from './google.js';
import { pack, unpack, isPack, save } from './transfer.js';

const app = document.getElementById('app');
const player = new Player();
const prep = new Preparer();
const pdfLib = () => import('./pdf.js');
let reloadLater = false; // wanted a reload, but the reader was busy
let touched = false;
addEventListener('pointerdown', () => { touched = true; }, { capture: true });
let S = null; // the open book: { book, segs, durs, pdf, view, page, ... }

// ---------- small helpers
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class' || k.includes('-') || k === 'for') el.setAttribute(k === 'class' ? 'class' : k, v);
    else if (k in el) el[k] = v; else el.setAttribute(k, v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}
const fill = (el, ...kids) => el.replaceChildren(...kids.flat(9).filter((x) => x != null && x !== false));
const ICONS = {
  play: '<path d="M8 5.2v13.6a1 1 0 0 0 1.5.86l11-6.8a1 1 0 0 0 0-1.72l-11-6.8A1 1 0 0 0 8 5.2Z" fill="currentColor" stroke="none"/>',
  pause: '<rect x="6" y="5" width="4.4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.6" y="5" width="4.4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  prev: '<path d="M6 5v14M19 6.2v11.6L9.5 12 19 6.2Z"/>', next: '<path d="M18 5v14M5 6.2v11.6l9.5-5.8L5 6.2Z"/>',
  back: '<path d="M4 4.5v5h5M4.6 9.2A8.5 8.5 0 1 1 3.8 14"/>', fwd: '<path d="M20 4.5v5h-5M19.4 9.2A8.5 8.5 0 1 0 20.2 14"/>',
  left: '<path d="m14.5 5-7 7 7 7"/>', right: '<path d="m9.5 5 7 7-7 7"/>', x: '<path d="m6 6 12 12M18 6 6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  list: '<path d="M4 6.5h16M4 12h11M4 17.5h14"/>', tune: '<path d="M4 7.5h9M18 7.5h2M4 16.5h2M11 16.5h9"/><circle cx="15.5" cy="7.5" r="2.4"/><circle cx="8.5" cy="16.5" r="2.4"/>',
  moon: '<path d="M19.5 14.2A8 8 0 0 1 9.8 4.5a8 8 0 1 0 9.7 9.7Z"/>', down: '<path d="M12 4.5v10.5M7.5 11l4.5 4.5 4.5-4.5M5 19.5h14"/>', check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
};
ICONS.more = [5, 12, 19].map((x) => `<circle cx="${x}" cy="12" r="1.8" fill="currentColor" stroke="none"/>`).join('');
const icon = (n, label) => { const s = h('span', { class: 'icon', 'aria-hidden': 'true' }); s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>${label ? `<b>${label}</b>` : ''}`; return s; };
const iconBtn = (n, label, onclick, cls = '', num) => h('button', { class: 'ib ' + cls, 'aria-label': label, title: label, onclick }, icon(n, num));
const clock = (s) => { s = Math.max(0, Math.round(s)); const m = Math.floor(s / 60); return (m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : m) + ':' + String(s % 60).padStart(2, '0'); };
const span = (s) => { const m = Math.max(1, Math.round(s / 60)); return m >= 60 ? t('h', { h: Math.floor(m / 60), m: m % 60 }) : t('minutes', { n: m }); };
const chTitle = (c) => c.title || (c.pages ? t('pagesFT', { a: c.pages[0], b: c.pages[1] }) : t('start'));
const size = (b) => { const [n, u] = b >= 1e9 ? [(b / 1e9).toFixed(1), 'GB'] : b >= 1e6 ? [Math.round(b / 1e6), 'MB'] : [b ? Math.max(1, Math.round(b / 1e3)) : 0, uiLang() === 'cs' ? 'kB' : 'KB']; return `${String(n).replace('.', uiLang() === 'cs' ? ',' : '.')} ${u}`; };
const count = (n) => Math.round(n).toLocaleString(uiLang() === 'cs' ? 'cs-CZ' : 'en-US');
const cloudText = (e) => { const k = /^cloud-(limit|key|off|billing|blocked|net|busy)/.exec(e?.message ?? e)?.[0]; return t(k ?? 'cloud-other'); };
const monthLimit = () => Number(localStorage.glimit ?? LIMIT);
const fileName = (s) => s.replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'book';

let toastTimer;
function toast(msg, action) {
  document.querySelector('.toast')?.remove();
  const el = h('div', { class: 'toast', role: 'status' }, msg, action && h('button', { onclick: () => { el.remove(); action[1](); } }, action[0]));
  document.body.append(el);
  clearTimeout(toastTimer);
  if (!action) toastTimer = setTimeout(() => el.remove(), 7000);
}
function dialog(...kids) {
  const d = h('dialog', { onclose: () => d.remove() }, ...kids);
  d.addEventListener('click', (e) => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  return d;
}
const ask = (text, yes, danger) => new Promise((done) => {
  const d = dialog(h('p', {}, text), h('div', { class: 'row end' }, h('button', { class: 'btn quiet', onclick: () => d.close() }, t('cancel')), h('button', { class: 'btn' + (danger ? ' danger' : ''), onclick: () => { done(true); d.close(); } }, yes)));
  d.addEventListener('close', () => done(false));
});

// ---------- library
const covers = new Map();
async function showLibrary() {
  await closeBook();
  if (reloadLater) return location.reload();
  const books = (await (await dbp).getAll('books')).sort((a, b) => (b.opened ?? b.added) - (a.opened ?? a.added));
  const input = h('input', { type: 'file', hidden: true, onchange: () => { const f = input.files[0]; input.value = ''; if (f) addBook(f); } });
  const add = () => input.click();
  const ios = /iPad|iPhone/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  document.title = 'Nahlas';
  app.className = 'lib';
  fill(app,
    h('header', { class: 'lib-top' }, h('h1', {}, 'Nahlas'),
      iconBtn('tune', t('settings'), openSettings),
      books.length > 0 && h('button', { class: 'btn', onclick: add }, icon('plus'), t('addBook')), input),
    ios && !standalone && h('section', { class: 'install' }, h('h2', {}, t('installTitle')), h('p', {}, t('installText'))),
    books.length
      ? h('ul', { class: 'shelf' }, books.map((b) => {
        if (b.cover && !covers.has(b.id)) covers.set(b.id, URL.createObjectURL(b.cover));
        return h('li', {}, h('button', { class: 'book', onclick: () => openBook(b.id) },
          h('span', { class: 'cover' }, b.cover && h('img', { src: covers.get(b.id), alt: '' })),
          h('span', { class: 'bt' }, b.title),
          h('span', { class: 'bar', 'aria-hidden': 'true' }, h('i', { style: `width:${Math.round(((b.pos?.i ?? 0) / Math.max(1, b.count - 1)) * 100)}%` }))),
        iconBtn('more', t('more', { t: b.title }), () => bookMenu(b), 'more'));
      }))
      : h('section', { class: 'empty' }, h('div', { class: 'wave', 'aria-hidden': 'true' }, ...[26, 46, 34, 60, 40, 22].map((w) => h('i', { style: `width:${w}%` }))),
        h('h2', {}, t('emptyTitle')), h('p', {}, t('emptyText')), h('button', { class: 'btn big', onclick: add }, icon('plus'), t('addBook'))));
  app.ondragover = (e) => e.preventDefault();
  app.ondrop = (e) => { e.preventDefault(); if (!S && e.dataTransfer.files[0]) addBook(e.dataTransfer.files[0]); };
}

/** What can be done with a book without opening it. */
async function bookMenu(b) {
  const use = (await usage()).books[b.id] ?? { pdf: 0, audio: 0 };
  const act = (question, yes, work) => async () => { d.close(); if (await ask(question, yes, true)) { await work(); showLibrary(); } };
  const d = dialog(h('h2', {}, b.title), h('p', { class: 'hint' }, t('bookSize', { p: size(use.pdf), a: size(use.audio) })),
    h('div', { class: 'stack' },
      h('button', { class: 'btn', onclick: () => { d.close(); openBook(b.id); } }, t('open')),
      use.audio > 0 && h('button', { class: 'btn quiet', onclick: act(t('removeAudioAsk'), t('removeAudio'), () => removeAudio(b.id)) }, t('removeAudioShort')),
      h('button', { class: 'btn quiet danger', onclick: act(t('removeBookAsk', { t: b.title }), t('removeBook'), () => forget(b.id)) }, t('removeBook')),
      h('button', { class: 'btn quiet', onclick: () => d.close() }, t('cancel'))));
}
async function forget(id) {
  await removeBook(id);
  if (covers.has(id)) { URL.revokeObjectURL(covers.get(id)); covers.delete(id); }
}
async function openSettings() {
  const books = await (await dbp).getAll('books'), use = await usage(), used = await spent(month());
  const of = (b) => (use.books[b.id]?.pdf ?? 0) + (use.books[b.id]?.audio ?? 0);
  books.sort((a, b) => of(b) - of(a));
  const lang = h('select', { id: 'applang', onchange: () => { setUiLang(lang.value); d.close(); showLibrary(); } }, [['cs', 'Čeština'], ['en', 'English']].map(([v, n]) => h('option', { value: v, selected: v === uiLang() }, n)));
  const voice = use.voice > 1e6
    ? h('button', { class: 'btn quiet danger small', 'aria-label': t('deleteVoice'), onclick: async () => { d.close(); if (await ask(t('deleteVoiceAsk', { n: size(use.voice) }), t('deleteVoice'), true)) await prep.deleteVoice(); openSettings(); } }, t('del'))
    : h('button', { class: 'btn quiet small', onclick: async () => { d.close(); await needLocal(); if (!S) openSettings(); } }, t('download'));
  const limit = h('select', { id: 'glimit', onchange: () => { localStorage.glimit = limit.value; } }, LIMITS.map((n) => h('option', { value: n, selected: n === monthLimit() }, cost(n) ? t('gLimitPaid', { n: count(n), c: Math.round(cost(n)) }) : t('gLimitFree', { n: count(n) }))));
  const google = localStorage.gkey
    ? [h('p', {}, t('gUsed', { n: count(used) })), h('label', { for: 'glimit' }, t('gLimit')), limit, h('p', { class: 'hint' }, t('gLimitNote')),
      h('div', {}, h('button', { class: 'btn quiet danger small', onclick: async () => { d.close(); if (await ask(t('gRemoveAsk'), t('gRemove'), true)) { delete localStorage.gkey; if (isGoogle(localStorage.voice)) delete localStorage.voice; } openSettings(); } }, t('gRemove')))]
    : [h('p', { class: 'hint' }, t('gNote')), h('div', {}, h('button', { class: 'btn quiet small', onclick: async () => { d.close(); await needKey(); openSettings(); } }, t('gAdd')))];
  const d = dialog(h('div', { class: 'row head' }, h('h2', {}, t('settings')), iconBtn('x', t('close'), () => d.close())),
    h('h3', {}, t('storage')),
    h('ul', { class: 'sizes' },
      h('li', {}, h('span', {}, t('voiceData'), h('small', {}, use.voice ? size(use.voice) : t('notHere'))), voice),
      books.map((b) => h('li', {}, h('span', {}, b.title, h('small', {}, t('bookSize', { p: size(use.books[b.id]?.pdf ?? 0), a: size(use.books[b.id]?.audio ?? 0) }))), iconBtn('more', t('more', { t: b.title }), () => { d.close(); bookMenu(b); }))),
      h('li', { class: 'sum' }, h('span', {}, t('total')), h('b', {}, size(use.voice + books.reduce((n, b) => n + of(b), 0))))),
    h('p', { class: 'hint' }, t('storageNote')),
    h('h3', {}, t('gTitle')), google,
    h('label', { for: 'applang' }, h('h3', {}, t('appLang'))), lang,
    h('p', { class: 'hint' }, t('credits')));
}

async function addBook(file) {
  const label = h('p', { role: 'status' }, t('importing')), bar = h('progress', { max: 1, value: 0 });
  const d = dialog(label, bar);
  d.addEventListener('cancel', (e) => e.preventDefault());
  let pdf;
  try {
    navigator.storage?.persist?.();
    if (await isPack(file)) { const b = await unpack(file, (p) => { bar.value = p; }); d.close(); return openBook(b.id); }
    // A file still arriving from iCloud can refuse the first read.
    const bytes = await file.arrayBuffer().catch(async () => { await new Promise((r) => setTimeout(r, 1200)); return file.arrayBuffer(); });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const lib = await pdfLib();
    pdf = await lib.openPdf(blob);
    const made = await readPdf(pdf, (p) => { bar.value = p; label.textContent = t('readingPdf', { n: Math.round(p * 100) }); });
    if (made.segs.reduce((n, s) => n + s.t.length, 0) < Math.min(200, pdf.numPages * 20)) throw new Error('no-text');
    const meta = (await pdf.getMetadata().catch(() => null))?.info?.Title?.trim();
    const fromName = file.name.replace(/\.pdf$/i, '').replace(/[_]+/g, ' ').trim();
    const db = await dbp;
    const id = crypto.randomUUID();
    const book = { id, title: meta && meta.length > 2 && !/untitled|\.(docx?|indd|pdf|qxd)$|^microsoft word/i.test(meta) ? meta : fromName, lang: made.lang, voice: isGoogle(localStorage.voice) && !localStorage.gkey ? 'F1' : localStorage.voice ?? 'F1', chapters: made.chapters, found: made.chapters, count: made.segs.length, pages: pdf.numPages, added: Date.now(), pos: { i: 0, off: 0 }, cover: await lib.cover(pdf).catch(() => null) };
    await db.put('pdf', blob, id);
    await db.put('text', made.segs, id);
    await db.put('books', book);
    d.close();
    openBook(id);
  } catch (e) {
    console.error(e);
    d.close();
    toast(t(e.message === 'no-text' ? 'noText' : e.name === 'PasswordException' ? 'locked' : e.name === 'QuotaExceededError' ? 'full' : 'badFile'));
  } finally { pdf?.loadingTask.destroy(); }
}

// ---------- open book
async function openBook(id) {
  const db = await dbp;
  const [book, segs, blob] = await Promise.all([db.get('books', id), db.get('text', id), db.get('pdf', id)]);
  const durs = await durations(id, book.voice);
  book.opened = Date.now();
  S = { book, segs, durs, view: localStorage.view ?? 'page', page: 0, follow: true, player };
  const here = S;
  S.byPage = [];
  segs.forEach((s, i) => { for (const r of s.r) (S.byPage[r[0]] ??= []).push([i, r]); });
  player.open(S);
  player.rate = Number(localStorage.rate ?? 1);
  await db.put('books', book);
  document.title = book.title;
  buildReader();
  prep.open(S);
  S.ready = pdfLib().then((l) => l.openPdf(blob)).then((pdf) => { if (S === here) { S.pdf = pdf; showPlace(true); } else pdf.loadingTask.destroy(); }).catch((e) => { console.error(e); setView('text'); });
  S.saver = setInterval(savePos, 5000);
}
async function savePos() {
  if (!S || S.saved === `${player.i}:${Math.round(player.off)}`) return;
  S.saved = `${player.i}:${Math.round(player.off)}`;
  S.book.pos = { i: player.i, off: player.off };
  await saveBook();
}
const saveBook = async () => (await dbp).put('books', S.book);
async function closeBook() {
  if (!S) return;
  await savePos();
  const old = S;
  clearInterval(old.saver);
  old.gone = true;
  S = null;
  setSleep(0);
  player.close();
  prep.open(null);
  old.pdf?.loadingTask.destroy();
  document.querySelectorAll('dialog, .panel').forEach((x) => x.remove());
}

// ---------- reader
const R = {};
function buildReader() {
  const { book } = S;
  R.title = h('h1', {}, book.title);
  R.tabs = ['page', 'text'].map((v) => h('button', { role: 'tab', onclick: () => setView(v) }, t(v)));
  R.stage = h('main', { class: 'stage' });
  R.stage.addEventListener('wheel', loose, { passive: true });
  R.stage.addEventListener('touchmove', loose, { passive: true });
  R.follow = h('button', { class: 'btn follow', hidden: true, onclick: () => { S.follow = true; showPlace(true); } }, t('follow'));
  R.pick = h('div', { class: 'pick', hidden: true });
  R.note = h('div', { class: 'note', role: 'status' });
  R.ch = h('button', { class: 'now', onclick: openChapters });
  R.strip = h('canvas', { 'aria-hidden': 'true' });
  R.seek = h('input', { type: 'range', min: 0, max: 1000, step: 1, 'aria-label': t('position'),
    oninput: () => { R.seeking = true; R.at.textContent = clock((R.seek.value / 1000) * player.chapterTime().total); },
    onchange: () => { R.seeking = false; S.follow = true; player.seekChapter((R.seek.value / 1000) * player.chapterTime().total); showPlace(); } });
  R.at = h('span', {}); R.left = h('span', {});
  R.play = iconBtn('play', t('play'), press, 'play');
  R.rate = h('button', { class: 'ib word', 'aria-label': t('speed'), onclick: openSpeed });
  R.sleep = iconBtn('moon', t('sleep'), openSleep);
  app.className = 'reader';
  fill(app,
    h('header', { class: 'top' }, iconBtn('left', t('library'), showLibrary), R.title,
      h('div', { class: 'tabs', role: 'tablist' }, R.tabs),
      iconBtn('list', t('chapters'), openChapters), iconBtn('tune', t('options'), openOptions)),
    R.pick, R.stage, R.follow,
    h('footer', { class: 'deck' }, R.note,
      h('div', { class: 'line' }, R.ch, h('span', { class: 'times' }, R.at, ' / ', R.left)),
      h('div', { class: 'strip' }, R.strip, R.seek),
      h('div', { class: 'keys' }, R.rate,
        iconBtn('prev', t('prevCh'), () => { S.follow = true; player.jumpChapter(-1); }), iconBtn('back', t('back15'), () => { S.follow = true; player.skip(-15); }, 'num', '15'),
        R.play, iconBtn('fwd', t('fwd15'), () => { S.follow = true; player.skip(15); }, 'num', '15'), iconBtn('next', t('nextCh'), () => { S.follow = true; player.jumpChapter(1); }), R.sleep)));
  setView(S.view);
  sized.disconnect();
  sized.observe(R.stage);
  refresh();
}
function setView(v) {
  S.view = localStorage.view = v;
  R.tabs.forEach((b, n) => b.setAttribute('aria-selected', String((n ? 'text' : 'page') === v)));
  R.stage.className = 'stage ' + v;
  R.stage.replaceChildren();
  S.shown = null;
  if (v === 'page') {
    R.canvas = h('canvas', { role: 'img' });
    R.marks = h('div', { class: 'marks' });
    R.sheet = h('div', { class: 'sheet', onclick: tapPage }, R.canvas, R.marks);
    R.pageNo = h('input', { type: 'number', min: 1, max: S.book.pages, 'aria-label': t('page'), inputmode: 'numeric', onchange: () => turn(Number(R.pageNo.value) - 1 - S.page) });
    R.stage.append(h('div', { class: 'scroll' }, R.sheet), h('nav', { class: 'pager' }, iconBtn('left', t('prevPage'), () => turn(-1)), R.pageNo, h('span', {}, t('of', { n: S.book.pages })), iconBtn('right', t('nextPage'), () => turn(1))));
    let x0 = null, y0;
    R.sheet.addEventListener('touchstart', (e) => { x0 = e.touches.length === 1 ? e.touches[0].clientX : null; y0 = e.touches[0].clientY; }, { passive: true });
    R.sheet.addEventListener('touchend', (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 70 && Math.abs(dx) > 2 * Math.abs(e.changedTouches[0].clientY - y0)) turn(dx < 0 ? 1 : -1); }, { passive: true });
  } else {
    R.text = h('article', { class: 'prose', lang: S.book.lang, onclick: (e) => { const s = e.target.closest('[data-i]'); if (s) tap(Number(s.dataset.i)); } });
    R.stage.append(h('div', { class: 'scroll' }, R.text));
    setTextSize(0);
  }
  S.follow = true;
  showPlace(true);
}
function loose() { if (S && player.playing && S.follow) { S.follow = false; R.follow.hidden = false; } }
function turn(n) {
  const p = Math.max(0, Math.min(S.book.pages - 1, S.page + n));
  if (p !== S.page) { S.follow = p === S.segs[player.i].r[0][0]; drawPage(p); }
  R.follow.hidden = S.follow || Boolean(S.picking);
  R.pageNo.value = S.page + 1;
}
/** Show and mark the sentence being read. */
function showPlace(force) {
  if (!S) return;
  R.follow.hidden = S.follow || Boolean(S.picking);
  if (S.view === 'page') {
    const spot = S.segs[player.i].r[0];
    // A sentence running over the page break: turn when the voice gets there.
    let pg = spot[0];
    const last = S.segs[player.i].r.at(-1)[0];
    if (last !== pg) { const share = S.segs[player.i].r.filter((r) => r[0] === pg).reduce((a, r) => a + r[3], 0) / S.segs[player.i].r.reduce((a, r) => a + r[3], 0); if (player.off / player.len(player.i) > share) pg = last; }
    if (S.follow && (force || pg !== S.page)) return drawPage(pg);
    mark();
  } else {
    const ch = player.chapterAt(player.i);
    if (S.follow || force) renderText(ch);
    R.text.querySelector('.on')?.classList.remove('on');
    const el = R.text.querySelector(`[data-i="${player.i}"]`);
    if (el) {
      el.classList.add('on');
      const box = R.text.parentElement, a = el.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (S.follow && (force || a.top < b.top + 60 || a.bottom > b.top + b.height * 0.72)) box.scrollTo({ top: box.scrollTop + a.top - b.top - b.height * 0.3, behavior: force || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
  }
}
function renderText(ch) {
  const key = ch.id + ':' + ch.start + ':' + player.range(ch)[1];
  if (S.shown === key) return;
  S.shown = key;
  const [a, b] = player.range(ch), out = [];
  let p = null, el;
  for (let i = a; i < b; i++) {
    const s = S.segs[i];
    if (s.p !== p) { el = h(s.h ? 'h2' : 'p'); out.push(el); p = s.p; }
    el.append(h('span', { 'data-i': i }, s.t), ' ');
  }
  R.text.replaceChildren(...out);
  R.text.parentElement.scrollTop = 0;
}
async function drawPage(p) {
  S.page = p;
  R.pageNo.value = p + 1;
  if (!S.pdf) return;
  const here = S, job = (S.job = {});
  S.task?.cancel();
  const page = await here.pdf.getPage(p + 1);
  if (S !== here || S.job !== job || S.view !== 'page') return;
  const box = R.sheet.parentElement, base = page.getViewport({ scale: 1 });
  const w = box.clientWidth - 24, hh = box.clientHeight - 20;
  // Portrait shows the whole page; a wide screen fills the width up to a readable size and scrolls.
  const scale = w > hh ? Math.min(w / base.width, Math.max(hh / base.height, 860 / base.width)) : Math.min(w / base.width, Math.max(hh / base.height, w * 0.92 / base.width));
  const dpr = Math.min(devicePixelRatio || 1, 2.5);
  const vp = page.getViewport({ scale: scale * dpr });
  const c = h('canvas', { role: 'img', 'aria-label': `${t('page')} ${p + 1}` });
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  S.task = page.render({ canvas: c, viewport: vp });
  try { await S.task.promise; } catch (e) { if (e.name !== 'RenderingCancelledException') console.error(e); return; }
  if (S !== here || S.job !== job || S.view !== 'page') return;
  R.sheet.style.width = base.width * scale + 'px';
  R.sheet.style.aspectRatio = `${base.width} / ${base.height}`;
  R.canvas.replaceWith(c);
  R.canvas = c;
  box.scrollTop = 0;
  mark();
}
function mark() {
  const rs = S.segs[player.i].r.filter((r) => r[0] === S.page);
  R.marks.replaceChildren(...rs.map(([, x, y, w, hh]) => h('i', { style: `left:${x * 100 - 0.3}%;top:${y * 100}%;width:${w * 100 + 0.6}%;height:${hh * 100}%` })));
  if (S.follow && rs.length) {
    const box = R.sheet.parentElement, H = R.sheet.offsetHeight, y = rs[0][2] * H, e = (rs.at(-1)[2] + rs.at(-1)[4]) * H;
    if (H > box.clientHeight && (y < box.scrollTop + 20 || e > box.scrollTop + box.clientHeight * 0.85)) box.scrollTo({ top: y - box.clientHeight * 0.25, behavior: 'smooth' });
  }
}
function tapPage(e) {
  const b = R.sheet.getBoundingClientRect(), x = (e.clientX - b.left) / b.width, y = (e.clientY - b.top) / b.height;
  let best = null, dist = 0.03;
  for (const [i, [, rx, ry, rw, rh]] of S.byPage[S.page] ?? []) {
    const d = Math.max(rx - x, x - rx - rw, 0) + Math.max(ry - y, y - ry - rh, 0);
    if (d < dist) { dist = d; best = i; if (!d) break; }
  }
  if (best != null) tap(best);
}
function tap(i) {
  if (S.picking) return S.picking(i);
  S.follow = true;
  player.go(i);
  if (S.view === 'page') mark(); else showPlace();
}

// ---------- playing
async function press() {
  if (player.playing) return player.pause();
  player.unlock();
  if (S.book.voice !== 'device' && !S.durs[player.i] && !(await needVoice())) return;
  if (!S) return;
  S.follow = true;
  player.play();
  prep.kick();
  showPlace();
}
/** True once the book's voice can be used; otherwise offers what is missing. */
const needVoice = () => (isGoogle(S?.book.voice) ? needKey() : needLocal());
async function needKey(redo, why) {
  if (localStorage.gkey && !redo) return true;
  return new Promise((done) => {
    const link = (url, text, more) => h('li', {}, h('a', { href: 'https://console.cloud.google.com/' + url, target: '_blank', rel: 'noreferrer' }, text), h('small', {}, more));
    const msg = h('p', { role: 'status', class: why ? 'bad' : 'hint' }, why ?? t('gKeyNote'));
    const key = h('input', { type: 'text', id: 'gkey', autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
    const go = h('button', { class: 'btn' }, t('gSave'));
    const form = h('form', { class: 'stack', onsubmit: async (e) => {
      e.preventDefault();
      const k = key.value.trim();
      if (!k) return key.focus();
      go.disabled = true; msg.className = 'hint'; msg.textContent = t('gChecking');
      const bad = await checkKey(k);
      go.disabled = false;
      if (bad) { msg.className = 'bad'; msg.textContent = cloudText(bad); return; }
      localStorage.gkey = k;
      done(true); d.close();
    } }, h('label', { for: 'gkey' }, h('h3', {}, t('gKey'))), key, msg, h('div', { class: 'row' }, go, h('button', { class: 'btn quiet', type: 'button', onclick: () => d.close() }, t('cancel'))));
    const d = dialog(h('h2', {}, t('gTitle')), h('p', {}, t('gIntro')), h('ol', { class: 'steps' },
      link('apis/library/texttospeech.googleapis.com', t('gStep1'), t('gStep1b')), link('apis/credentials', t('gStep2'), t('gStep2b')), link('billing/budgets', t('gStep3'), t('gStep3b'))), form);
    d.addEventListener('close', () => done(false));
  });
}
async function needLocal() {
  if (await prep.hasVoice()) return true;
  return new Promise((done) => {
    const bar = h('progress', { max: 1, hidden: true }), msg = h('p', { role: 'status' }, t('getVoiceText'));
    const go = h('button', { class: 'btn', onclick: async () => {
      go.disabled = true; bar.hidden = false; bar.value = 0;
      const on = (e) => { bar.value = e.detail; msg.textContent = t('voicePct', { n: Math.round(e.detail * 100) }); };
      prep.addEventListener('voice', on);
      const lock = await wake();
      try { await prep.downloadVoice(); done(true); d.close(); } catch (e) { console.error(e); go.disabled = false; bar.hidden = true; msg.textContent = t(e.name === 'QuotaExceededError' || /quota/i.test(e.message) ? 'full' : 'voiceFail'); }
      prep.removeEventListener('voice', on); lock?.release();
    } }, icon('down'), t('getVoice'));
    const d = dialog(h('h2', {}, t('getVoice')), msg, bar, h('div', { class: 'row' }, go, S && h('button', { class: 'btn quiet', onclick: async () => { await setVoice('device'); done(true); d.close(); } }, t('useDevice'))));
    d.addEventListener('close', () => done(false));
  });
}
const wake = () => navigator.wakeLock?.request('screen').catch(() => null);
let lock = null, locking = false;
async function holdScreen(on) {
  if (locking) return;
  locking = true;
  if (on && (!lock || lock.released)) lock = await wake();
  if (!on && lock) { lock.release(); lock = null; }
  locking = false;
}
async function setVoice(v) {
  const s = S;
  player.pause();
  prep.stop();
  if (isGoogle(v) !== isGoogle(s.book.voice)) prep.rate = 0;
  s.book.voice = v;
  if (v !== 'device') localStorage.voice = v;
  const d = await durations(s.book.id, v);
  s.durs = player.durs = d;
  player.track = null; player.off = 0;
  await saveBook();
  refresh();
}
async function setLang(l) {
  if (l === S.book.lang) return;
  player.pause(); prep.stop();
  S.book.lang = l;
  await removeAudio(S.book.id);
  S.durs = player.durs = [];
  player.track = null; player.off = 0;
  await saveBook();
  refresh();
}

function refresh() {
  if (!S || !player.book) return;
  const { at, total } = player.chapterTime(), ch = player.chapterAt(player.i);
  if (!R.seeking) { R.seek.value = total ? (at / total) * 1000 : 0; R.at.textContent = clock(at); }
  R.left.textContent = clock(total);
  R.seek.setAttribute('aria-valuetext', `${clock(at)} / ${clock(total)}`);
  R.ch.textContent = chTitle(ch);
  R.rate.textContent = `${String(player.rate).replace('.', uiLang() === 'cs' ? ',' : '.')}×`;
  R.sleep.classList.toggle('lit', Boolean(sleep));
  if (R.playing !== player.playing || !R.play.firstChild) {
    R.playing = player.playing;
    R.play.replaceChildren(icon(player.playing ? 'pause' : 'play'));
    R.play.setAttribute('aria-label', t(player.playing ? 'pause' : 'play'));
  }
  R.play.classList.toggle('wait', player.waiting);
  const dl = prep.wanted.size && progress();
  const note = player.waiting ? t(prep.rate || isGoogle(S.book.voice) ? 'preparing' : 'loadingVoice') : dl ? t('dlState', { p: dl.pct }) + (dl.left ? ', ' + t('dlLeft', { t: span(dl.left) }) : '') : '';
  if (R.note.textContent !== note) R.note.textContent = note;
  holdScreen(prep.wanted.size > 0 && prep.busy);
  drawStrip(at / (total || 1));
}
function progress(ids) {
  let have = 0, all = 0, need = 0;
  for (const c of S.book.chapters) {
    if (ids ? !ids.has(c.id) : c.skip) continue;
    const [a, b] = player.range(c);
    for (let i = a; i < b; i++) { const l = player.len(i); all += l; if (S.durs[i]) have += l; else if (ids || prep.wanted.has(c.id)) need += l; }
  }
  return { pct: Math.floor((have / (all || 1)) * 100), all, done: all > 0 && have === all, left: need * prep.rate };
}
/** The chapter as a row of paragraphs: solid where audio is on the device, marked where the voice is. */
function drawStrip(frac) {
  const c = R.strip, w = c.clientWidth, hh = c.clientHeight, dpr = devicePixelRatio || 1;
  if (!w) return;
  if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr); }
  const g = c.getContext('2d'), css = getComputedStyle(app), col = (n) => css.getPropertyValue(n);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, hh);
  const [a, b] = player.range(player.chapterAt(player.i));
  let total = 0;
  for (let i = a; i < b; i++) total += player.len(i);
  const blocks = [];
  for (let i = a; i < b; i++) {
    const s = S.segs[i], l = blocks.at(-1);
    if (l && l.p === s.p) { l.len += player.len(i); if (S.durs[i]) l.have += player.len(i); l.on ||= i === player.i; } else blocks.push({ p: s.p, len: player.len(i), have: S.durs[i] ? player.len(i) : 0, on: i === player.i });
  }
  const gap = blocks.length > w / 5 ? 0 : 2, x1 = frac * w;
  let x = 0;
  const device = S.book.voice === 'device';
  for (const k of blocks) {
    const bw = (k.len / total) * w, ww = Math.max(1, bw - gap);
    g.fillStyle = col('--track'); g.fillRect(x, hh / 2 - 3, ww, 6);
    g.fillStyle = col('--have'); g.fillRect(x, hh / 2 - 3, device ? ww : ww * (k.have / k.len), 6);
    if (x < x1) { g.fillStyle = col('--pine'); g.fillRect(x, hh / 2 - 3, Math.min(ww, x1 - x), 6); }
    x += bw;
  }
  g.fillStyle = col('--marker'); g.strokeStyle = col('--ink'); g.lineWidth = 1.5;
  g.beginPath(); g.roundRect(Math.max(1, Math.min(w - 9, x1 - 4)), 2, 8, hh - 4, 3); g.fill(); g.stroke();
}

// ---------- panels
function panel(title, ...kids) {
  document.querySelector('.panel')?.remove();
  const el = h('aside', { class: 'panel', role: 'dialog', 'aria-label': title }, h('header', {}, h('h2', {}, title), iconBtn('x', t('close'), () => el.remove())), ...kids);
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') el.remove(); });
  app.append(el);
  return el;
}
async function wantAudio(ids) {
  if (S.book.voice === 'device') return toast(t('deviceNote'));
  if (!(await needVoice()) || !S || S.book.voice === 'device') return;
  if (isGoogle(S.book.voice) && !(await agree(ids))) return;
  prep.want(ids);
}
/** Before a longer text goes to Google: how much, and what it costs. */
async function agree(ids) {
  let n = 0;
  for (const c of S.book.chapters) if (ids.includes(c.id)) for (let [i, b] = player.range(c); i < b; i++) if (!S.durs[i]) n += length(S.segs[i].t);
  const used = await spent(month()), left = Math.max(0, monthLimit() - used), pay = cost(Math.min(n, left), used);
  if (n < 20000 && n <= left && !pay) return true;
  return ask([t('gAsk', { n: count(n) }), pay ? t('gAskCost', { c: pay < 1 ? '1' : Math.round(pay) }) : n <= left ? t('gAskFree') : '', n > left ? t('gAskOver', { n: count(left) }) : ''].filter(Boolean).join(' '), t('gGo'));
}
function openChapters() { drawChapters(false); }
function drawChapters(edit) {
  const { book, segs } = S, now = player.chapterAt(player.i);
  const change = async () => { S.shown = null; await saveBook(); prep.emit('change'); showPlace(); drawChapters(true); };
  const keep = document.querySelector('.panel .list')?.scrollTop ?? 0;
  const el = panel(t('chapters'));
  el.dataset.kind = edit ? 'edit' : 'chapters';
  const list = h('ol', { class: 'list' }, book.chapters.map((c, k) => {
    const where = t('pageN', { n: segs[c.start].r[0][0] + 1 });
    if (edit) {
      return h('li', { class: 'edit' },
        h('input', { type: 'text', value: chTitle(c), 'aria-label': t('titleOf'), onchange: (e) => { c.title = e.target.value.trim(); delete c.pages; S.shown = null; saveBook(); refresh(); } }),
        h('p', { class: 'snip' }, `${where}: ${segs[c.start].t.slice(0, 70)}`),
        h('div', { class: 'row' },
          k > 0 && h('button', { class: 'btn quiet small', onclick: () => pick(t('pickMove', { t: chTitle(c) }), c.start, (i) => {
            const lo = book.chapters[k - 1].start, hi = book.chapters[k + 1]?.start ?? segs.length;
            if (i <= lo || i >= hi) { toast(t('pickBad')); return false; }
            c.start = i; change();
          }) }, t('moveStart')),
          k > 0 && h('button', { class: 'btn quiet small', onclick: () => { prep.wanted.delete(c.id); book.chapters.splice(k, 1); change(); } }, t('merge')),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: Boolean(c.skip), onchange: (e) => { c.skip = e.target.checked; if (c.skip) prep.wanted.delete(c.id); change(); } }), t('skipIt'))));
    }
    const p = progress(new Set([c.id])), busy = prep.wanted.has(c.id);
    return h('li', { class: c === now ? 'on' : '' },
      h('button', { class: 'go' + (c.skip ? ' off' : ''), 'aria-current': c === now ? 'true' : null, onclick: () => { S.follow = true; player.go(c.start); showPlace(true); if (innerWidth < 900) el.remove(); } },
        h('span', { class: 'ct' }, chTitle(c)), h('span', { class: 'cm' }, c.skip ? t('skipped') : `${where}, ${span(p.all)}`)),
      book.voice !== 'device' && (p.done ? h('span', { class: 'state', title: t('onDevice') }, icon('check')) : busy ? h('span', { class: 'state pct' }, p.pct + '%') : iconBtn('down', `${t('download')}: ${chTitle(c)}`, () => wantAudio([c.id]))));
  }));
  const all = progress();
  el.append(...[
    !edit && book.voice !== 'device' && h('div', { class: 'whole' },
      all.done ? h('p', {}, t('allReady')) : prep.wanted.size
        ? [h('p', {}, t('dlState', { p: all.pct })), h('progress', { max: 100, value: all.pct }), h('p', { class: 'hint' }, t('keepOpen')), h('button', { class: 'btn quiet', onclick: () => prep.stop() }, t('stop'))]
        : [h('button', { class: 'btn', onclick: () => wantAudio(book.chapters.filter((c) => !c.skip).map((c) => c.id)) }, icon('down'), t('downloadBook')), all.pct > 0 && h('p', { class: 'hint' }, t('dlState', { p: all.pct }))]),
    list,
    h('footer', { class: 'row' }, edit
      ? [h('button', { class: 'btn', onclick: () => pick(t('pickNew'), player.i, (i) => {
        if (book.chapters.some((c) => c.start === i)) { toast(t('taken')); return false; }
        const title = segs[i].h || segs[i].t.length < 60 ? segs[i].t : t('newChapter');
        book.chapters.push({ id: Math.max(...book.chapters.map((c) => c.id)) + 1, title, start: i });
        book.chapters.sort((a, b) => a.start - b.start);
        change();
      }) }, icon('plus'), t('addChapter')),
      h('button', { class: 'btn quiet', onclick: async () => { if (await ask(t('redetectAsk'), t('redetect'))) { prep.stop(); book.chapters = structuredClone(book.found); change(); } } }, t('redetect')),
      h('button', { class: 'btn quiet', onclick: () => drawChapters(false) }, t('done'))]
      : h('button', { class: 'btn quiet', onclick: () => drawChapters(true) }, t('editChapters'))),
  ].filter(Boolean));
  if (keep) list.scrollTop = keep; else list.querySelector('.on')?.scrollIntoView({ block: 'center' });
}
/** Ask the reader to tap a sentence in the book itself. */
function pick(msg, i, done) {
  document.querySelector('.panel')?.remove();
  if (player.playing) player.pause();
  const end = () => { S.picking = null; S.follow = S.page === S.segs[player.i].r[0][0]; R.pick.hidden = true; R.stage.classList.remove('picking'); };
  S.picking = (n) => { if (done(n) !== false) end(); };
  R.pick.hidden = false;
  fill(R.pick, h('span', {}, msg), h('button', { class: 'btn quiet small', onclick: () => { end(); drawChapters(true); } }, t('cancel')));
  if (S.pdf) { setView('page'); S.follow = false; R.follow.hidden = true; drawPage(S.segs[i].r[0][0]); }
  R.stage.classList.add('picking');
}

const NAMES = [...['F1', 'F2', 'F3', 'F4', 'F5'].map((v, i) => [v, 'woman', i + 1]), ...['M1', 'M2', 'M3', 'M4', 'M5'].map((v, i) => [v, 'man', i + 1]), ['device', 'device']];
function openOptions() {
  const { book } = S;
  const note = h('p', { class: 'hint' }, isGoogle(book.voice) ? `${t('gNote')} ${t('voiceNote')}` : t(book.voice === 'device' ? 'deviceNote' : 'voiceNote'));
  const voice = h('select', { id: 'voice', onchange: async () => { await setVoice(voice.value); openOptions(); } }, 
    h('optgroup', { label: t('freeVoices') }, NAMES.map(([v, k, n]) => h('option', { value: v, selected: v === book.voice }, t(k, { n })))),
    (localStorage.gkey || isGoogle(book.voice)) && [['gWomen', WOMEN], ['gMen', MEN]].map(([l, list]) => h('optgroup', { label: t(l) }, list.map((n) => h('option', { value: 'g:' + n, selected: 'g:' + n === book.voice }, n)))));
  const add = !localStorage.gkey && h('button', { class: 'btn quiet', onclick: async () => { if (!(await needKey()) || !S) return; if (!isGoogle(S.book.voice)) await setVoice('g:Kore'); openOptions(); } }, t('gAdd'));
  const lang = h('select', { id: 'lang', onchange: async () => {
    if (S.durs.some(Boolean) && !(await ask(t('voiceNote'), lang.selectedOptions[0].textContent))) { lang.value = book.lang; return; }
    await setLang(lang.value);
  } }, [['cs', 'czech'], ['en', 'english']].map(([v, k]) => h('option', { value: v, selected: v === book.lang }, t(k))));
  const sample = h('button', { class: 'btn quiet', onclick: async () => {
    player.pause(); player.unlock();
    const a = player.audio; player.track = null;
    if (!(await needVoice()) || !S || book.voice === 'device') return;
    sample.disabled = true;
    try {
      let text = ''; // the book itself, from the current place
      for (let i = player.i; i < S.segs.length && text.length < 120; i++) if (!S.segs[i].h) text += S.segs[i].t + ' ';
      text = text.trim() || S.segs[player.i].t;
      const { bytes } = await prep.say(text, book.lang, book.voice, 0.2);
      a.src = URL.createObjectURL(new Blob([bytes], { type: 'audio/mpeg' }));
      await a.play();
    } catch (e) { console.error(e); toast(/^cloud/.test(e.message) ? cloudText(e) : t(/too-big/.test(e.message) ? 'tooBig' : 'engineFail')); }
    sample.disabled = false;
  } }, icon('play'), t('sample'));
  const ch = player.chapterAt(player.i);
  panel(t('options'), h('div', { class: 'list form' },
    h('label', { for: 'title' }, t('bookTitle')), h('input', { id: 'title', type: 'text', value: book.title, onchange: (e) => { book.title = e.target.value.trim() || book.title; R.title.textContent = document.title = book.title; saveBook(); } }),
    h('label', { for: 'lang' }, t('language')), lang,
    h('label', { for: 'voice' }, t('voice')), voice, h('div', { class: 'row' }, book.voice !== 'device' && sample, add), note,
    h('span', { class: 'lab' }, t('textSize')), h('div', { class: 'row' }, h('button', { class: 'btn quiet', 'aria-label': t('smaller'), onclick: () => { setView('text'); setTextSize(-1); } }, 'A−'), h('button', { class: 'btn quiet', 'aria-label': t('larger'), onclick: () => { setView('text'); setTextSize(1); } }, 'A+')),
    h('hr'),
    h('h3', {}, t('export')), h('p', { class: 'hint' }, t('exportNote')),
    h('div', { class: 'row' },
      h('button', { class: 'btn quiet', onclick: async (e) => { const b = e.currentTarget; b.disabled = true; try { await save(await pack(book, S.segs, S.durs), fileName(book.title) + '.nahlas'); } finally { b.disabled = false; } } }, t('saveFile')),
      h('button', { class: 'btn quiet', onclick: async () => {
        const [a, b] = player.range(ch);
        if (!progress(new Set([ch.id])).done) return toast(t('mp3Not'));
        save(new Blob(await audioRun(book.id, book.voice, a, b - 1), { type: 'audio/mpeg' }), `${String(book.chapters.indexOf(ch) + 1).padStart(2, '0')} ${fileName(chTitle(ch))}.mp3`);
      } }, t('mp3'))),
    h('hr'),
    h('div', { class: 'row' },
      h('button', { class: 'btn quiet danger', onclick: async () => { if (!(await ask(t('removeAudioAsk'), t('removeAudio'), true))) return; player.pause(); prep.stop(); await removeAudio(book.id); S.durs = player.durs = []; player.track = null; player.off = 0; refresh(); } }, t('removeAudio')),
      h('button', { class: 'btn quiet danger', onclick: async () => { if (!(await ask(t('removeBookAsk', { t: book.title }), t('removeBook'), true))) return; const id = book.id; await closeBook(); await forget(id); showLibrary(); } }, t('removeBook'))),
    h('p', { class: 'hint' }, t('credits'))));
}
function setTextSize(d) {
  const n = Math.max(16, Math.min(34, Number(localStorage.size ?? 21) + d * 2));
  localStorage.size = n;
  R.text?.style.setProperty('font-size', n + 'px');
}
function menu(title, options, current, choose) {
  const d = dialog(h('h2', {}, title), h('div', { class: 'menu' }, options.map(([v, label]) => h('button', { class: 'btn quiet', 'aria-pressed': String(v === current), onclick: () => { choose(v); d.close(); refresh(); } }, label))));
}
function openSpeed() { menu(t('speed'), [0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((r) => [r, String(r).replace('.', uiLang() === 'cs' ? ',' : '.') + '×']), player.rate, (r) => { localStorage.rate = r; player.setRate(r); }); }
let sleep = 0; // timestamp, or a chapter object
let sleepTimer;
function setSleep(v) {
  clearTimeout(sleepTimer);
  sleep = v === 'ch' ? player.chapterAt(player.i) : v ? Date.now() + v * 60000 : 0;
  if (v && v !== 'ch') sleepTimer = setTimeout(checkSleep, v * 60000 + 50);
}
function checkSleep() {
  if (!sleep || !S) return;
  if (typeof sleep === 'number' ? Date.now() >= sleep : player.chapterAt(player.i) !== sleep) { sleep = 0; player.pause(); refresh(); }
}
function openSleep() { menu(t('sleep'), [[0, t('off')], ...[10, 20, 30, 45, 60].map((n) => [n, t('minutes', { n })]), ['ch', t('endCh')]], sleep ? null : 0, setSleep); }

// ---------- wiring
player.addEventListener('seg', () => { checkSleep(); showPlace(); media(); prep.kick(); });
player.addEventListener('time', () => { checkSleep(); if (S?.view === 'page' && S.segs[player.i].r.at(-1)[0] !== S.segs[player.i].r[0][0]) showPlace(); if (!R.tick) R.tick = setTimeout(() => { R.tick = 0; refresh(); }, 200); });
player.addEventListener('change', () => { refresh(); media(); if (!player.playing) savePos(); });
player.addEventListener('finished', () => toast(t('finished')));
player.addEventListener('failed', (e) => toast(t(e.detail.message === 'device-voice' ? 'deviceFail' : 'playFail')));
prep.addEventListener('ready', (e) => { player.ready(e.detail); refresh(); panelSoon(); });
prep.addEventListener('change', () => { refresh(); panelSoon(); });
prep.addEventListener('failed', async (e) => {
  // Looking ahead without the voice is no reason to interrupt audio that is ready.
  if (e.detail.message === 'voice-missing' && player.playing && !player.waiting) return;
  const cloud = /^cloud/.test(e.detail.message);
  if (cloud && player.playing && !player.waiting) { if (e.detail.download) toast(cloudText(e.detail)); return; }
  console.error(e.detail);
  player.pause();
  if (cloud) {
    if (!/key/.test(e.detail.message)) return toast(cloudText(e.detail));
    if (S && await needKey(true, cloudText(e.detail)) && S) press();
    return;
  }
  if (e.detail.message === 'voice-missing') { if (S && await needVoice() && S) press(); return; }
  toast(t(/quota/i.test(e.detail.name + e.detail.message) ? 'full' : /too-big/.test(e.detail.message) ? 'tooBig' : 'engineFail'));
});
let soon;
function panelSoon() { soon ??= setTimeout(() => { soon = null; if (S && document.querySelector('.panel[data-kind="chapters"]')) { const f = document.activeElement?.getAttribute('aria-label'); drawChapters(false); if (f) [...document.querySelectorAll('.panel button')].find((b) => b.getAttribute('aria-label') === f)?.focus({ preventScroll: true }); } }, 700); }

function media() {
  const m = navigator.mediaSession;
  if (!m || !S) return;
  const ch = player.chapterAt(player.i);
  if (media.ch !== ch || media.title !== chTitle(ch)) { media.ch = ch; media.title = chTitle(ch); m.metadata = new MediaMetadata({ title: chTitle(ch), artist: S.book.title, artwork: [{ src: new URL('icon-512.png', document.baseURI).href, sizes: '512x512', type: 'image/png' }] }); }
  m.playbackState = player.playing ? 'playing' : 'paused';
  const { at, total } = player.chapterTime();
  try { m.setPositionState({ duration: total, position: Math.min(at, total), playbackRate: player.rate }); } catch { /* not supported */ }
}
for (const [a, f] of Object.entries({ play: () => press(), pause: () => player.pause(), seekbackward: () => player.skip(-15), seekforward: () => player.skip(15), previoustrack: () => player.jumpChapter(-1), nexttrack: () => player.jumpChapter(1), seekto: (e) => player.seekChapter(e.seekTime) })) {
  try { navigator.mediaSession?.setActionHandler(a, (e) => S && f(e)); } catch { /* not supported */ }
}
addEventListener('keydown', (e) => {
  if (!S || /INPUT|SELECT|BUTTON/.test(e.target.tagName) || document.querySelector('dialog[open]')) return;
  if (e.key === ' ') { e.preventDefault(); press(); } else if (e.key === 'ArrowLeft') player.skip(-15); else if (e.key === 'ArrowRight') player.skip(15);
});
document.addEventListener('visibilitychange', () => { if (document.hidden) savePos(); else if (S) { showPlace(); prep.kick(); } });
let rs, stageW = 0, stageH = 0;
const sized = new ResizeObserver(([e]) => { // window, rotation or side panel changed the room we have
  const { width, height } = e.contentRect;
  if (Math.abs(width - stageW) < 2 && Math.abs(height - stageH) < 2) return;
  stageW = width; stageH = height;
  clearTimeout(rs);
  rs = setTimeout(() => { if (S) { if (S.view === 'page') drawPage(S.page); refresh(); } }, 120);
});

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  const first = !navigator.serviceWorker.controller;
  let updating = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (updating) return location.reload();
    // The first visit needs one reload so the voice can use several cores. Never do it under
    // someone's fingers: with the file picker open, it would throw away the PDF they choose.
    if (!first || crossOriginIsolated) return;
    if (touched) reloadLater = true; else location.reload();
  });
  navigator.serviceWorker.register('sw.js').then((reg) => {
    const offer = (w) => toast(t('update'), [t('reload'), async () => { await savePos(); updating = true; w.postMessage('update'); }]);
    if (reg.waiting && navigator.serviceWorker.controller) offer(reg.waiting);
    reg.addEventListener('updatefound', () => { const w = reg.installing; w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) offer(w); }); });
  });
}
if (import.meta.env.DEV) window.__n = { player, prep, addBook, get S() { return S; } };
showLibrary();
