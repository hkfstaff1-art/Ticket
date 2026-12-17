/**
 * Affiche « La Dernière Vague » (HKF Staff Group), dans le style des tickets Sésame.
 * Usage : node scripts/affiche.mjs <dossier de sortie> [chemin du logo HKF (png)]
 * Produit affiche.svg, affiche-1080x1350.png (réseaux sociaux) et affiche-2160x2700.png (haute définition / impression).
 */
import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { initWasm, Resvg } from '@resvg/resvg-wasm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const OUT = process.argv[2] || join(ROOT, 'affiche');
const LOGO = process.argv[3];

const E = {
  organizer: 'HKF STAFF GROUP',
  title1: 'La Dernière',
  title2: 'Vague',
  tagline: 'Beach party de fin d’année',
  date: 'Sam. 02 janv. 2027',
  place: 'Plage de Fidjrossè',
  time: 'Dès 14h00',
  solo: '3 000 F',
  couple: '5 000 F',
  activities: ['Jeux', 'Prise de contact', 'Repas', 'Boisson', 'Musique', 'Danse', 'Bonne ambiance'],
  services: ['Publicité', 'Événementiel', 'Recrutement', 'Développement commercial'],
  address: ['Godomey, derrière l’Église catholique', 'Ste Thérèse de l’Enfant Jésus'],
  phone: '01 54 58 44 13',
  socials: [['Facebook', 'HKF STAFF'], ['Instagram', 'hkfstaff'], ['TikTok', 'HKF STAFF'], ['Site', 'hkfstaff.com']],
  slogan: 'S’informer pour se former',
};

const W = 1080;
const H = 1350;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function inlineSvg(svg, x, y, w, h) {
  return svg
    .replace(/<\?xml[^>]*>/, '')
    .replace(/<metadata[\s\S]*?<\/metadata>/g, '')
    .replace(/\sxmlns:c2pa="[^"]*"/, '')
    .replace(/<svg\b[^>]*?>/, (tag) => tag.replace(/\swidth="[^"]*"/, '').replace(/\sheight="[^"]*"/, '').replace(/\sstyle="[^"]*"/, '')
      .replace('<svg', `<svg x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMax meet"`));
}

/** Palmier en silhouette : tronc courbé + palmes. (x, y) = pied du tronc. */
function palm(x, y, h, lean, color, flip = 1) {
  const tx = x + lean * flip;
  const ty = y - h;
  let s = `<path d="M${x - 14} ${y} C ${x - 10} ${y - h * 0.45}, ${tx - 30 * flip} ${ty + h * 0.3}, ${tx - 7} ${ty} L ${tx + 7} ${ty} C ${tx - 16 * flip} ${ty + h * 0.32}, ${x + 6} ${y - h * 0.45}, ${x + 14} ${y} Z" fill="${color}"/>`;
  for (let i = 0; i < 7; i++) {
    const a = (-170 + i * 27) * (Math.PI / 180);
    const len = 150 + (i % 2) * 40;
    const ex = tx + Math.cos(a) * len * flip;
    const ey = ty + Math.sin(a) * len * 0.55 + 70;
    const mx = tx + Math.cos(a) * len * 0.5 * flip;
    const my = ty + Math.sin(a) * len * 0.5 - 18;
    s += `<path d="M${tx} ${ty} Q ${mx} ${my - 22}, ${ex} ${ey} Q ${mx + 6} ${my + 14}, ${tx} ${ty + 8} Z" fill="${color}"/>`;
  }
  return s + `<circle cx="${tx}" cy="${ty + 6}" r="11" fill="${color}"/><circle cx="${tx + 14 * flip}" cy="${ty + 14}" r="9" fill="${color}"/>`;
}

function infoCard(x, label, value, w) {
  return `<g transform="translate(${x} 948)">
    <rect width="${w}" height="112" rx="22" fill="#ffffff"/>
    <rect width="${w}" height="8" rx="4" fill="#66BD45"/>
    <text x="${w / 2}" y="44" text-anchor="middle" font-family="DM Sans" font-weight="700" font-size="20" letter-spacing="5" fill="#5C6B7A">${esc(label)}</text>
    <text x="${w / 2}" y="86" text-anchor="middle" font-family="DM Sans" font-weight="900" font-size="${value.length > 17 ? 27 : 30}" fill="#002946">${esc(value)}</text>
  </g>`;
}

