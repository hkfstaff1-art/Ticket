/**
 * Dessin du ticket Sésame (SVG). Module partagé : navigateur (via build) et tests Node.
 * Format horizontal 2000 × 760 px (≈ 17 × 6,4 cm à 300 dpi), talon détachable à droite.
 *
 * Éléments de sécurité visibles sur chaque ticket :
 *  - QR signé Ed25519 (seul élément décisif : vérifié en ligne au scan)
 *  - Code unique + numéro de série
 *  - Nom du titulaire (comparable à l'écran de l'agent)
 *  - « Empreinte » : 12 pastilles colorées dérivées du code (affichées aussi sur le scanner)
 *  - Guilloches (vagues fines) dont la forme est propre à chaque ticket
 *  - Micro-texte répétant le code en bas du ticket
 */
import QRCode from 'qrcode';

export const W = 2000;
export const H = 760;
const STUB_X = 1480;

// Doit rester identique à Security::fingerprintColors (PHP)
const FP_COLORS = ['#002946', '#66BD45', '#FF7A59', '#FFC857', '#2A9D8F', '#8E44AD', '#E63946', '#0A84FF'];

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);

export const fmtMoney = (n) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

export function hexToBytes(hex) {
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) out[i] = parseInt(String(hex || '').slice(i * 2, i * 2 + 2), 16) || 0;
  return out;
}

function fit(text, base, maxWidth, factor) {
  const len = Math.max(1, String(text).length);
  return Math.max(14, Math.min(base, Math.floor(maxWidth / (len * factor))));
}

function truncate(s, max) {
  s = String(s ?? '');
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function placeMascot(svg, x, y, w, h) {
  if (!svg) return '';
  return svg
    .replace(/<\?xml[^>]*>/, '')
    .replace(/<metadata[\s\S]*?<\/metadata>/g, '')
    .replace(/\sxmlns:c2pa="[^"]*"/, '')
    .replace(/<svg\b[^>]*?>/, (tag) =>
      tag
        .replace(/\swidth="[^"]*"/, '')
        .replace(/\sheight="[^"]*"/, '')
        .replace(/\sstyle="[^"]*"/, '')
        .replace('<svg', `<svg x="${x}" y="${y}" width="${w}" height="${h}" preserveAspectRatio="xMidYMax meet"`),
    );
}

function guilloche(fp) {
  let out = '';
  for (let k = 0; k < 7; k++) {
    const amp = 10 + (fp[12 + k] % 28);
    const freq = 0.004 + (fp[19 + k] % 40) / 6000;
    const phase = (fp[26 + (k % 6)] / 255) * Math.PI * 2;
    const baseY = 60 + k * 100 + (fp[k] % 30);
    let d = '';
    for (let x = 0; x <= STUB_X; x += 12) {
      const y = baseY + amp * Math.sin(x * freq + phase) + (amp / 3) * Math.sin(x * freq * 3.1 + phase * 2);
      d += (x === 0 ? 'M' : 'L') + x + ' ' + y.toFixed(1) + ' ';
    }
    out += `<path d="${d}" fill="none" stroke="#ffffff" stroke-opacity="0.07" stroke-width="1.6"/>`;
  }
  return out;
}

function qrBlock(payload, x, y, size) {
  const qr = QRCode.create(payload, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const quiet = 2;
  const cell = size / (n + quiet * 2);
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (qr.modules.get(r, c)) {
        const px = x + (c + quiet) * cell;
        const py = y + (r + quiet) * cell;
        d += `M${px.toFixed(2)} ${py.toFixed(2)}h${cell.toFixed(2)}v${cell.toFixed(2)}h-${cell.toFixed(2)}z`;
      }
    }
  }
  return `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="14" fill="#ffffff"/><path d="${d}" fill="#002946" shape-rendering="crispEdges"/>`;
}

function splitTitle(name) {
  const s = String(name || '').trim();
  const i = s.lastIndexOf(' ');
  if (i <= 0) return ['', s];
  return [s.slice(0, i), s.slice(i + 1)];
}

