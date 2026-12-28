// Turns raw PDF text runs into paragraphs, sentences and chapters.
// Every sentence remembers where it sits on the page so it can be highlighted.

const END = /[.!?…:;]["“”»'’)\]]*$/;
const CHAPTER = /^(chapter|part|book|prologue|epilogue|introduction|foreword|preface|afterword|conclusion|kapitola|část|díl|kniha|prolog|epilog|úvod|předmluva|doslov|závěr)(?=$|[\s.:,–—-])/iu;
const ORDINAL_CHAPTER = /^(\d{1,3}|[IVXLC]+|\p{L}+)\.?\s+(kapitola|část|díl|chapter)(?=$|[\s.:,–—-])/iu;
const NUMERAL = /^(\d{1,3}|[IVXLC]{1,7})\.?$/;

/** textContent + viewport (scale 1) from pdf.js -> lines in reading order */
export function pageLines(content, viewport, page) {
  const [a, b, c, d, e, f] = viewport.transform;
  const W = viewport.width, H = viewport.height;
  const lines = [];
  let cur = null;
  for (const it of content.items) {
    if (!it.str) continue;
    const m = it.transform;
    const vx = a * m[0] + c * m[1], vy = b * m[0] + d * m[1];
    if (Math.abs(vy) > Math.abs(vx) * 0.2) continue; // rotated margin text
    const size = Math.hypot(a * m[2] + c * m[3], b * m[2] + d * m[3]) || it.height;
    const x = a * m[4] + c * m[5] + e, y = b * m[4] + d * m[5] + f, w = it.width;
    if (!size || x > W || y > H * 1.02 || y < 0 || x + w < 0) continue;
    if (cur) {
      const dy = Math.abs(y - cur.y), gap = x - cur.x2;
      const same = dy < 0.45 * Math.max(size, cur.size) && gap > -0.6 * cur.size && gap < 6 * cur.size;
      if (same) {
        if (!it.str.trim()) { if (!cur.text.endsWith(' ')) cur.text += ' '; continue; }
        // Raised small digits are footnote markers; nobody wants those read aloud.
        if (size < 0.8 * cur.size && y < cur.y - 0.15 * cur.size && /^[\d*†,\s]+$/.test(it.str)) { cur.x2 = Math.max(cur.x2, x + w); continue; }
        if (gap > 0.16 * size && !cur.text.endsWith(' ') && !it.str.startsWith(' ')) cur.text += ' ';
        cur.text += it.str;
        cur.x2 = Math.max(cur.x2, x + w);
        if (size > cur.size) { cur.size = size; cur.y = y; }
        continue;
      }
    }
    if (!it.str.trim()) continue;
    cur = { text: it.str, x, x2: x + w, y, size, page, W, H };
    lines.push(cur);
  }
  for (const l of lines) l.text = l.text.replace(/\s+/g, ' ').trim();
  return lines.filter((l) => l.text);
}

function bodySize(lines) {
  const n = new Map();
  for (const l of lines) { const k = Math.round(l.size * 2) / 2; n.set(k, (n.get(k) ?? 0) + l.text.length); }
  return [...n].sort((p, q) => q[1] - p[1])[0]?.[0] ?? 10;
}

/** Running heads and page numbers repeat at the page edge; drop them. */
function dropFurniture(pages, body) {
  const seen = new Map();
  const key = (l) => l.text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ');
  const edge = pages.map((ls) => {
    const s = [...ls].sort((p, q) => p.y - q.y);
    return [...new Set([...s.slice(0, 2).filter((l) => l.y < l.H * 0.14), ...s.slice(-2).filter((l) => l.y > l.H * 0.86)])];
  });
  for (const ls of edge) for (const k of new Set(ls.map(key))) seen.set(k, (seen.get(k) ?? 0) + 1);
  return pages.map((ls, i) => {
    const drop = new Set(edge[i].filter((l) => l.size < body * 1.15 && (/^[-–—\s]*(\d{1,4}|[ivxlc]{1,6})[-–—\s]*$/.test(l.text) || (seen.get(key(l)) >= Math.min(3, Math.max(2, pages.length / 2)) && l.text.length < 90))));
    return ls.filter((l) => !drop.has(l));
  });
}

function paragraphs(lines, body) {
  const paras = [];
  let cur = null, prev = null;
  // A column's usual right edge tells us whether a line was cut short on purpose.
  const right = new Map();
  for (const l of lines) right.set(l.page, Math.max(right.get(l.page) ?? 0, l.size < body * 1.15 ? l.x2 : 0));
  for (const l of lines) {
    let brk = !prev;
    if (prev) {
      const big = Math.max(l.size, prev.size), dy = l.y - prev.y, moved = l.page !== prev.page || dy < -big;
      const lead = l.x - (cur.firstX2 ?? prev.x);
      if (Math.abs(l.size - prev.size) > 0.12 * big) brk = true;
      else if (moved) brk = NUMERAL.test(l.text) || (END.test(prev.text) && (lead > 0.8 * l.size || CHAPTER.test(l.text)));
      else if (dy > 1.75 * big) brk = true;
      else if (cur.lead && dy > 1.3 * cur.lead) brk = true;
      else if (l.x - prev.x > 0.8 * l.size && l.x - prev.x < 6 * l.size && cur.n > 0 && !(cur.n === 1 && prev.x < l.x && !END.test(prev.text))) brk = true;
      else if (END.test(prev.text) && prev.x2 < right.get(prev.page) - 6 * l.size && /^["„“«»'‚‘–—-]?\s*[\p{Lu}\d]/u.test(l.text)) brk = true;
      else if (NUMERAL.test(prev.text) || (CHAPTER.test(prev.text) && prev.text.length < 25 && cur.n === 1)) brk = true;
      if (!brk && !moved && dy > 0) cur.lead = cur.lead ? Math.min(cur.lead, dy) : dy;
    }
    if (brk) { cur = { text: '', spans: [], size: l.size, n: 0, lead: 0 }; paras.push(cur); }
    if (cur.n === 1) cur.firstX2 = l.x;
    let t = l.text;
    if (cur.text) {
      if (/[\p{L}]\u00ad$/u.test(cur.text)) cur.text = cur.text.slice(0, -1);
      else if (/\p{L}[-‐]$/u.test(cur.text) && /^[-‐]\p{Ll}/u.test(t)) t = t.slice(1); // Czech repeats the hyphen: bude-/-li
      else if (/\p{L}[-‐]$/u.test(cur.text) && /^\p{Ll}/u.test(t)) cur.text = cur.text.slice(0, -1);
      else cur.text += ' ';
    }
    const from = cur.text.length;
    cur.text += t.replace(/\u00ad(?=.)/g, '');
    cur.spans.push({ from, to: cur.text.length, l });
    cur.n++;
    prev = l;
  }
  return paras;
}

const ABBR = /(?:^|[\s(„"“])(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|No|Vol|např|tj|tzn|tzv|apod|atd|aj|popř|resp|mj|sv|ul|str|Ing|Mgr|Bc|MUDr|JUDr|PhDr|RNDr|prof|doc|dr|č|r|s|n|př|l|kpt|gen|\p{Lu}|\d{1,3}|[IVXLC]+)\.$/u;

/** Sentence spans [from, to) covering the paragraph. */
export function sentences(text, max = 260) {
  const cuts = [];
  const re = /[.!?…]+["“”»'’)\]]*(?=\s+["„“«»'‚‘([–—-]*\s*[\p{Lu}\d])/gu;
  let start = 0;
  for (const m of text.matchAll(re)) {
    const end = m.index + m[0].length;
    if (m[0] === '.' && ABBR.test(text.slice(start, end))) continue;
    cuts.push([start, end]);
    start = end + 1;
  }
  cuts.push([start, text.length]);
  // Join crumbs ("Ne.") to a neighbour, then break up very long sentences.
  const joined = [];
  for (const c of cuts) {
    const p = joined.at(-1);
    if (p && (c[1] - c[0] < 18 || p[1] - p[0] < 18) && c[1] - p[0] < 160) p[1] = c[1];
    else joined.push([...c]);
  }
  const out = [];
  for (let [s, e] of joined) {
    while (e - s > max) {
      const part = text.slice(s, s + max);
      let cut = Math.max(...[';', ':', ',', ' –', ' —'].map((p) => part.lastIndexOf(p + ' ') + p.length));
      if (cut < max * 0.35) cut = part.lastIndexOf(' ');
      if (cut <= 0) cut = max;
      out.push([s, s + cut]);
      s += cut;
      while (text[s] === ' ') s++;
    }
    if (text.slice(s, e).trim()) out.push([s, e]);
  }
  return out;
}

const r4 = (n) => Math.round(n * 1e4) / 1e4;

function rects(para, s, e) {
  const out = [];
  for (const { from, to, l } of para.spans) {
    const a = Math.max(s, from), b = Math.min(e, to);
    if (b <= a) continue;
    const w = (l.x2 - l.x) / (to - from || 1);
    out.push([l.page, r4((l.x + (a - from) * w) / l.W), r4((l.y - l.size * 0.92) / l.H), r4(((b - a) * w) / l.W), r4((l.size * 1.22) / l.H)]);
  }
  return out;
}

export function detectLang(text) {
  const s = text.slice(0, 60000).toLowerCase();
  const cs = (s.match(/[ěřůščžťďň]/g) ?? []).length + (s.match(/(?<!\p{L})(že|se|na|je|byl|ale|jsem|který|jako)(?!\p{L})/gu) ?? []).length;
  const en = (s.match(/\b(the|and|of|to|was|that|with|his|her|is)\b/g) ?? []).length;
  return cs > en ? 'cs' : 'en';
}

/** pages: array of pageLines() results. outline: [{title, page, y}] with y as a 0..1 fraction. */
export function buildBook(pages, outline = []) {
  const body = bodySize(pages.flat());
  const all = dropFurniture(pages, body).flat();
  const paras = paragraphs(all, body);
  const segs = [], heads = [];
  paras.forEach((p, i) => {
    const t = p.text;
    if (!/[\p{L}\p{N}]/u.test(t)) return;
    const word = t.length < 90 && (CHAPTER.test(t) || ORDINAL_CHAPTER.test(t)) && (p.size > body * 1.08 || (p.n <= 2 && !/[,;]$/.test(t) && (t.length < 40 || !END.test(t))));
    const big = p.size >= body * 1.18 && t.length < 140;
    const num = NUMERAL.test(t);
    const isHead = word || big || num;
    if (isHead) heads.push({ start: segs.length, title: t, word, num, size: p.size, page: p.spans[0].l.page, p: i });
    for (const [s, e] of isHead ? [[0, t.length]] : sentences(t)) {
      segs.push({ t: t.slice(s, e).trim(), p: i, ...(isHead && { h: 1 }), r: rects(p, s, e) });
    }
  });
  return { segs, chapters: findChapters(segs, heads, outline, body), lang: detectLang(segs.map((s) => s.t).join(' ')) };
}

function findChapters(segs, heads, outline, body) {
  let found = [];
  for (const o of outline) {
    let i = segs.findIndex((s) => s.r[0][0] > o.page || (s.r[0][0] === o.page && s.r[0][2] + s.r[0][4] >= (o.y ?? 0) - 0.01));
    // Bookmarks often point slightly off; prefer a heading with the same words nearby.
    const norm = (t) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const same = heads.find((h) => Math.abs(h.page - o.page) <= 1 && norm(h.title).length > 1 && (norm(o.title).includes(norm(h.title)) || norm(h.title).includes(norm(o.title))));
    if (same) i = same.start;
    if (i >= 0 && !found.some((c) => c.start === i)) found.push({ title: o.title.trim(), start: i });
  }
  if (found.length < 2) {
    // A page crowded with "Chapter N" lines is the table of contents.
    const perPage = new Map();
    for (const h of heads) if (h.word || h.num) perPage.set(h.page, (perPage.get(h.page) ?? 0) + 1);
    const ok = heads.filter((h) => (perPage.get(h.page) ?? 0) < 4);
    let picks = ok.filter((h) => h.word);
    if (picks.length < 2) picks = ok.filter((h) => h.num && h.title.length > 0);
    if (picks.length < 2) {
      const bySize = new Map();
      for (const h of ok) if (h.size >= body * 1.18) { const k = Math.round(h.size); bySize.set(k, [...(bySize.get(k) ?? []), h]); }
      picks = [...bySize].sort((a, b) => b[0] - a[0]).map((x) => x[1]).find((x) => x.length >= 2) ?? [];
    } else {
      // Keep unnumbered siblings set in the same size (for example "Poděkování").
      const sizes = picks.map((h) => h.size);
      const s = sizes.sort((a, b) => a - b)[sizes.length >> 1];
      if (s >= body * 1.18) picks = ok.filter((h) => picks.includes(h) || Math.abs(h.size - s) < 0.6);
    }
    // "Kapitola 1" directly followed by its name is one heading, not two.
    found = [];
    for (const h of picks) {
      const last = found.at(-1);
      if (last && h.start <= last.end) { if (h.start === last.end) { last.title += ' – ' + h.title; last.end++; } continue; }
      const c = { title: h.title, start: h.start, end: h.start + 1 };
      for (let n; (n = heads.find((x) => x.start === c.end)) && !picks.includes(n) && !n.num;) { c.title += ' – ' + n.title; c.end++; }
      found.push(c);
    }
  }
  found.sort((a, b) => a.start - b.start);
  if (!found.length && segs.length) {
    const last = segs.at(-1).r[0][0];
    if (last > 40) for (let p = 0; p <= last; p += 20) {
      const i = segs.findIndex((s) => s.r[0][0] >= p);
      if (i >= 0 && !found.some((c) => c.start === i)) found.push({ title: '', pages: [p + 1, Math.min(p + 20, last + 1)], start: i });
    }
  }
  if (found[0]?.start !== 0) found.unshift({ title: '', start: 0 });
  return found.map((c, i) => ({ id: i + 1, title: c.title.slice(0, 140), start: c.start, ...(c.pages && { pages: c.pages }) }));
}

/** Read an open pdf.js document. */
export async function readPdf(pdf, onProgress = () => {}) {
  const pages = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    pages.push(pageLines(await page.getTextContent(), page.getViewport({ scale: 1 }), i));
    page.cleanup();
    onProgress((i + 1) / pdf.numPages);
  }
  let level = (await pdf.getOutline().catch(() => null)) ?? [];
  while (level.length === 1 && level[0].items?.length) level = level[0].items;
  const outline = [];
  for (const o of level) {
    try {
      const dest = typeof o.dest === 'string' ? await pdf.getDestination(o.dest) : o.dest;
      if (!dest) continue;
      const page = typeof dest[0] === 'number' ? dest[0] : await pdf.getPageIndex(dest[0]);
      let y = 0;
      const top = dest[1]?.name === 'XYZ' ? dest[3] : dest[1]?.name === 'FitH' ? dest[2] : null;
      if (typeof top === 'number') {
        const vp = (await pdf.getPage(page + 1)).getViewport({ scale: 1 });
        y = vp.convertToViewportPoint(0, top)[1] / vp.height;
      }
      outline.push({ title: o.title, page, y: Math.min(Math.max(y, 0), 0.99) });
    } catch { /* a broken bookmark is not worth failing the import */ }
  }
  return buildBook(pages, outline);
}
