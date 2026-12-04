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

// Icônes de l'application installable (PWA), dessinées à partir du logo
{
  const { initWasm, Resvg } = await import('@resvg/resvg-wasm');
  const { readFileSync, writeFileSync } = await import('node:fs');
  await initWasm(readFileSync(join(root, 'public/build/resvg.wasm')));
  const logo = readFileSync(join(root, 'public/img/logo-sesame.svg'), 'utf8')
    .replace(/<\?xml[^>]*>/, '').replace(/<title>[\s\S]*?<\/title>/, '');
  const inner = logo.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  // Fond marine, logo centré ; `pad` = marge (la zone sûre des icônes « maskable » est le cercle central de 80 %)
  const icon = (size, pad, radius) => {
    const s = 64 * (1 - 2 * pad);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}">
      <rect width="64" height="64" rx="${radius}" fill="#002946"/>
      <svg x="${64 * pad}" y="${64 * pad}" width="${s}" height="${s}" viewBox="0 0 64 64">${inner}</svg></svg>`;
    return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  };
  mkdirSync(join(root, 'public/build/icons'), { recursive: true });
  writeFileSync(join(root, 'public/build/icons/icon-192.png'), icon(192, 0.12, 14));
  writeFileSync(join(root, 'public/build/icons/icon-512.png'), icon(512, 0.12, 14));
  writeFileSync(join(root, 'public/build/icons/maskable-512.png'), icon(512, 0.2, 0));
  writeFileSync(join(root, 'public/build/icons/apple-touch-icon.png'), icon(180, 0.14, 0));
  console.log('Icônes PWA : public/build/icons/');
}
