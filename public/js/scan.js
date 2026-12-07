'use strict';
/* Sésame — contrôle d'entrée : scan caméra, vérification serveur, validation atomique */

const $ = (id) => document.getElementById(id);
const video = $('video');
const canvas = $('canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const resultRoot = $('result-root');

let busy = false;            // un résultat est affiché / une requête est en cours
let lastPayload = '';
let lastPayloadAt = 0;
let detector = null;
let stream = null;
let autoMode = localStorage.getItem('sesame-auto') === '1';

const MASCOT = {
  valid: '/img/mascotte/08_pouce_leve.svg',
  used: '/img/mascotte/11_stop_surpris.svg',
  forged: '/img/mascotte/11_stop_surpris.svg',
  revoked: '/img/mascotte/06_haussement_epaules.svg',
  invalid: '/img/mascotte/06_haussement_epaules.svg',
  done: '/img/mascotte/10_joie.svg',
};

// ------------------------------------------------------------------ Sons & vibrations
let audioCtx;
function beep(ok) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = ok ? [880, 1320] : [220, 180, 220];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = ok ? 'sine' : 'square';
      o.frequency.value = f;
      g.gain.value = ok ? 0.18 : 0.08;
      o.connect(g).connect(audioCtx.destination);
      const t = audioCtx.currentTime + i * (ok ? 0.11 : 0.16);
      o.start(t);
      o.stop(t + (ok ? 0.1 : 0.14));
    });
  } catch { /* pas de son */ }
  if (navigator.vibrate) navigator.vibrate(ok ? 80 : [200, 80, 200, 80, 200]);
}

// ------------------------------------------------------------------ Démarrage
(async function init() {
  $('manual-btn').innerHTML = `${ICONS.keyboard} Saisir un code`;
  $('logout').innerHTML = ICONS.logout;
  $('auto').innerHTML = ICONS.bolt;
  $('torch').innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 2h6l-1 7h-4zM10 9h4v13h-4z"/></svg>';
  $('back').innerHTML = ICONS.back;
  $('profile').innerHTML = ICONS.user;
  renderAuto();

  const me = await api('/api/me');
  if (!me.rights.scan) { location.href = '/app'; return; }
  if (me.rights.list) $('back').classList.remove('hidden');

  $('manual-btn').onclick = manualEntry;
  $('auto').onclick = () => { autoMode = !autoMode; localStorage.setItem('sesame-auto', autoMode ? '1' : '0'); renderAuto();
    toast(autoMode ? 'Entrée automatique : ACTIVÉE' : 'Entrée automatique : désactivée'); };
  $('logout').onclick = async () => { await api('/api/logout', { method: 'POST' }); location.href = '/connexion'; };

  refreshStats();
  setInterval(refreshStats, 20000);
  startCamera();
})().catch((e) => toast(e.message, true));

function renderAuto() {
  $('auto').classList.toggle('on', autoMode);
  $('auto').setAttribute('aria-pressed', String(autoMode));
  $('auto').setAttribute('aria-label', autoMode ? 'Entrée automatique activée' : 'Entrée automatique désactivée');
}

async function refreshStats() {
  try {
    const s = await api('/api/scan/stats');
    $('c-inside').textContent = s.inside;
    $('c-expected').textContent = s.expected;
    $('c-mine').textContent = s.mine;
  } catch { /* hors ligne */ }
}

function camMessage(html) {
  const el = $('cam-msg');
  el.innerHTML = html;
  el.classList.remove('hidden');
}

async function startCamera() {
  if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
    camMessage(`<img src="${MASCOT.invalid}" alt=""><h2>Caméra indisponible</h2>
      <p>La caméra exige une connexion sécurisée (HTTPS). Utilisez « Saisir un code » en attendant.</p>`);
    return;
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
    });
  } catch (e) {
    camMessage(`<img src="${MASCOT.invalid}" alt=""><h2>Accès caméra refusé</h2>
      <p>Autorisez la caméra pour ce site dans les réglages du navigateur, puis rechargez la page.</p>
      <button class="btn btn-green" id="retry-cam">Réessayer</button>`);
    $('retry-cam').onclick = () => location.reload();
    return;
  }
  video.srcObject = stream;
  await video.play().catch(() => {});
  setupTorch();
  if ('BarcodeDetector' in window) {
    try {
      const formats = await window.BarcodeDetector.getSupportedFormats();
      if (formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
    } catch { detector = null; }
  }
  requestAnimationFrame(loop);
}

