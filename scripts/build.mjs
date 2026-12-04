// Construit les fichiers front-end générés (public/build, public/vendor). Lancé par `npm run build`.
import { build } from 'esbuild';
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

mkdirSync(join(root, 'public/build'), { recursive: true });
mkdirSync(join(root, 'public/vendor'), { recursive: true });

await build({
  entryPoints: [join(root, 'src/ticket-client.js')],
  outfile: join(root, 'public/build/ticket.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2020', 'safari15'],
  minify: true,
  legalComments: 'none',
});
copyFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm'), join(root, 'public/build/resvg.wasm'));
copyFileSync(require.resolve('jsqr/dist/jsQR.js'), join(root, 'public/vendor/jsQR.js'));
console.log('Build OK : public/build/ticket.js, public/build/resvg.wasm, public/vendor/jsQR.js');
