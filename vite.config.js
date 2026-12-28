import { defineConfig } from 'vite';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const isolate = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' };

// Files loaded by URL at run time (voice runtime, PDF fonts) are copied as they are.
const vendor = [
  ['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.mjs', 'ort/ort-wasm-simd-threaded.asyncify.mjs'],
  ['node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.asyncify.wasm', 'ort/ort-wasm-simd-threaded.asyncify.wasm'],
  ...['cmaps', 'standard_fonts', 'wasm', 'iccs'].map((d) => ['node_modules/pdfjs-dist/' + d, 'pdf/' + d]),
];
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));

const offline = {
  name: 'offline',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const url = decodeURIComponent(req.url.split('?')[0]).slice(1);
      const hit = vendor.find(([, to]) => url === to || url.startsWith(to + '/'));
      if (!hit || url.includes('..')) return next();
      const file = hit[0] + url.slice(hit[1].length);
      if (!fs.existsSync(file)) return next();
      res.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : /\.m?js$/.test(file) ? 'text/javascript' : 'application/octet-stream');
      for (const [k, v] of Object.entries(isolate)) res.setHeader(k, v);
      fs.createReadStream(file).pipe(res);
    });
  },
  closeBundle() {
    if (!fs.existsSync('dist/index.html')) return;
    for (const [from, to] of vendor) fs.cpSync(from, 'dist/' + to, { recursive: true });
    // The bundler also emits its own copy of the runtime; ours is the one in use.
    for (const f of walk('dist/assets')) if (/ort-wasm.*\.wasm$/.test(f)) fs.rmSync(f);
    const files = walk('dist').map((f) => path.relative('dist', f).replaceAll('\\', '/')).filter((f) => f !== 'sw.js' && !/LICENSE|\.map$/.test(f));
    const hash = crypto.createHash('sha256');
    for (const f of files) hash.update(f).update(fs.readFileSync('dist/' + f));
    const sw = fs.readFileSync('public/sw.js', 'utf8').replace("'__VERSION__'", JSON.stringify(hash.digest('hex').slice(0, 12))).replace('/*__FILES__*/', files.map((f) => JSON.stringify(f)).join(','));
    fs.writeFileSync('dist/sw.js', sw);
    fs.writeFileSync('dist/.nojekyll', '');
  },
};

export default defineConfig({
  base: './',
  plugins: [offline],
  build: { target: 'safari16.4', chunkSizeWarningLimit: 2000 },
  worker: { format: 'es' },
  server: { headers: isolate },
  optimizeDeps: { exclude: ['onnxruntime-web'] },
});