function setupTorch() {
  const track = stream?.getVideoTracks?.()[0];
  const caps = track?.getCapabilities?.();
  if (!caps || !caps.torch) return;
  let on = false;
  const btn = $('torch');
  btn.hidden = false;
  btn.onclick = async () => {
    on = !on;
    try { await track.applyConstraints({ advanced: [{ torch: on }] }); btn.classList.toggle('on', on); } catch { /* non supporté */ }
  };
}

// ------------------------------------------------------------------ Boucle de détection
let lastTick = 0;
async function loop(ts) {
  requestAnimationFrame(loop);
  if (busy || ts - lastTick < 140 || video.readyState < 2) return;
  lastTick = ts;
  let payload = null;
  try {
    if (detector) {
      const codes = await detector.detect(video);
      payload = codes[0]?.rawValue || null;
    } else if (window.jsQR) {
      const w = 640;
      const hgt = Math.round((video.videoHeight / video.videoWidth) * w) || 480;
      canvas.width = w; canvas.height = hgt;
      ctx.drawImage(video, 0, 0, w, hgt);
      const img = ctx.getImageData(0, 0, w, hgt);
      payload = window.jsQR(img.data, w, hgt, { inversionAttempts: 'dontInvert' })?.data || null;
    }
  } catch { payload = null; }
  if (!payload || busy) return;
  const now = Date.now();
  if (payload === lastPayload && now - lastPayloadAt < 4000) return; // évite les doubles lectures
  lastPayload = payload; lastPayloadAt = now;
  verify({ payload });
}

// ------------------------------------------------------------------ Vérification
async function verify(body) {
  busy = true;
  showResult({ result: 'loading' });
  let r;
  try {
    r = await api('/api/scan/verify', { method: 'POST', body });
  } catch (e) {
    beep(false);
    return showResult({ result: 'invalid', title: 'PAS DE RÉPONSE', message: `${e.message}. Vérifiez la connexion internet puis réessayez. Ne faites entrer personne sans validation.`, retry: body });
  }
  if (r.result === 'valid' && autoMode) return checkin(r, r.remaining, body);
  beep(r.result === 'valid');
  showResult(r, body);
}

async function checkin(r, count, body) {
  try {
    const res = await api('/api/scan/checkin', { method: 'POST', body: { ticket_id: r.ticket.id, count, method: r.method } });
    beep(true);
    refreshStats();
    showResult({ result: 'done', title: 'ENTRÉE VALIDÉE', message: `${count} personne${count > 1 ? 's' : ''} — bonne fête !`, ticket: res.ticket });
    setTimeout(() => { if (resultRoot.querySelector('.r-done-flag')) closeResult(); }, autoMode ? 1600 : 2200);
  } catch (e) {
    beep(false);
    showResult({ result: 'used', title: 'ENTRÉE REFUSÉE', message: e.message, ticket: r.ticket }, body);
  }
}

