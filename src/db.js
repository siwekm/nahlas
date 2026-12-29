import { openDB } from 'idb';

const db = openDB('nahlas', 1, {
  upgrade(d) {
    d.createObjectStore('books', { keyPath: 'id' }); // title, chapters, position, cover
    d.createObjectStore('text'); // book id -> sentences
    d.createObjectStore('pdf'); // book id -> Blob
    d.createObjectStore('audio'); // [book, voice, sentence] -> mp3 bytes
    d.createObjectStore('dur'); // same key -> seconds
    d.createObjectStore('voice'); // [file, part] -> bytes, 'done:file' -> size
    d.createObjectStore('kv');
  },
});
export default db;

export const span = (book, voice, from = 0, to = 1e9) => IDBKeyRange.bound([book, voice, from], [book, voice, to]);
const allOf = (book) => IDBKeyRange.bound([book], [book, []]);

export async function removeAudio(book) {
  const tx = (await db).transaction(['audio', 'dur'], 'readwrite');
  tx.objectStore('audio').delete(allOf(book));
  tx.objectStore('dur').delete(allOf(book));
  await tx.done;
}

export async function removeBook(id) {
  await removeAudio(id);
  const tx = (await db).transaction(['books', 'text', 'pdf'], 'readwrite');
  for (const s of ['books', 'text', 'pdf']) tx.objectStore(s).delete(id);
  await tx.done;
}

export async function saveAudio(book, voice, i, mp3, d) {
  const tx = (await db).transaction(['audio', 'dur'], 'readwrite');
  tx.objectStore('audio').put(mp3, [book, voice, i]);
  tx.objectStore('dur').put(d, [book, voice, i]);
  await tx.done;
}

/** Bytes on this device: { voice, books: { id: { pdf, audio } } } */
export async function usage() {
  const tx = (await db).transaction(['voice', 'dur', 'pdf']);
  const v = tx.objectStore('voice'), d = tx.objectStore('dur'), p = tx.objectStore('pdf');
  const [vk, vv, dk, dv, pk, pv] = await Promise.all([v.getAllKeys(IDBKeyRange.bound('done:', 'done:\uffff')), v.getAll(IDBKeyRange.bound('done:', 'done:\uffff')), d.getAllKeys(), d.getAll(), p.getAllKeys(), p.getAll()]);
  const books = {};
  pk.forEach((id, i) => { books[id] = { pdf: pv[i].size, audio: 0 }; });
  dk.forEach(([id], i) => { if (books[id]) books[id].audio += dv[i] * 8000; }); // 64 kbit/s MP3
  return { voice: vk.length ? vv.reduce((a, b) => a + b, 0) : 0, books };
}

export async function removeVoice() { await (await db).clear('voice'); }

/** Characters this device sent to Google in a month ('2026-12'). */
export async function spent(month) { return (await (await db).get('kv', 'google:' + month)) ?? 0; }
export async function spend(month, n, limit) {
  const tx = (await db).transaction('kv', 'readwrite'), now = (await tx.store.get('google:' + month)) ?? 0;
  if (n < 0 || now + n <= limit) await tx.store.put(Math.max(0, now + n), 'google:' + month);
  await tx.done;
  if (n > 0 && now + n > limit) throw new Error('cloud-limit');
}

/** Sparse array: sentence -> seconds, for everything already prepared. */
export async function durations(book, voice) {
  const tx = (await db).transaction('dur');
  const [k, v] = await Promise.all([tx.store.getAllKeys(span(book, voice)), tx.store.getAll(span(book, voice))]);
  const out = [];
  k.forEach((key, n) => { out[key[2]] = v[n]; });
  return out;
}

export async function audioRun(book, voice, from, to) {
  return (await db).getAll('audio', span(book, voice, from, to));
}