/**
 * Zone « Titulaire » d'un ticket papier : fond clair (un stylo doit écrire dessus), « HKF Staff Group – » imprimé,
 * puis une ligne pour le nom écrit à la main au moment de la vente. Si un nom a été saisi ensuite, il est imprimé.
 */
function paperHolder(s, holder) {
  const org = String(s.organizer || 'HKF Staff Group');
  const orgW = Math.round(org.length * 34 * 0.6) + 40;
  const lineX = 262 + orgW;
  return `<rect x="84" y="646" width="910" height="88" rx="16" fill="#FFF8EC"/>
    <text x="112" y="700" font-family="DM Sans" font-weight="700" font-size="20" letter-spacing="3" fill="#5C6B7A">TITULAIRE</text>
    <text x="262" y="702" font-family="DM Sans" font-weight="900" font-size="34" fill="#002946">${esc(org)} –</text>
    ${holder
      ? `<text x="${lineX}" y="702" font-family="DM Sans" font-weight="700" font-size="32" fill="#002946">${esc(truncate(holder, 34))}</text>`
      : `<line x1="${lineX}" y1="712" x2="968" y2="712" stroke="#5C6B7A" stroke-width="2.5" stroke-dasharray="3 7" stroke-linecap="round"/>`}`;
}

/**
 * @param {object} t ticket : code, serial, type, price, holder_name, partner_name, status, qr_payload, fp (hex)
 * @param {object} s paramètres de l'événement
 * @param {{specimen?: boolean, mascot?: string, print?: boolean}} opts (print : coins droits, pour la coupe au massicot)
 */