// ------------------------------------------------------------------ Affichage du résultat
function showResult(r, body) {
  if (r.result === 'loading') {
    resultRoot.innerHTML = '<div class="result r-loading"><div class="result-head"><div class="result-title">Vérification…</div></div></div>';
    return;
  }
  const t = r.ticket;
  const cls = r.result === 'done' ? 'valid' : r.result;
  let details = '';
  if (t) {
    const named = t.partner_name ? `${t.holder_name} & ${t.partner_name}` : t.holder_name;
    // Ticket papier : le nom est écrit à la main sur le ticket, pas dans le registre
    const holder = t.kind === 'papier' ? (named || 'Ticket papier · nom écrit à la main') : named;
    const first = r.checkins?.[0];
    details = `<div class="result-card">
      <div class="result-name">${h(holder)}</div>
      <div class="result-line"><span>Ticket</span><b>N° ${fmtSerial(t.serial)} · ${h(t.code)}</b></div>
      ${t.kind === 'papier' ? `<div class="result-line"><span>Origine</span><b>Ticket papier${r.batch ? ` · lot ${r.batch.id}${r.batch.consignee ? ' · ' + h(r.batch.consignee) : ''}` : ''}</b></div>` : ''}
      <div class="result-line"><span>Type</span><b>${t.type === 'couple' ? 'COUPLE · 2 pers.' : 'SOLO · 1 pers.'}</b></div>
      <div class="result-line"><span>Entrées</span><b>${t.entries_used} / ${t.max_entries}</b></div>
      ${first ? `<div class="result-line"><span>1re entrée</span><b>${fmtTime(first.at)} · ${h(first.agent)}</b></div>` : ''}
      ${t.replay_attempts ? `<div class="result-line"><span>Re-présenté</span><b class="lvl-alert">${t.replay_attempts} fois</b></div>` : ''}
      <div class="result-line"><span>Empreinte</span><span data-fp="0"></span></div>
    </div>`;
  }
  let actions = '';
  if (r.result === 'valid') {
    const rem = r.remaining;
    actions = rem === 2
      ? `<button class="btn btn-white" data-in="2">FAIRE ENTRER LES 2</button>
         <div class="split"><button class="btn btn-outline-white" data-in="1">1 seule personne</button><button class="btn btn-outline-white" data-close>Refuser</button></div>`
      : `<button class="btn btn-white" data-in="1">FAIRE ENTRER</button><button class="btn btn-outline-white" data-close>Refuser</button>`;
  } else if (r.retry) {
    actions = `<button class="btn btn-white" data-retry>Réessayer</button><button class="btn btn-outline-white" data-close>Annuler</button>`;
  } else {
    actions = `<button class="btn btn-white" data-close>Scanner le suivant</button>`;
  }
  resultRoot.innerHTML = `<div class="result r-${cls} ${r.result === 'done' ? 'r-done-flag' : ''}" role="alertdialog" aria-live="assertive">
    <div class="result-head"><img src="${MASCOT[r.result] || MASCOT.invalid}" alt="">
      <div class="result-title">${h(r.title)}</div><div class="result-msg">${h(r.message || '')}</div></div>
    ${details}
    <div class="result-actions">${actions}</div></div>`;
  if (t) hydrateFingerprints(resultRoot, [t.fingerprint], true);
  resultRoot.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeResult));
  resultRoot.querySelectorAll('[data-in]').forEach((b) => (b.onclick = () => {
    resultRoot.querySelectorAll('button').forEach((x) => (x.disabled = true));
    checkin(r, Number(b.dataset.in), body);
  }));
  const rt = resultRoot.querySelector('[data-retry]');
  if (rt) rt.onclick = () => verify(r.retry);
  if (r.result === 'done') resultRoot.querySelector('.result').onclick = closeResult;
}

function closeResult() {
  resultRoot.innerHTML = '';
  busy = false;
}

// ------------------------------------------------------------------ Saisie manuelle
function manualEntry() {
  busy = true;
  resultRoot.innerHTML = `<div class="manual"><form class="manual-sheet" id="mf">
    <h2>Saisir le code du ticket</h2><p class="muted">Il est imprimé sous le QR code (ex. DV-7KQ4-M9XA).</p>
    <div class="field"><input class="input" id="mc" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="16" placeholder="DV-XXXX-XXXX" required></div>
    <div class="split-row"><button class="btn btn-green btn-block">Vérifier</button></div>
    <button type="button" class="btn btn-ghost btn-block mt" data-close>Annuler</button></form></div>`;
  const input = $('mc');
  input.focus();
  resultRoot.querySelector('[data-close]').onclick = closeResult;
  $('mf').onsubmit = (e) => { e.preventDefault(); verify({ code: input.value }); };
}