function build({ mascot, logoHref }) {
  const acts = E.activities.join('  ·  ');
  const services = E.services.map((s, i) => `<text x="60" y="${1262 + i * 24}" font-family="DM Sans" font-weight="500" font-size="19" fill="#002946">• ${esc(s)}</text>`).join('');
  const socials = E.socials.map(([k, v], i) => `<text x="790" y="${1262 + i * 24}" font-family="DM Sans" font-weight="500" font-size="18" fill="#5C6B7A">${esc(k)} : <tspan font-weight="700" fill="#002946">${esc(v)}</tspan></text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#011526"/><stop offset="0.35" stop-color="#002946"/><stop offset="0.6" stop-color="#0A4A7D"/>
      <stop offset="0.84" stop-color="#E0866A"/><stop offset="1" stop-color="#FFC857"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#FFC857" stop-opacity="0.7"/><stop offset="0.55" stop-color="#FF7A59" stop-opacity="0.22"/><stop offset="1" stop-color="#FF7A59" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="sun" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFE7A0"/><stop offset="0.6" stop-color="#FFB25B"/><stop offset="1" stop-color="#FF7A59"/></linearGradient>
    <linearGradient id="gold" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFE08A"/><stop offset="1" stop-color="#FF9F43"/></linearGradient>
    <linearGradient id="sand" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6DFAE"/><stop offset="1" stop-color="#E2BE7E"/></linearGradient>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0A4A7D"/><stop offset="1" stop-color="#06365C"/></linearGradient>
    <clipPath id="aboveSea"><rect width="${W}" height="742"/></clipPath>
    <clipPath id="logoCrop"><rect width="870" height="720"/></clipPath>
  </defs>

  <!-- Ciel, soleil couchant, mer -->
  <rect width="${W}" height="${H}" fill="url(#sky)"/>
  ${Array.from({ length: 40 }, (_, i) => `<circle cx="${(i * 263) % W}" cy="${20 + ((i * 97) % 330)}" r="${1 + (i % 3) * 0.7}" fill="#ffffff" opacity="${0.25 + (i % 4) * 0.12}"/>`).join('')}
  <circle cx="540" cy="742" r="380" fill="url(#glow)"/>
  <circle cx="540" cy="742" r="190" fill="url(#sun)" clip-path="url(#aboveSea)"/>
  <rect y="742" width="${W}" height="${H - 742}" fill="url(#sea)"/>
  <path d="M0 790 C 180 770, 360 812, 560 788 S 900 768, 1080 796 V${H} H0 Z" fill="#0D5C8F" opacity="0.85"/>
  <path d="M0 850 C 220 826, 430 872, 660 846 S 960 828, 1080 852 V${H} H0 Z" fill="#0F6E9E" opacity="0.7"/>
  ${[0, 1, 2, 3, 4].map((i) => `<rect x="${430 + i * 22}" y="${758 + i * 17}" width="${220 - i * 44}" height="5" rx="2.5" fill="#FFC857" opacity="${0.6 - i * 0.1}"/>`).join('')}
  <path d="M700 790 q 30 -12 60 0 M180 812 q 26 -10 52 0 M880 836 q 30 -12 60 0" stroke="#ffffff" stroke-opacity="0.35" stroke-width="3" fill="none" stroke-linecap="round"/>

  <!-- Plage, palmiers, mascotte -->
  <path d="M0 935 C 220 880, 520 900, 760 870 S 1000 860, 1080 880 V${H} H0 Z" fill="url(#sand)"/>
  ${palm(70, 945, 330, 60, '#011526')}
  ${palm(1030, 930, 290, 50, '#011526', -1)}
  ${inlineSvg(mascot, 720, 560, 330, 350)}

  <!-- En-tête : logo HKF Staff Group -->
  ${logoHref ? `<svg x="44" y="28" width="124" height="103" viewBox="100 0 870 720"><image width="1071" height="959" href="${logoHref}" clip-path="url(#logoCrop)" transform="translate(0 0)"/></svg>` : ''}
  <text x="176" y="78" font-family="DM Sans" font-weight="900" font-size="30" letter-spacing="2" fill="#ffffff">HKF STAFF <tspan fill="#66BD45">GROUP</tspan></text>
  <text x="176" y="108" font-family="DM Sans" font-weight="500" font-size="17" letter-spacing="1" fill="#CFE3F2">${esc(E.slogan)}</text>

  <line x1="48" y1="201" x2="128" y2="201" stroke="#66BD45" stroke-width="3"/>
  <line x1="952" y1="201" x2="1032" y2="201" stroke="#66BD45" stroke-width="3"/>
  <text x="540" y="209" text-anchor="middle" font-family="DM Sans" font-weight="700" font-size="24" letter-spacing="5" fill="#66BD45">${esc(E.organizer)} VOUS PRÉSENTE</text>

  <!-- Titre -->
  <text x="540" y="350" text-anchor="middle" font-family="Fraunces" font-weight="900" font-style="italic" font-size="128" fill="#ffffff">${esc(E.title1)}</text>
  <text x="540" y="540" text-anchor="middle" font-family="Fraunces" font-weight="900" font-style="italic" font-size="220" fill="url(#gold)">${esc(E.title2)}</text>
  <rect x="290" y="580" width="500" height="64" rx="32" fill="#ffffff" fill-opacity="0.14" stroke="#ffffff" stroke-opacity="0.45" stroke-width="2"/>
  <text x="540" y="623" text-anchor="middle" font-family="DM Sans" font-weight="700" font-size="30" fill="#ffffff">${esc(E.tagline)}</text>

  <!-- Infos pratiques -->
  ${infoCard(48, 'DATE', E.date, 316)}
  ${infoCard(382, 'LIEU', E.place, 316)}
  ${infoCard(716, 'HEURE', E.time, 316)}

  <!-- Entrée -->
  <text x="540" y="1104" text-anchor="middle" font-family="DM Sans" font-weight="700" font-size="20" letter-spacing="5" fill="#002946">ENTRÉE</text>
  <rect x="150" y="1118" width="370" height="62" rx="31" fill="#66BD45"/>
  <text x="335" y="1160" text-anchor="middle" font-family="DM Sans" font-weight="900" font-size="29" fill="#ffffff">PASS SOLO · ${esc(E.solo)}</text>
  <rect x="560" y="1118" width="370" height="62" rx="31" fill="#FF7A59"/>
  <text x="745" y="1160" text-anchor="middle" font-family="DM Sans" font-weight="900" font-size="29" fill="#ffffff">PASS COUPLE · ${esc(E.couple)}</text>

  <!-- Programme -->
  <rect y="1196" width="${W}" height="40" fill="#002946"/>
  <text x="540" y="1223" text-anchor="middle" font-family="DM Sans" font-weight="700" font-size="20" letter-spacing="1" fill="#FFC857">${esc(acts)}</text>

  <!-- Pied : services, contact, réseaux -->
  <rect y="1236" width="${W}" height="${H - 1236}" fill="#ffffff"/>
  ${services}
  <line x1="372" y1="1252" x2="372" y2="1336" stroke="#DCE3EA" stroke-width="2"/>
  <text x="396" y="1264" font-family="DM Sans" font-weight="700" font-size="19" fill="#002946">${esc(E.address[0])}</text>
  <text x="396" y="1288" font-family="DM Sans" font-weight="500" font-size="19" fill="#002946">${esc(E.address[1])}</text>
  <circle cx="410" cy="1318" r="14" fill="#25D366"/>
  <text x="410" y="1324" text-anchor="middle" font-family="DM Sans" font-weight="900" font-size="15" fill="#ffffff">W</text>
  <text x="432" y="1326" font-family="DM Sans" font-weight="900" font-size="24" fill="#002946">${esc(E.phone)}</text>
  <line x1="766" y1="1252" x2="766" y2="1336" stroke="#DCE3EA" stroke-width="2"/>
  ${socials}
</svg>`;
}

await initWasm(readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
const fonts = readdirSync(join(ROOT, 'public/fonts')).filter((f) => f.endsWith('.ttf')).map((f) => readFileSync(join(ROOT, 'public/fonts', f)));
const mascot = readFileSync(join(ROOT, 'public/img/mascotte/02_salut.svg'), 'utf8');
const logoHref = LOGO ? 'data:image/png;base64,' + readFileSync(LOGO).toString('base64') : '';
const svg = build({ mascot, logoHref });
mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'affiche.svg'), svg);
for (const w of [1080, 2160]) {
  const r = new Resvg(svg, { font: { fontBuffers: fonts, defaultFontFamily: 'DM Sans', loadSystemFonts: false }, fitTo: { mode: 'width', value: w } });
  const img = r.render();
  writeFileSync(join(OUT, `affiche-${w}x${(w * H) / W}.png`), img.asPng());
}
console.log('Affiche générée dans', OUT);
