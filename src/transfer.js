// One file holding a book, its chapters and its audio, for moving between devices.
import dbp, { audioRun } from './db.js';
const MAGIC = 'NAHLAS1\n';

export async function pack(book, segs, durs) {
  const db = await dbp;
  const pdf = await db.get('pdf', book.id);
  const audio = [], blobs = [];
  if (book.voice !== 'device') {
    for (let a = 0; a < segs.length; a += 200) {
      const have = [];
      for (let i = a; i < Math.min(a + 200, segs.length); i++) if (durs[i]) have.push(i);
      if (!have.length) continue;
      const parts = await audioRun(book.id, book.voice, a, a + 199);
      have.forEach((i, n) => audio.push([i, parts[n].byteLength, durs[i]]));
      blobs.push(new Blob(parts));
    }
  }
  const cover = book.cover ? [...new Uint8Array(await book.cover.arrayBuffer())] : null;
  const head = new TextEncoder().encode(JSON.stringify({ book: { ...book, cover }, segs, audio, pdf: pdf.size }));
  return new Blob([MAGIC, new Uint32Array([head.length]), head, pdf, ...blobs], { type: 'application/octet-stream' });
}

export async function isPack(file) { return (await file.slice(0, 8).text()) === MAGIC; }

export async function unpack(file, onProgress) {
  const n = new Uint32Array(await file.slice(8, 12).arrayBuffer())[0];
  const { book, segs, audio, pdf } = JSON.parse(await file.slice(12, 12 + n).text());
  if (!Array.isArray(segs) || !Array.isArray(book?.chapters)) throw new Error('bad pack');
  let at = 12 + n;
  if (file.size !== at + pdf + audio.reduce((s, a) => s + a[1], 0)) throw new Error('truncated pack');
  book.id = crypto.randomUUID();
  book.added = Date.now();
  book.cover = book.cover && new Blob([new Uint8Array(book.cover)], { type: 'image/jpeg' });
  const db = await dbp;
  await db.put('pdf', new Blob([await file.slice(at, at + pdf).arrayBuffer()], { type: 'application/pdf' }), book.id);
  await db.put('text', segs, book.id);
  at += pdf;
  for (let a = 0; a < audio.length; a += 100) {
    const part = audio.slice(a, a + 100), size = part.reduce((s, x) => s + x[1], 0);
    const buf = new Uint8Array(await file.slice(at, at + size).arrayBuffer());
    const tx = db.transaction(['audio', 'dur'], 'readwrite');
    let o = 0;
    for (const [i, len, d] of part) {
      tx.objectStore('audio').put(buf.slice(o, o += len), [book.id, book.voice, i]);
      tx.objectStore('dur').put(d, [book.id, book.voice, i]);
    }
    await tx.done;
    at += size;
    onProgress?.((a + part.length) / audio.length);
  }
  await db.put('books', book); // last, so a failed import never shows up half finished
  return book;
}

export async function save(blob, name) {
  const file = new File([blob], name, { type: blob.type });
  if (/iPad|iPhone|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1 && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
