/**
 * Rendu des tickets dans le navigateur : SVG → PNG avec resvg (WebAssembly) et les polices embarquées.
 * Résultat identique quel que soit l'appareil (polices et moteur de rendu fournis par l'application).
 * Exposé en global : window.SesameTicket
 */
import { initWasm, Resvg } from '@resvg/resvg-wasm';
import { buildTicketSvg, W } from './ticket-svg.js';

const FONTS = [
  '/fonts/DMSans_500Medium.ttf',
  '/fonts/DMSans_700Bold.ttf',
  '/fonts/DMSans_900Black.ttf',
  '/fonts/Fraunces_700Bold.ttf',
  '/fonts/Fraunces_900Black_Italic.ttf',
];

let ready = null;
let fontBuffers = [];
let mascot = '';

async function bytes(url) {
  const r = await fetch(url, { credentials: 'same-origin' });
  if (!r.ok) throw new Error(`Chargement impossible : ${url}`);
  return new Uint8Array(await r.arrayBuffer());
}

function init() {
  ready ||= (async () => {
    const [wasm, svg, ...fonts] = await Promise.all([
      bytes('/build/resvg.wasm'),
      fetch('/img/mascotte/10_joie.svg').then((r) => r.text()),
      ...FONTS.map(bytes),
    ]);
    await initWasm(wasm);
    mascot = svg;
    fontBuffers = fonts;
  })().catch((e) => {
    ready = null;
    throw e;
  });
  return ready;
}

/** @returns {Promise<Blob>} PNG du ticket */
async function renderPng(ticket, settings, { width = W, specimen = false, print = false } = {}) {
  await init();
  const svg = buildTicketSvg(ticket, settings, { specimen, mascot, print });
  const r = new Resvg(svg, {
    font: { fontBuffers, defaultFontFamily: 'DM Sans', loadSystemFonts: false },
    fitTo: { mode: 'width', value: width },
  });
  const img = r.render();
  const png = img.asPng();
  img.free?.();
  r.free?.();
  return new Blob([png], { type: 'image/png' });
}

window.SesameTicket = { renderPng, init };
