// Layouts that trip up simple PDF readers, given as positioned text runs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pageLines, buildBook } from '../src/extract.js';

const vp = { width: 400, height: 600, transform: [1, 0, 0, -1, 0, 600] };
const run = (str, x, y, size = 10, w = str.length * size * 0.48) => ({ str, width: w, height: size, transform: [size, 0, 0, size, x, 600 - y] });
const page = (runs, n) => pageLines({ items: runs }, vp, n);
const S1 = 'Ráno bylo chladné a nad loukou se', S2 = 'válela mlha. Nikdo ještě nevstal.';
const body = (y = 120, n = 20, x = 50) => Array.from({ length: n }, (_, i) => run(i % 2 ? S2 : S1, x, y + i * 14, 10, 300));

test('contents page is not mistaken for chapters', () => {
  const pages = [page([run('Obsah', 50, 80, 14), ...[1, 2, 3, 4, 5].map((n) => run(`Kapitola ${n} ........ ${n * 10}`, 50, 90 + n * 20, 10))], 0)];
  for (let n = 1; n <= 5; n++) pages.push(page([run(`Kapitola ${n}`, 150, 80, 16), ...body(), run(String(n * 10), 200, 580)], n));
  const b = buildBook(pages);
  assert.deepEqual(b.chapters.map((c) => c.title), ['', 'Kapitola 1', 'Kapitola 2', 'Kapitola 3', 'Kapitola 4', 'Kapitola 5']);
  assert.ok(!b.segs.some((s) => /^\d+$/.test(s.t)), 'page numbers dropped');
});

test('bare numerals as chapters, in body size', () => {
  const pages = [];
  for (let n = 0; n < 4; n++) pages.push(page([run(['I', 'II', 'III', 'IV'][n], 195, 90), ...body(130), run(String(n + 1), 200, 585)], n));
  assert.deepEqual(buildBook(pages).chapters.map((c) => c.title), ['I', 'II', 'III', 'IV']);
});

test('two columns are read one after the other', () => {
  const col = (tag, x) => Array.from({ length: 10 }, (_, i) => run(`${tag}${i} slovo`, x, 100 + i * 14, 10, 150));
  const text = buildBook([page([...col('levý', 30), ...col('pravý', 220)], 0)]).segs.map((s) => s.t).join(' ');
  assert.ok(text.indexOf('levý9') < text.indexOf('pravý0'));
});

test('sentence and hyphenated word across a page break', () => {
  const a = page([run('Dlouhá věta pokračuje přes konec stránky, protože slovo rozdě-', 50, 540, 10, 300)], 0);
  const b = page([run('lené pomlčkou se musí spojit. Potom začíná další dost dlouhá věta.', 50, 60, 10, 300)], 1);
  const segs = buildBook([a, b]).segs;
  assert.ok(segs[0].t.includes('rozdělené pomlčkou'));
  assert.deepEqual([...new Set(segs[0].r.map((r) => r[0]))], [0, 1]);
});

test('footnote marks are not read aloud', () => {
  const l = page([run('Podle kroniky', 50, 100, 10, 60), run('12', 110, 96, 6, 6), run(' to bylo jinak.', 116, 100, 10, 70)], 0);
  assert.equal(l[0].text, 'Podle kroniky to bylo jinak.');
});

test('a 300-page book is analysed quickly', () => {
  const pages = Array.from({ length: 300 }, (_, n) => page([run('Název knihy', 150, 40, 8), ...(n % 15 ? [] : [run(`Kapitola ${n / 15 + 1}`, 50, 80, 16)]), ...body(120, 30), run(String(n + 1), 200, 580)], n));
  const t = performance.now(), b = buildBook(pages), ms = performance.now() - t;
  assert.equal(b.chapters.length, 20);
  assert.ok(ms < 3000, `${ms} ms`);
});
