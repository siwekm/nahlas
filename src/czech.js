// The voice model misreads Czech digits and abbreviations, so they are written
// out as words before synthesis. Only the spoken text changes, never the display.

const ONES = ['nula', 'jedna', 'dva', 'tři', 'čtyři', 'pět', 'šest', 'sedm', 'osm', 'devět', 'deset', 'jedenáct', 'dvanáct', 'třináct', 'čtrnáct', 'patnáct', 'šestnáct', 'sedmnáct', 'osmnáct', 'devatenáct'];
const TENS = ['', '', 'dvacet', 'třicet', 'čtyřicet', 'padesát', 'šedesát', 'sedmdesát', 'osmdesát', 'devadesát'];
const HUNDREDS = ['', 'sto', 'dvě stě', 'tři sta', 'čtyři sta', 'pět set', 'šest set', 'sedm set', 'osm set', 'devět set'];

export function cardinal(n, feminine = false) {
  if (n >= 1e12) return String(n).split('').map((d) => ONES[+d]).join(' ');
  const out = [];
  const big = (size, one, few, many, fem) => {
    const k = Math.floor(n / size);
    n %= size;
    if (!k) return;
    if (k === 1) out.push(one);
    else out.push(cardinal(k, fem), k < 5 ? few : many);
  };
  if (n === 0) return ONES[0];
  big(1e9, 'miliarda', 'miliardy', 'miliard', true);
  big(1e6, 'milion', 'miliony', 'milionů', false);
  big(1e3, 'tisíc', 'tisíce', 'tisíc', false);
  if (n >= 100) { out.push(HUNDREDS[Math.floor(n / 100)]); n %= 100; }
  if (n >= 20) { out.push(TENS[Math.floor(n / 10)]); n %= 10; }
  if (n) out.push(n === 2 && feminine ? 'dvě' : ONES[n]);
  return out.join(' ');
}

const year = (n) => (n >= 1100 && n < 2000
  ? `${ONES[Math.floor(n / 100)]} set${n % 100 ? ' ' + cardinal(n % 100) : ''}` : cardinal(n));

// Stems; soft ones (první, třetí, tisící) do not take gendered endings.
const ORD1 = ['nult', 'první', 'druh', 'třetí', 'čtvrt', 'pát', 'šest', 'sedm', 'osm', 'devát', 'desát', 'jedenáct', 'dvanáct', 'třináct', 'čtrnáct', 'patnáct', 'šestnáct', 'sedmnáct', 'osmnáct', 'devatenáct'];
const ORD10 = ['', '', 'dvacát', 'třicát', 'čtyřicát', 'padesát', 'šedesát', 'sedmdesát', 'osmdesát', 'devadesát'];
const ORD100 = ['', 'st', 'dvoust', 'třist', 'čtyřst', 'pětist', 'šestist', 'sedmist', 'osmist', 'devítist'];
const inflect = (stem, end) => (stem.endsWith('í')
  ? stem + ({ ého: 'ho', ém: 'm' }[end] ?? '') : stem + end);

export function ordinal(n, end = 'ý') {
  if (n >= 1000 || n < 0) return cardinal(n);
  const out = [];
  if (n >= 100) { out.push(inflect(ORD100[Math.floor(n / 100)], end)); n %= 100; if (!n) return out[0]; }
  if (n >= 20) { out.push(inflect(ORD10[Math.floor(n / 10)], end)); n %= 10; if (!n) return out.join(' '); }
  out.push(inflect(ORD1[n], end));
  return out.join(' ');
}

export function roman(s) {
  const V = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
  if (!/^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(s) || !s) return 0;
  return [...s].reduce((a, c, i) => a + (V[c] < (V[s[i + 1]] ?? 0) ? -V[c] : V[c]), 0);
}

