import test from 'node:test';
import assert from 'node:assert/strict';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readPdf, sentences } from '../src/extract.js';
import { makePdf, CS, EN } from './make-pdf.js';

const read = async (bytes) => readPdf(await getDocument({ data: bytes, verbosity: 0 }).promise);
const cut = (t) => sentences(t).map(([a, b]) => t.slice(a, b));

test('Czech book: chapters from headings, clean text', async () => {
  const b = await read(await makePdf(CS));
  assert.equal(b.lang, 'cs');
  assert.deepEqual(b.chapters.map((c) => c.title), ['Kapitola 1 – Příjezd', 'Kapitola 2 – Klíč', 'Kapitola 3 – Dopis']);
  const text = b.segs.map((s) => s.t).join(' ');
  assert.ok(!text.includes('Dům u řeky'), 'running head removed');
  for (const [h, sub, paras] of CS.chapters) for (const p of paras) assert.ok(text.includes(p), 'intact: ' + p.slice(0, 40));
  for (const s of b.segs) for (const [pg, x, y, w, h] of s.r) assert.ok(x >= 0 && y >= 0 && x + w <= 1.001 && y + h <= 1.001 && pg >= 0);
});

test('English book: chapters from bookmarks', async () => {
  const b = await read(await makePdf(EN, { outline: true }));
  assert.equal(b.lang, 'en');
  assert.deepEqual(b.chapters.map((c) => c.title), EN.chapters.map((c) => c[0]));
  assert.equal(b.segs[b.chapters[1].start].t, 'A Boat Without a Name');
});

test('English book without bookmarks: chapters from type size', async () => {
  const b = await read(await makePdf(EN));
  assert.deepEqual(b.chapters.map((c) => c.title), EN.chapters.map((c) => c[0]));
});

test('sentence splitting respects abbreviations', () => {
  assert.equal(cut('Mr. Harlow went home early that evening. Nobody saw him leave the building.').length, 2);
  assert.equal(cut('Přijel např. Karel IV. a jeho početný doprovod z Prahy. Potom všichni společně odešli.').length, 2);
  assert.ok(cut('slovo '.repeat(200)).every((s) => s.length <= 260));
});
