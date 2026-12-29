# Nahlas

Reads PDF books aloud in Czech and English on an iPad or computer, with no internet after setup.

Open it: https://siwekm.github.io/nahlas/

## What it does

- Finds chapters from the PDF's bookmarks or headings. You can rename, add, move, join and skip them.
- Shows the real page or a plain-text view, and marks the sentence being read. Tap any sentence to jump there.
- Play, pause, 15 seconds back and forward, previous and next chapter, speed, sleep timer.
- Downloads a chapter or a whole book for offline listening. Saves chapters as MP3.
- Free voices run on the device, and books are never uploaded.
- Optional Google voices sound more natural. They use your own Google key, and Google receives the text being prepared.

## Put it online

`npm install`, then `npm run build`. Upload the `dist` folder to any static host with HTTPS. HTTPS is required: without it an iPad cannot store the app offline. The live copy is the `gh-pages` branch, which holds the contents of `dist`.

## Install on an iPad

1. Open the address in Safari.
2. Tap Share, then Add to Home Screen.
3. Open Nahlas from its icon. Do this before adding books, because Safari and the Home Screen app keep separate storage.
4. Add a PDF, tap Play and download the voice (about 400 MB, once, on Wi-Fi).
5. Open Chapters and tap Download whole book. Keep the app open until it finishes.

To let a computer do the slow part: prepare the book there, choose Options, Save .nahlas file, send it to the iPad (iCloud Drive, or a cable), then Add a book on the iPad and pick that file.

## Storage

Tap the sliders icon in the library to see what the voice and each book take, and to delete the voice. The ⋯ button next to a book removes the book or only its audio. The device's own Settings may not count this data.

## Google voices

Optional. In a book choose Options, Add Google voices, and follow the steps to make a key in Google Cloud. Google requires a payment card. Its Chirp 3 HD voices are free for the first 1 million characters a month (about two books), then $30 per million (prices from December 2026).

Nahlas stops at a monthly limit, by default 950,000 characters. It counts only what this device sent, so lower the limit if you use the key on several devices, and set a budget alert in Google Cloud. The key is kept on the device, is sent only to Google and is never part of a .nahlas file. Restrict it to Cloud Text-to-Speech API.

## Limits

- Scanned PDFs contain pictures, not text. Run OCR on them first.
- Audio takes about 28 MB per hour.

## Development

`npm run dev`, `npm test`. `node test/make-pdf.js samples` writes two sample books.

| File | Job |
| --- | --- |
| `src/extract.js` | PDF text to sentences and chapters |
| `src/czech.js` | Czech numbers, dates and abbreviations as words |
| `src/engine.js`, `src/voice.worker.js` | Voice model on the device |
| `src/google.js` | Google voices, prices and retries |
| `src/sound.js` | Trimming, pauses, MP3 with exact length |
| `src/weights.js`, `public/voice` | Loading the voice with little memory; `tools/make-voice-graphs.py` makes these files |
| `src/prepare.js` | What to synthesize next |
| `src/player.js` | Playback and sync |
| `public/sw.js` | Offline copy of the app |

## Licences

Voice model: [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) by Supertone, OpenRAIL-M, which includes use restrictions. The weights are downloaded from Hugging Face by each device; `public/voice` holds modified model graphs without weights, with the licence and a notice of changes. Also uses pdf.js (Apache-2.0), ONNX Runtime (MIT), lamejs (LGPL-3.0), Literata and Hanken Grotesk (OFL).