export function buildTicketSvg(t, s, opts = {}) {
  const fp = hexToBytes(t.fp);
  const couple = t.type === 'couple';
  const accent = couple ? '#FF7A59' : '#66BD45';
  const typeLabel = couple ? 'COUPLE' : 'SOLO';
  const persons = couple ? '2 PERSONNES' : '1 PERSONNE';
  const serial = String(t.serial).padStart(4, '0');
  const [line1, line2] = splitTitle(s.event_name);
  const l1Size = fit(line1, 104, 860, 0.56);
  const l2Size = fit(line2, 138, 860, 0.58);
  // Ticket papier (vendu hors application) : pas de nom imprimé, « HKF Staff Group – » + zone claire pour l'écrire à la main
  const paper = t.kind === 'papier';
  const holder = couple && t.partner_name ? `${t.holder_name} & ${t.partner_name}` : t.holder_name || '';
  const holderSize = fit(holder, 34, 1000, 0.55);
  const fpColors = Array.from({ length: 12 }, (_, i) => FP_COLORS[fp[i] % FP_COLORS.length]);
  const micro = Array(40).fill(`HKF·${t.code}·N°${serial}`).join(' · ');

  let perf = '';
  for (let y = 58; y < H - 40; y += 26) perf += `<circle cx="${STUB_X}" cy="${y}" r="5" fill="#000"/>`;

  const infoCol = (x, label, value, maxW) => {
    const v = truncate(value, 40);
    const size = fit(v, 30, maxW, 0.56);
    return `<text x="${x}" y="476" font-family="DM Sans" font-weight="700" font-size="19" letter-spacing="4" fill="${accent}">${esc(label)}</text>
      <text x="${x}" y="514" font-family="DM Sans" font-weight="700" font-size="${size}" fill="#ffffff">${esc(v)}</text>`;
  };

  const fpRow = fpColors.map((c, i) => `<rect x="${1604 + i * 23}" y="664" width="17" height="17" rx="4" fill="${c}"/>`).join('');

  const stampColor = opts.specimen ? '#FFC857' : '#E63946';
  const stamp =
    t.status === 'revoked' || opts.specimen
      ? `<g transform="translate(${W / 2 - 100} ${H / 2}) rotate(-14)">
          <rect x="-430" y="-95" width="860" height="190" rx="26" fill="none" stroke="${stampColor}" stroke-width="14"/>
          <text x="0" y="45" text-anchor="middle" font-family="DM Sans" font-weight="900" font-size="130" letter-spacing="12" fill="${stampColor}">${opts.specimen ? 'SPÉCIMEN' : 'ANNULÉ'}</text>
        </g>`
      : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <mask id="tkShape">
      <rect width="${W}" height="${H}" rx="${opts.print ? 0 : 38}" fill="#fff"/>
      <circle cx="${STUB_X}" cy="0" r="30" fill="#000"/>
      <circle cx="${STUB_X}" cy="${H}" r="30" fill="#000"/>
      ${perf}
    </mask>
    <linearGradient id="tkSky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#011526"/>
      <stop offset="0.38" stop-color="#002946"/>
      <stop offset="0.52" stop-color="#0A4A7D"/>
      <stop offset="0.585" stop-color="#E0866A"/>
      <stop offset="0.6" stop-color="#0A4A7D"/>
      <stop offset="1" stop-color="#012440"/>
    </linearGradient>
    <radialGradient id="tkGlow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#FFC857" stop-opacity="0.55"/>
      <stop offset="0.6" stop-color="#FF7A59" stop-opacity="0.18"/>
      <stop offset="1" stop-color="#FF7A59" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="tkSun" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#FFE7A0"/>
      <stop offset="0.6" stop-color="#FFB25B"/>
      <stop offset="1" stop-color="#FF7A59"/>
    </linearGradient>
    <linearGradient id="tkGold" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#FFE08A"/>
      <stop offset="1" stop-color="#FF9F43"/>
    </linearGradient>
    <linearGradient id="tkSand" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F6DFAE"/>
      <stop offset="1" stop-color="#E2BE7E"/>
    </linearGradient>
    <clipPath id="tkAbove"><rect x="0" y="0" width="${STUB_X}" height="446"/></clipPath>
  </defs>

  <g mask="url(#tkShape)">
    <rect width="${STUB_X}" height="${H}" fill="url(#tkSky)"/>
    <circle cx="1243" cy="446" r="330" fill="url(#tkGlow)"/>
    <circle cx="1243" cy="446" r="165" fill="url(#tkSun)" clip-path="url(#tkAbove)"/>
    ${guilloche(fp)}

    <path d="M0 446 H${STUB_X} V${H} H0 Z" fill="#06365C"/>
    <path d="M0 500 C 180 470, 360 530, 560 498 S 940 470, 1140 505 S 1380 480, ${STUB_X} 500 V${H} H0 Z" fill="#0A4A7D"/>
    <path d="M0 575 C 200 545, 400 605, 620 570 S 980 548, 1200 585 S 1400 560, ${STUB_X} 578 V${H} H0 Z" fill="#0D5C8F" opacity="0.9"/>
    <path d="M0 660 C 220 630, 430 690, 660 655 S 1000 630, 1240 668 V${H} H0 Z" fill="#0F6E9E" opacity="0.75"/>
    <path d="M960 540 q 30 -12 60 0 M880 600 q 26 -10 52 0 M1110 470 q 30 -12 60 0" stroke="#ffffff" stroke-opacity="0.35" stroke-width="3" fill="none" stroke-linecap="round"/>
    <rect x="1158" y="462" width="170" height="5" rx="2.5" fill="#FFC857" opacity="0.55"/>
    <rect x="1183" y="482" width="120" height="5" rx="2.5" fill="#FFC857" opacity="0.4"/>
    <rect x="1208" y="502" width="70" height="5" rx="2.5" fill="#FFC857" opacity="0.28"/>

    <path d="M1010 ${H} C 1080 650, 1230 630, 1360 640 S ${STUB_X} 660, ${STUB_X} 660 V${H} Z" fill="url(#tkSand)"/>
    ${placeMascot(opts.mascot, 1016, 235, 455, 482)}

    <text x="90" y="100" font-family="DM Sans" font-weight="700" font-size="24" letter-spacing="9" fill="#66BD45">${esc(String(s.organizer || 'HKF Staff Group').toUpperCase())} PRÉSENTE</text>
    ${line1 ? `<text x="84" y="208" font-family="Fraunces" font-weight="900" font-style="italic" font-size="${l1Size}" fill="#ffffff">${esc(line1)}</text>` : ''}
    <text x="84" y="${line1 ? 326 : 300}" font-family="Fraunces" font-weight="900" font-style="italic" font-size="${l2Size}" fill="url(#tkGold)">${esc(line2)}</text>
    <text x="90" y="410" font-family="DM Sans" font-weight="500" font-size="31" fill="#CFE3F2">${esc(truncate(s.event_tagline, 60))}</text>

    ${infoCol(90, 'DATE', s.event_date, 330)}
    ${infoCol(450, 'HEURE', s.event_time, 210)}
    ${infoCol(690, 'LIEU', s.event_place, 400)}

    <rect x="90" y="568" width="${couple ? 400 : 360}" height="66" rx="33" fill="${accent}"/>
    <text x="${couple ? 290 : 270}" y="612" text-anchor="middle" font-family="DM Sans" font-weight="900" font-size="28" letter-spacing="3" fill="#002946">${typeLabel} · ${persons}</text>
    <text x="${couple ? 520 : 480}" y="618" font-family="DM Sans" font-weight="900" font-size="50" fill="#ffffff">${fmtMoney(t.price)} <tspan font-size="28" font-weight="700" fill="#CFE3F2">${esc(s.currency || 'FCFA')}</tspan></text>

    ${paper ? paperHolder(s, holder) : `<text x="90" y="694" font-family="DM Sans" font-weight="500" font-size="22" letter-spacing="3" fill="#9FC3DD">TITULAIRE</text>
    <text x="240" y="695" font-family="DM Sans" font-weight="900" font-size="${holderSize}" fill="#ffffff">${esc(truncate(holder, 60))}</text>`}
    <text x="40" y="742" font-family="DM Sans" font-weight="500" font-size="10" fill="#ffffff" fill-opacity="0.45">${esc(micro.slice(0, 400))}</text>

    <rect x="${STUB_X}" y="0" width="${W - STUB_X}" height="${H}" fill="#FFF8EC"/>
    <rect x="${STUB_X}" y="0" width="${W - STUB_X}" height="12" fill="${accent}"/>
    <text x="1740" y="78" text-anchor="middle" font-family="DM Sans" font-weight="700" font-size="20" letter-spacing="6" fill="#5C6B7A">ENTRÉE ${typeLabel}</text>
    <text x="1740" y="122" text-anchor="middle" font-family="DM Sans" font-weight="900" font-size="34" letter-spacing="2" fill="#002946">${persons}</text>
    ${qrBlock(t.qr_payload || 'SPECIMEN', 1570, 148, 340)}
    <text x="1740" y="548" text-anchor="middle" font-family="DM Sans" font-weight="900" font-size="40" letter-spacing="3" fill="#002946">${esc(t.code)}</text>
    <text x="1740" y="590" text-anchor="middle" font-family="DM Sans" font-weight="700" font-size="24" letter-spacing="4" fill="#5C6B7A">N° ${serial}</text>
    <text x="1740" y="648" text-anchor="middle" font-family="DM Sans" font-weight="700" font-size="15" letter-spacing="3" fill="#5C6B7A">EMPREINTE</text>
    ${fpRow}
    <text x="1740" y="722" text-anchor="middle" font-family="DM Sans" font-weight="500" font-size="16" fill="#5C6B7A">${paper ? 'Ticket papier' : 'Ticket personnel'} · 1 scan = ${couple ? '2 entrées' : '1 entrée'}</text>
    <text x="1740" y="744" text-anchor="middle" font-family="DM Sans" font-weight="500" font-size="16" fill="#5C6B7A">Toute copie sera refusée à l'entrée</text>

    ${stamp}
  </g>
</svg>`;
}