const ABBR = [
  ['např.', 'například'], ['tj.', 'to jest'], ['tzn.', 'to znamená'], ['tzv.', 'takzvaný'], ['atd.', 'a tak dále'],
  ['apod.', 'a podobně'], ['aj.', 'a jiné'], ['popř.', 'popřípadě'], ['příp.', 'případně'], ['resp.', 'respektive'],
  ['cca', 'cirka'], ['mj.', 'mimo jiné'], ['tzn', 'to znamená'], ['kpt.', 'kapitán'], ['sv.', 'svatý'], ['ul.', 'ulice'],
  ['MUDr.', 'doktor'], ['JUDr.', 'doktor'], ['PhDr.', 'doktor'], ['RNDr.', 'doktor'], ['Dr.', 'doktor'], ['dr.', 'doktor'],
  ['Ing.', 'inženýr'], ['Mgr.', 'magistr'], ['Bc.', 'bakalář'], ['prof.', 'profesor'], ['Prof.', 'profesor'],
  ['doc.', 'docent'], ['str.', 'strana'], ['tis.', 'tisíc'], ['mil.', 'milionů'], ['mld.', 'miliard'],
  ['př. n. l.', 'před naším letopočtem'], ['n. l.', 'našeho letopočtu'], ['hod.', 'hodin'], ['Kč', 'korun'], ['km', 'kilometrů'], ['kg', 'kilogramů'],
];
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ /g, '\\s*');
const ABBR_RE = ABBR.map(([a, w]) => {
  // A sentence-ending abbreviation keeps its full stop so the voice still falls.
  return [new RegExp(`(?<![\\p{L}\\p{N}])${esc(a)}(?![\\p{L}\\p{N}])`, 'gu'),
    (m, at, all) => (a.endsWith('.') && /^["“”»\s]*$/.test(all.slice(at + m.length)) ? `${w}.` : w)];
});

const MONTHS = 'ledna|února|března|dubna|května|června|července|srpna|září|října|listopadu|prosince';

export function czechSpoken(text) {
  let t = text.replace(/[\u00a0\u202f\u2009]/g, ' ');
  t = t.replace(/(?<=\d) (?=\d{3}(?!\d))/g, '').replace(/(?<=\d)\.(?=\d{3}(?![\d.]))/g, '');

  // Dates: 21. srpna 1968 / 21. 8. 1968
  t = t.replace(/(?<!\d)(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})(?!\d)/g, (m, d, mo, y) =>
    (+mo >= 1 && +mo <= 12 ? `${d}. ${MONTHS.split('|')[mo - 1]} ${y}` : m));
  t = t.replace(new RegExp(`(?<!\\d)(\\d{1,2})\\.\\s*(${MONTHS})(?!\\p{L})`, 'gu'), (m, d, mo) => `${ordinal(+d, 'ého')} ${mo}`);

  // Times: 6:30, 18.45 hod
  t = t.replace(/(?<![\d:])([01]?\d|2[0-4]):([0-5]\d)(?![\d:])/g, (m, h, mi) =>
    cardinal(+h, true) + (+mi ? ` ${+mi < 10 ? 'nula ' : ''}${cardinal(+mi, true)}` : ' hodin'));

  // Karel IV., Jan XXIII. (a name followed by a numeral)
  t = t.replace(/(\p{Lu}\p{Ll}+) ([IVXLC]+)\.(?=(\s*$)|)/gu, (m, name, r, end) => {
    const n = roman(r);
    return n ? `${name} ${ordinal(n)}${end !== undefined ? '.' : ''}` : m;
  });
  t = t.replace(/(?<![\p{L}\p{N}])([IVXLC]+)\.(?= \p{Ll})/gu, (m, r) => (roman(r) ? `${roman(r)}.` : m));
  t = t.replace(/^(\s*(?:Kapitola|Část|Díl|Kniha|Oddíl)\s+)([IVXLC]+)(?=\W|$)/iu, (m, w, r) => (roman(r) ? w + roman(r) : m));
  if (/^\s*[IVXLC]+\.?\s*$/.test(t)) { const n = roman(t.replace(/[.\s]/g, '')); if (n) return cardinal(n) + '.'; }

  for (const [re, fn] of ABBR_RE) t = t.replace(re, fn);

  // Ordinals: "v 19. století", "3. kapitola"
  t = t.replace(/(?<![\d,.])(\d{1,3})\.(?= (\p{Ll}+))/gu, (m, d, noun, at, all) => {
    const before = all.slice(0, at).match(/(\p{L}+)\s*$/u)?.[1]?.toLowerCase();
    let end = 'ý';
    if (/^(století|patro|místo|výročí|pololetí)$/.test(noun)) end = 'é';
    if (/^(století|patře|místě|roce|dni|ročníku|kole)$/.test(noun) && /^(v|ve|na|po|o)$/.test(before ?? '')) end = 'ém';
    if (/^(století|patra|místa|roku|dne|ročníku|kola)$/.test(noun) && !/^(v|ve|na|po|o)$/.test(before ?? '') && (noun !== 'století' || /^(od|do|z|ze|během|počátku|konce|konci|polovině|začátku)$/.test(before ?? ''))) end = 'ého';
    if (end === 'ý' && /a$/.test(noun)) end = 'á';
    return ordinal(+d, end);
  });

  t = t.replace(/(\d+)\s*[-–—]\s*(?=\d)/g, '$1 až ');
  t = t.replace(/(\d)\s*%/g, '$1 procent').replace(/§\s*(?=\d)/g, 'paragraf ').replace(/\s&\s/g, ' a ');
  t = t.replace(/(\d+),(\d+)/g, (m, a, b) => {
    const n = +a;
    const zeros = b.match(/^0*/)[0].length;
    const frac = [...Array(Math.min(zeros, b.length)).fill('nula'), ...(+b ? [cardinal(+b)] : [])].join(' ');
    return `${n === 1 ? 'jedna' : cardinal(n, true)} ${n === 1 || n === 0 ? 'celá' : n < 5 ? 'celé' : 'celých'} ${frac}`;
  });
  t = t.replace(/\d+/g, (d, at, all) => {
    const n = +d;
    if (d.length > 1 && d[0] === '0' || d.length > 12) return [...d].map((c) => ONES[+c]).join(' ');
    const next = all.slice(at + d.length).match(/^ (\p{Ll}+)/u)?.[1] ?? '';
    if (d.length === 4 && n >= 1100 && n < 2000 && !/^(korun|lidí|metrů|kilometrů|kilogramů|kusů)$/.test(next)) return year(n);
    return cardinal(n, /[yeě]$/.test(next));
  });
  // A word glued to a preceding number ("5km") needs its space back.
  return t.replace(/\s+/g, ' ').trim();
}
