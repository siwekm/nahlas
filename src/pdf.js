import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const root = new URL(import.meta.env.BASE_URL + 'pdf/', location.href).href;

export async function openPdf(blob) {
  return pdfjs.getDocument({
    data: await blob.arrayBuffer(), isEvalSupported: false,
    cMapUrl: root + 'cmaps/', cMapPacked: true, standardFontDataUrl: root + 'standard_fonts/', wasmUrl: root + 'wasm/', iccUrl: root + 'iccs/',
  }).promise;
}

export async function cover(pdf) {
  const page = await pdf.getPage(1);
  const vp = page.getViewport({ scale: 1 });
  const v = page.getViewport({ scale: 480 / vp.width });
  const c = Object.assign(document.createElement('canvas'), { width: v.width, height: Math.min(v.height, 900) });
  await page.render({ canvas: c, viewport: v }).promise;
  return new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
}
