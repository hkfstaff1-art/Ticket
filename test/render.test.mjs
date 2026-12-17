/**
 * Le ticket dessiné doit contenir un QR lisible, y compris réduit (compression WhatsApp),
 * et ne jamais interpréter le nom du client comme du code.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import jsQR from 'jsqr';
import { buildTicketSvg } from '../src/ticket-svg.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const fonts = readdirSync(join(ROOT, 'public/fonts')).filter((f) => f.endsWith('.ttf')).map((f) => readFileSync(join(ROOT, 'public/fonts', f)));
const mascot = readFileSync(join(ROOT, 'public/img/mascotte/10_joie.svg'), 'utf8');
const settings = {
  event_name: 'La Dernière Vague', event_tagline: "Beach party de fin d'année", organizer: 'HKF Staff Group',
  event_date: 'Samedi 20 décembre 2026', event_time: 'Dès 14h00', event_place: 'Plage de Fidjrossè', currency: 'FCFA',
};

await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));

function ticket(type) {
  return {
    code: 'DV-7KQ4-M9XA', serial: 42, type, price: type === 'couple' ? 5000 : 3000, status: 'valid',
    holder_name: 'Aïcha KOUDJO', partner_name: type === 'couple' ? 'Rodrigue AHO' : null,
    qr_payload: `HKF1.DV-7KQ4-M9XA.42.${type === 'couple' ? 'C' : 'S'}.${crypto.randomBytes(64).toString('base64url')}`,
    fp: crypto.createHash('sha256').update('fp|DV-7KQ4-M9XA').digest('hex'),
  };
}

for (const type of ['solo', 'couple']) {
  for (const width of [2000, 900]) {
    test(`QR lisible sur le ticket ${type} à ${width} px`, () => {
      const t = ticket(type);
      const r = new Resvg(buildTicketSvg(t, settings, { mascot }), {
        font: { fontBuffers: fonts, defaultFontFamily: 'DM Sans' },
        fitTo: { mode: 'width', value: width },
        background: '#ffffff',
      });
      const img = r.render();
      const q = jsQR(new Uint8ClampedArray(img.pixels), img.width, img.height);
      assert.ok(q, 'QR non décodé');
      assert.equal(q.data, t.qr_payload);
    });
  }
}

test('le nom du titulaire est échappé dans le SVG', () => {
  const svg = buildTicketSvg({ ...ticket('solo'), holder_name: '<script>alert(1)</script>' }, settings, { mascot });
  assert.ok(!svg.includes('<script>'));
});

test('empreinte identique au calcul du serveur (12 couleurs dérivées de sha256("fp|code"))', () => {
  const palette = ['#002946', '#66BD45', '#FF7A59', '#FFC857', '#2A9D8F', '#8E44AD', '#E63946', '#0A84FF'];
  const fp = crypto.createHash('sha256').update('fp|DV-7KQ4-M9XA').digest();
  const svg = buildTicketSvg(ticket('solo'), settings, { mascot });
  const row = [...svg.matchAll(/<rect x="(\d+)" y="664" width="17" height="17" rx="4" fill="(#[0-9A-F]{6})"\/>/g)].map((m) => m[2]);
  assert.deepEqual(row, Array.from({ length: 12 }, (_, i) => palette[fp[i] % 8]));
});

test('ticket papier : « HKF Staff Group – » et zone à remplir à la main, QR lisible, aucun nom imprimé', () => {
  const t = { ...ticket('couple'), kind: 'papier', holder_name: '', partner_name: null };
  const svg = buildTicketSvg(t, settings, { mascot });
  assert.ok(svg.includes('HKF Staff Group –'));
  assert.ok(svg.includes('HKF STAFF GROUP PRÉSENTE'));
  assert.ok(buildTicketSvg(t, settings, { mascot, print: true }).includes('rx="0"')); // coins droits pour la coupe
  assert.ok(svg.includes('stroke-dasharray'));
  assert.ok(svg.includes('Ticket papier'));
  assert.ok(!svg.includes('Aïcha'));
  const r = new Resvg(svg, { font: { fontBuffers: fonts, defaultFontFamily: 'DM Sans' }, fitTo: { mode: 'width', value: 1400 }, background: '#ffffff' });
  const img = r.render();
  const q = jsQR(new Uint8ClampedArray(img.pixels), img.width, img.height);
  assert.equal(q && q.data, t.qr_payload);
  if (process.env.SESAME_PREVIEW) writeFileSync(process.env.SESAME_PREVIEW, img.asPng());
});

test('QR en adresse web (page publique + données signées) lisible à la taille imprimée : 13,8 cm à 150 dpi', () => {
  const t = { ...ticket('couple'), kind: 'papier', holder_name: '' };
  t.qr_payload = `https://billetterie.hkfstaff.com/e#${t.qr_payload}`;
  const svg = buildTicketSvg(t, settings, { mascot, print: true });
  const r = new Resvg(svg, { font: { fontBuffers: fonts, defaultFontFamily: 'DM Sans' }, fitTo: { mode: 'width', value: 815 }, background: '#ffffff' });
  const img = r.render();
  const q = jsQR(new Uint8ClampedArray(img.pixels), img.width, img.height);
  assert.equal(q && q.data, t.qr_payload);
});
