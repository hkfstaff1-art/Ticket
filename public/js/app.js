'use strict';
/* Sésame — application d'administration (vente, suivi, équipe, journal, paramètres) */

const state = { me: null, rights: {}, settings: {}, payments: {} };
const view = document.getElementById('view');
const modalRoot = document.getElementById('modal-root');

const ACTIONS = {
  login: 'Connexion', logout: 'Déconnexion', 'login.echec': 'Échec de connexion', 'login.bloque': 'Connexion bloquée (trop d’essais)',
  'motdepasse.change': 'Mot de passe changé', 'parametres.modifies': 'Paramètres modifiés',
  'ticket.cree': 'Ticket créé', 'ticket.telecharge': 'Ticket téléchargé', 'ticket.annule': 'Ticket annulé', 'ticket.retabli': 'Ticket rétabli',
  'ticket.reference_deja_utilisee': 'Référence de paiement réutilisée',
  'scan.ok': 'Scan : valide', 'scan.deja_utilise': 'Scan : DÉJÀ UTILISÉ', 'scan.faux_ticket': 'Scan : FAUX TICKET',
  'scan.signature_sans_ticket': 'Scan : signature sans ticket', 'scan.code_inconnu': 'Scan : code inconnu', 'scan.qr_inconnu': 'Scan : QR étranger',
  'scan.ticket_annule': 'Scan : ticket annulé', 'entree.validee': 'Entrée validée', 'entree.refusee': 'Entrée refusée (concurrence)',
  'export.csv': 'Export CSV', 'utilisateur.cree': 'Membre créé', 'utilisateur.modifie': 'Membre modifié',
  'utilisateur.mdp_reinitialise': 'Mot de passe réinitialisé', 'cli.mdp_reinitialise': 'Mot de passe réinitialisé (serveur)', 'cli.admin_cree': 'Admin créé (serveur)',
};
const ROLE_LABEL = { admin: 'Admin', vendeur: 'Vendeur', agent: 'Agent de contrôle' };

// ------------------------------------------------------------------ Démarrage
(async function init() {
  const r = await api('/api/me');
  state.me = r.user;
  state.rights = r.rights;
  state.settings = r.settings;
  state.payments = r.payment_methods;
  if (!state.rights.list && !state.rights.sell) { location.href = '/scan'; return; }
  renderChrome();
  window.addEventListener('hashchange', route);
  route();
})().catch((e) => toast(e.message, true));

function renderChrome() {
  const items = [
    ['#/', 'dash', 'Tableau de bord', state.rights.list],
    ['#/vendre', 'plus', 'Nouveau ticket', state.rights.sell],
    ['#/tickets', 'list', 'Tickets', state.rights.list],
    ['#/equipe', 'team', 'Équipe', state.rights.users],
    ['#/journal', 'log', 'Journal & alertes', state.rights.audit],
    ['#/parametres', 'cog', 'Paramètres', state.rights.settings],
  ];
  document.getElementById('nav').innerHTML =
    items.filter((i) => i[3]).map(([href, ic, label]) => `<a href="${href}" data-href="${href}">${ICONS[ic]}<span>${label}</span></a>`).join('') +
    (state.rights.scan ? `<a href="/scan" class="nav-scan">${ICONS.scan}<span>Contrôle d'entrée</span></a>` : '');
  renderSideEvent();
  const me = state.me;
  document.getElementById('me').innerHTML = `
    <div class="avatar">${h(me.display_name.slice(0, 1).toUpperCase())}</div>
    <div><div class="me-name">${h(me.display_name)}</div><div class="me-role">${h(ROLE_LABEL[me.role])} · <a href="#" id="pwd-link" class="me-role">mot de passe</a></div></div>
    <button id="logout" title="Se déconnecter" aria-label="Se déconnecter">${ICONS.logout}</button>`;
  document.getElementById('logout').onclick = async () => { await api('/api/logout', { method: 'POST' }); location.href = '/connexion'; };
  document.getElementById('pwd-link').onclick = (e) => { e.preventDefault(); passwordModal(); };
  const burger = document.getElementById('burger');
  burger.innerHTML = ICONS.menu;
  burger.onclick = (e) => { e.stopPropagation(); document.getElementById('side').classList.toggle('open'); };
  document.addEventListener('click', (e) => {
    const side = document.getElementById('side');
    if (side.classList.contains('open') && (!side.contains(e.target) || e.target.closest('a'))) side.classList.remove('open');
  });
}

function renderSideEvent() {
  const s = state.settings;
  document.getElementById('side-event').innerHTML = `<strong>${h(s.event_name)}</strong>${h(s.event_date)} · ${h(s.event_place)}<br>
    <span class="${s.sales_open === '1' ? '' : 'lvl-warn'}">${s.sales_open === '1' ? 'Ventes ouvertes' : 'Ventes fermées'}</span>`;
}

function route() {
  const hash = location.hash || '#/';
  document.querySelectorAll('#nav a[data-href]').forEach((a) => a.classList.toggle('active', a.dataset.href === hash));
  closeModal();
  const routes = {
    '#/': [state.rights.list, pageDashboard],
    '#/vendre': [state.rights.sell, pageSell],
    '#/tickets': [state.rights.list, pageTickets],
    '#/equipe': [state.rights.users, pageTeam],
    '#/journal': [state.rights.audit, pageAudit],
    '#/parametres': [state.rights.settings, pageSettings],
  };
  const [allowed, fn] = routes[hash] || [];
  if (!fn || !allowed) { location.hash = state.rights.list ? '#/' : '#/vendre'; return; }
  view.innerHTML = '<p class="muted">Chargement…</p>';
  Promise.resolve(fn()).catch((e) => { view.innerHTML = `<div class="alert alert-error">${h(e.message)}</div>`; });
  view.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

// ------------------------------------------------------------------ Rendu des tickets (dans le navigateur)
async function renderUrl(t, width, specimen = false) {
  if (!window.SesameTicket) throw new Error('Module de rendu non chargé');
  return URL.createObjectURL(await window.SesameTicket.renderPng(t, state.settings, { width, specimen }));
}
async function setImg(img, promise) {
  if (!img) return;
  img.classList.add('is-loading');
  try {
    const url = await promise;
    if (img.dataset.url) URL.revokeObjectURL(img.dataset.url);
    img.dataset.url = url;
    img.src = url;
    await img.decode().catch(() => {});
  } catch (ex) {
    toast('Affichage du ticket impossible : ' + ex.message, true);
  } finally {
    img.classList.remove('is-loading');
  }
}
const showTicket = (img, t, width = 1200) => setImg(img, renderUrl(t, width));
function showSpecimen(img, type) {
  const s = state.settings;
  const t = {
    code: 'DV-0000-0000', serial: 0, type, status: 'valid', qr_payload: 'SPECIMEN',
    price: Number(type === 'couple' ? s.price_couple : s.price_solo),
    holder_name: 'Prénom NOM', partner_name: type === 'couple' ? 'Prénom NOM' : null,
    fp: '3b9a1f6c2d8e47a05c19e3b7d4f60a82c5e91d3b7f2a6048e1c9d5b3a7f0e264',
  };
  return setImg(img, renderUrl(t, 1200, true));
}
async function ticketBlob(t) {
  return window.SesameTicket.renderPng(t, state.settings, { width: 2000 });
}
function ticketFileName(t) {
  const safe = String(t.holder_name).normalize('NFD').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').slice(0, 30);
  return `ticket-${fmtSerial(t.serial)}-${safe || 'hkf'}.png`;
}
function logDownload(t, how) {
  api(`/api/tickets/${t.id}/downloaded`, { method: 'POST', body: { how } }).catch(() => {});
}

// ------------------------------------------------------------------ Modale
function openModal(html, { small = false } = {}) {
  modalRoot.innerHTML = `<div class="modal-bg"><div class="modal ${small ? 'modal-sm' : ''}" role="dialog" aria-modal="true">${html}</div></div>`;
  const bg = modalRoot.querySelector('.modal-bg');
  bg.addEventListener('click', (e) => { if (e.target === bg) closeModal(); });
  modalRoot.querySelectorAll('[data-close]').forEach((b) => (b.onclick = closeModal));
  document.addEventListener('keydown', escClose);
  return modalRoot.querySelector('.modal');
}
function escClose(e) { if (e.key === 'Escape') closeModal(); }
function closeModal() { modalRoot.innerHTML = ''; document.removeEventListener('keydown', escClose); }
const modalHead = (title) => `<div class="modal-head"><h2>${title}</h2><button class="close-x" data-close aria-label="Fermer">✕</button></div>`;

function passwordModal() {
  const m = openModal(`${modalHead('Changer mon mot de passe')}
    <form id="pf"><div id="pf-err" class="alert alert-error hidden"></div>
      <div class="field"><label for="pc">Mot de passe actuel</label><input class="input" id="pc" type="password" autocomplete="current-password" required></div>
      <div class="field"><label for="pn">Nouveau mot de passe</label><input class="input" id="pn" type="password" autocomplete="new-password" minlength="8" required>
        <span class="hint">8 caractères minimum. Vos autres sessions seront déconnectées.</span></div>
      <button class="btn btn-block">Enregistrer</button></form>`, { small: true });
  m.querySelector('#pf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await api('/api/me/password', { method: 'POST', body: { current: m.querySelector('#pc').value, next: m.querySelector('#pn').value } });
      closeModal(); toast('Mot de passe modifié');
    } catch (ex) { const el = m.querySelector('#pf-err'); el.textContent = ex.message; el.classList.remove('hidden'); }
  };
}

// ------------------------------------------------------------------ Statut ticket
function statusPill(t) {
  if (t.status === 'revoked') return '<span class="pill pill-bad">Annulé</span>';
  if (t.entries_used >= t.max_entries) return `<span class="pill pill-ok">Entré${t.max_entries > 1 ? 's' : ''}</span>`;
  if (t.entries_used > 0) return `<span class="pill pill-warn">${t.entries_used}/${t.max_entries} entré</span>`;
  return '<span class="pill pill-wait">En attente</span>';
}
const typePill = (t) => `<span class="pill pill-${t.type}">${t.type === 'couple' ? 'Couple' : 'Solo'}</span>`;
const holderOf = (t) => (t.partner_name ? `${t.holder_name} & ${t.partner_name}` : t.holder_name);

// ------------------------------------------------------------------ Tableau de bord
async function pageDashboard() {
  const st = await api('/api/stats');
  const T = st.totals;
  const cur = h(state.settings.currency);
  const pct = T.persons ? Math.round((T.inside / T.persons) * 100) : 0;
  const bars = (rows, labelKey, valueKey, fmt) => {
    if (!rows.length) return '<p class="muted">Aucune donnée pour l’instant.</p>';
    const max = Math.max(...rows.map((r) => r[valueKey]), 1);
    return `<div class="bars">${rows.map((r) => `
      <div class="bar-row" title="${h(r[labelKey])} : ${r.n} ticket(s) · ${fmtMoney(r.amount)} ${cur}">
        <span class="bar-label">${h(r[labelKey])}</span>
        <span class="bar-track"><i data-w="${(r[valueKey] / max) * 100}"></i></span>
        <span class="bar-value">${fmt(r)}</span>
      </div>`).join('')}</div>`;
  };
  view.innerHTML = `
    <div class="page-head">
      <div><h1>Tableau de bord</h1><p>${h(state.settings.event_name)} — ${h(state.settings.event_date)}</p></div>
      ${state.rights.sell ? `<a class="btn btn-green" href="#/vendre">${ICONS.plus} Nouveau ticket</a>` : ''}
    </div>
    <div class="grid grid-4">
      <div class="card stat"><div class="stat-label">Recette encaissée</div>
        <div class="stat-value">${fmtMoney(T.revenue)}<small>${cur}</small></div>
        <div class="stat-sub">${st.revoked.n ? `${st.revoked.n} ticket(s) annulé(s) non comptés` : 'Tickets valides uniquement'}</div></div>
      <div class="card stat"><div class="stat-label">Tickets vendus</div>
        <div class="stat-value">${T.tickets}</div>
        <div class="stat-sub">${T.solo} solo · ${T.couple} couple</div></div>
      <div class="card stat"><div class="stat-label">Entrées le jour J</div>
        <div class="stat-value">${T.inside}<small>/ ${T.persons} pers.</small></div>
        <div class="progress" title="${pct} % des personnes attendues sont entrées"><i data-w="${pct}"></i></div></div>
      <div class="card stat ${T.replayed ? 'stat-alert' : ''}"><div class="stat-label">Tentatives de fraude</div>
        <div class="stat-value">${T.replayed}</div>
        <div class="stat-sub">Tickets présentés après utilisation</div></div>
    </div>
    <div class="grid grid-2 mt">
      <div class="card"><h2>Recette par moyen de paiement</h2>${bars(st.by_payment, 'label', 'amount', (r) => `<b>${fmtMoney(r.amount)}</b> ${cur} · ${r.n}`)}</div>
      <div class="card"><h2>Ventes par vendeur</h2>${bars(st.by_seller, 'seller', 'amount', (r) => `<b>${fmtMoney(r.amount)}</b> ${cur} · ${r.n}`)}</div>
    </div>
    ${state.rights.audit ? `<div class="card mt"><h2>Dernières alertes de sécurité</h2>${alertsList(st.alerts)}</div>` : ''}`;
  // Largeurs via CSSOM (CSP sans styles inline)
  view.querySelectorAll('[data-w]').forEach((el) => (el.style.width = el.dataset.w + '%'));
}

function alertsList(alerts) {
  if (!alerts.length) return `<div class="empty"><img src="/img/mascotte/08_pouce_leve.svg" alt="">Aucune alerte. Tout est propre.</div>`;
  return `<ul class="timeline">${alerts.map((a) => `<li><time>${fmtDate(a.at)}</time>
    <span><span class="lvl-alert">${h(ACTIONS[a.action] || a.action)}</span>${a.code ? ` · <b>${h(a.code)}</b>` : ''} · ${h(a.who || '—')}</span></li>`).join('')}</ul>`;
}

// ------------------------------------------------------------------ Vente
function pageSell() {
  const s = state.settings;
  const cur = h(s.currency);
  const closed = s.sales_open !== '1';
  view.innerHTML = `
    <div class="page-head"><div><h1>Nouveau ticket</h1><p>Le client a payé ? Générez son ticket signé et envoyez-le-lui.</p></div></div>
    ${closed ? '<div class="alert alert-warn">Les ventes sont fermées. Un admin peut les rouvrir dans Paramètres.</div>' : ''}
    <div class="sell-layout">
      <form class="card" id="sell" novalidate>
        <div id="sell-err" class="alert alert-error hidden" role="alert"></div>
        <div class="types" role="radiogroup" aria-label="Type de ticket">
          <div class="type-opt"><input type="radio" name="type" id="t-solo" value="solo" checked><label for="t-solo">
            <div class="type-name">SOLO</div><div class="type-price">${fmtMoney(s.price_solo)} <small>${cur}</small></div><div class="type-desc">1 personne · homme ou femme</div></label></div>
          <div class="type-opt couple"><input type="radio" name="type" id="t-couple" value="couple"><label for="t-couple">
            <div class="type-name">COUPLE</div><div class="type-price">${fmtMoney(s.price_couple)} <small>${cur}</small></div><div class="type-desc">2 personnes · 1 seul ticket</div></label></div>
        </div>
        <div class="field"><label for="f-name">Nom et prénom du titulaire *</label>
          <input class="input" id="f-name" maxlength="50" required autocomplete="off" placeholder="Ex. Aïcha KOUDJO"></div>
        <div class="field hidden" id="partner-field"><label for="f-partner">Nom du/de la partenaire</label>
          <input class="input" id="f-partner" maxlength="50" autocomplete="off" placeholder="Facultatif"></div>
        <div class="field"><label for="f-phone">Téléphone (WhatsApp)</label>
          <input class="input" id="f-phone" type="tel" maxlength="20" inputmode="tel" placeholder="Ex. 01 97 00 00 00">
          <span class="hint">Sert à envoyer le ticket par WhatsApp.</span></div>
        <div class="row">
          <div class="field"><label for="f-pay">Moyen de paiement *</label>
            <select class="input" id="f-pay">${Object.entries(state.payments).map(([k, v]) => `<option value="${k}">${h(v)}</option>`).join('')}</select></div>
          <div class="field"><label for="f-ref">Réf. de la transaction <span id="ref-star"></span></label>
            <input class="input" id="f-ref" maxlength="60" autocomplete="off" placeholder="ID du SMS de paiement"></div>
        </div>
        <div class="field"><label for="f-note">Note interne</label><input class="input" id="f-note" maxlength="200" autocomplete="off"></div>
        <button class="btn btn-green btn-block" id="sell-btn" ${closed ? 'disabled' : ''}>Générer le ticket</button>
        <p class="hint muted">Une référence de paiement ne peut servir qu'une seule fois : impossible d'émettre deux tickets pour un même paiement.</p>
      </form>
      <div class="card preview-card" id="sell-preview">
        <h2>Aperçu</h2>
        <img class="ticket-img" id="specimen" alt="Aperçu du ticket">
      </div>
    </div>`;
  const form = view.querySelector('#sell');
  const typeOf = () => form.querySelector('input[name=type]:checked').value;
  const pay = form.querySelector('#f-pay');
  const refreshRef = () => (form.querySelector('#ref-star').textContent = pay.value === 'especes' ? '' : '*');
  pay.onchange = refreshRef; refreshRef();
  showSpecimen(view.querySelector('#specimen'), 'solo');
  form.querySelectorAll('input[name=type]').forEach((r) => (r.onchange = () => {
    form.querySelector('#partner-field').classList.toggle('hidden', typeOf() !== 'couple');
    showSpecimen(view.querySelector('#specimen'), typeOf());
  }));
  form.onsubmit = async (e) => {
    e.preventDefault();
    const err = form.querySelector('#sell-err');
    err.classList.add('hidden');
    const btn = form.querySelector('#sell-btn');
    btn.disabled = true; btn.textContent = 'Génération…';
    try {
      const { ticket } = await api('/api/tickets', { method: 'POST', body: {
        type: typeOf(), holder_name: form.querySelector('#f-name').value, partner_name: form.querySelector('#f-partner').value,
        holder_phone: form.querySelector('#f-phone').value, payment_method: pay.value,
        payment_ref: form.querySelector('#f-ref').value, note: form.querySelector('#f-note').value,
      } });
      showCreated(ticket);
    } catch (ex) {
      err.textContent = ex.message; err.classList.remove('hidden');
      btn.disabled = false; btn.textContent = 'Générer le ticket';
      err.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };
}

function showCreated(t) {
  view.innerHTML = `
    <div class="page-head"><div><h1>Ticket généré</h1><p>Envoyez-le maintenant au client.</p></div>
      <a class="btn btn-green" href="#/vendre" id="again">${ICONS.plus} Nouveau ticket</a></div>
    <div class="card">
      <div class="success-banner"><img src="/img/mascotte/08_pouce_leve.svg" alt="">
        <div><strong>N° ${fmtSerial(t.serial)} · ${h(t.code)}</strong>${h(holderOf(t))} — ${t.type === 'couple' ? 'Couple' : 'Solo'} · ${fmtMoney(t.price)} ${h(state.settings.currency)}</div></div>
      <img class="ticket-img print-area" id="tk-img" alt="Ticket ${h(t.code)}">
      <div class="ticket-actions" id="acts"></div>
    </div>`;
  view.querySelector('#again').onclick = (e) => { e.preventDefault(); pageSell(); };
  const img = view.querySelector('#tk-img');
  showTicket(img, t);
  ticketActions(view.querySelector('#acts'), t, img);
}

/** Boutons d'envoi : télécharger, partager (WhatsApp avec image sur mobile), WhatsApp, imprimer. */
function ticketActions(container, t, img) {
  const canShareFiles = !!(navigator.canShare && window.File);
  container.innerHTML = `
    <button class="btn" data-a="dl">${ICONS.download} Télécharger</button>
    ${canShareFiles ? `<button class="btn btn-green" data-a="share">${ICONS.share} Partager l'image</button>` : ''}
    <button class="btn btn-ghost" data-a="wa">${ICONS.whatsapp} Message WhatsApp</button>
    <button class="btn btn-ghost" data-a="print">${ICONS.print} Imprimer</button>`;
  const msg = shareMessage(t);
  container.querySelector('[data-a=wa]').onclick = () => {
    const phone = waPhone(t.holder_phone);
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    toast(phone ? 'Joignez l’image téléchargée au message' : 'Choisissez le contact, puis joignez l’image');
  };
  container.querySelector('[data-a=dl]').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const url = URL.createObjectURL(await ticketBlob(t));
      const a = document.createElement('a');
      a.href = url; a.download = ticketFileName(t);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      logDownload(t, 'telechargement');
    } catch (ex) { toast(ex.message, true); } finally { btn.disabled = false; }
  };
  container.querySelector('[data-a=print]').onclick = async () => {
    try {
      await showTicket(img, t, 2000);
      logDownload(t, 'impression');
      window.print();
    } catch (ex) { toast(ex.message, true); }
  };
  const sh = container.querySelector('[data-a=share]');
  if (sh) sh.onclick = async () => {
    try {
      const file = new File([await ticketBlob(t)], ticketFileName(t), { type: 'image/png' });
      if (!navigator.canShare({ files: [file] })) throw new Error('Partage de fichier non supporté sur cet appareil');
      await navigator.share({ files: [file], text: msg });
      logDownload(t, 'partage');
    } catch (ex) { if (ex.name !== 'AbortError') toast(ex.message, true); }
  };
}

function shareMessage(t) {
  const s = state.settings;
  return `Bonjour ${t.holder_name} 👋\n\nMerci ! Voici votre ticket pour *${s.event_name}* 🌊 (${s.organizer}).\n` +
    `📅 ${s.event_date} · ${s.event_time}\n📍 ${s.event_place}\n` +
    `🎟️ ${t.type === 'couple' ? 'Couple (2 personnes)' : 'Solo (1 personne)'} — N° ${fmtSerial(t.serial)} — Code ${t.code}\n\n` +
    `Présentez le QR code à l'entrée (sur téléphone ou imprimé). ⚠️ Ce ticket ne peut être scanné qu'une seule fois : ne le partagez pas, toute copie sera refusée.`;
}
function waPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 8 || (d.length === 10 && d.startsWith('01'))) d = '229' + d; // Bénin
  return d;
}

// ------------------------------------------------------------------ Liste des tickets
async function pageTickets() {
  view.innerHTML = `
    <div class="page-head"><div><h1>Tickets</h1><p id="count" class="muted"></p></div>
      <div class="toolbar">${state.rights.audit ? `<a class="btn btn-ghost" href="/api/tickets/export.csv">${ICONS.download} Export CSV</a>` : ''}
      ${state.rights.sell ? `<a class="btn btn-green" href="#/vendre">${ICONS.plus} Nouveau</a>` : ''}</div></div>
    <div class="card">
      <div class="toolbar">
        <input class="input" id="q" type="search" placeholder="Nom, code, téléphone, référence, n°…" aria-label="Rechercher">
        <select class="input" id="ft" aria-label="Type"><option value="">Tous types</option><option value="solo">Solo</option><option value="couple">Couple</option></select>
        <select class="input" id="fs" aria-label="Statut"><option value="">Tous statuts</option><option value="waiting">En attente</option>
          <option value="entered">Entrés</option><option value="alert">Tentatives de fraude</option><option value="revoked">Annulés</option></select>
      </div>
      <div class="table-wrap" id="tbl"></div>
    </div>`;
  let timer;
  const load = async () => {
    const qs = new URLSearchParams({ q: view.querySelector('#q').value, type: view.querySelector('#ft').value, status: view.querySelector('#fs').value });
    const { tickets } = await api('/api/tickets?' + qs);
    view.querySelector('#count').textContent = `${tickets.length} ticket(s)`;
    const tbl = view.querySelector('#tbl');
    if (!tickets.length) { tbl.innerHTML = '<div class="empty"><img src="/img/mascotte/09_reflechit.svg" alt="">Aucun ticket trouvé.</div>'; return; }
    tbl.innerHTML = `<table class="table"><thead><tr><th>N°</th><th>Code</th><th>Titulaire</th><th>Type</th><th>Paiement</th><th>Vendu</th><th>Statut</th><th>Empreinte</th></tr></thead>
      <tbody>${tickets.map((t, i) => `<tr class="clickable" data-id="${t.id}" tabindex="0">
        <td class="mono">${fmtSerial(t.serial)}</td><td class="code">${h(t.code)}</td>
        <td><b>${h(holderOf(t))}</b><br><span class="muted">${h(t.holder_phone || '')}</span></td>
        <td>${typePill(t)}</td><td>${h(t.payment_method_label)}<br><span class="muted">${h(t.payment_ref || '')}</span></td>
        <td class="nowrap">${fmtDate(t.created_at)}<br><span class="muted">${h(t.created_by_name)}</span></td>
        <td>${statusPill(t)}${t.replay_attempts ? ` <span class="pill pill-bad" title="Présenté après utilisation">⚠ ${t.replay_attempts}</span>` : ''}</td>
        <td><span data-fp="${i}"></span></td></tr>`).join('')}</tbody></table>`;
    hydrateFingerprints(tbl, tickets.map((t) => t.fingerprint));
    tbl.querySelectorAll('tr[data-id]').forEach((tr) => {
      tr.onclick = () => ticketDetail(Number(tr.dataset.id), load);
      tr.onkeydown = (e) => { if (e.key === 'Enter') tr.click(); };
    });
  };
  view.querySelector('#q').oninput = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
  view.querySelector('#ft').onchange = load;
  view.querySelector('#fs').onchange = load;
  await load();
}

async function ticketDetail(id, onChange) {
  const { ticket: t, checkins, history } = await api(`/api/tickets/${id}`);
  const m = openModal(`${modalHead(`Ticket N° ${fmtSerial(t.serial)} · ${h(t.code)}`)}
    <img class="ticket-img print-area" id="tk-img" alt="Ticket">
    <div class="ticket-actions" id="acts"></div>
    <div class="grid grid-2 mt">
      <div><h2 class="detail-h">Informations</h2><dl class="kv">
        <dt>Titulaire</dt><dd><b>${h(holderOf(t))}</b></dd>
        <dt>Téléphone</dt><dd>${h(t.holder_phone || '—')}</dd>
        <dt>Type</dt><dd>${typePill(t)} ${fmtMoney(t.price)} ${h(state.settings.currency)}</dd>
        <dt>Paiement</dt><dd>${h(t.payment_method_label)} ${t.payment_ref ? `· <span class="mono">${h(t.payment_ref)}</span>` : ''}</dd>
        <dt>Vendu par</dt><dd>${h(t.created_by_name)} · ${fmtDate(t.created_at)}</dd>
        <dt>Statut</dt><dd>${statusPill(t)} ${t.status === 'revoked' ? `<br><span class="muted">${h(t.revoke_reason)} — ${h(t.revoked_by_name || '')}, ${fmtDate(t.revoked_at)}</span>` : ''}</dd>
        <dt>Entrées</dt><dd>${t.entries_used} / ${t.max_entries}</dd>
        <dt>Empreinte</dt><dd><span data-fp="0"></span></dd>
        ${t.note ? `<dt>Note</dt><dd>${h(t.note)}</dd>` : ''}
      </dl></div>
      <div><h2 class="detail-h">Historique</h2><ul class="timeline">
        ${checkins.map((c) => `<li><time>${fmtDate(c.at)}</time><span><b>Entrée de ${c.count} pers.</b> · ${h(c.agent)} (${h(c.method)})</span></li>`).join('')}
        ${history.map((a) => `<li><time>${fmtDate(a.at)}</time><span class="lvl-${a.level}">${h(ACTIONS[a.action] || a.action)} · ${h(a.who || '—')}</span></li>`).join('')}
      </ul></div>
    </div>
    ${state.rights.revoke ? `<div class="ticket-actions" id="danger"></div>` : ''}`);
  hydrateFingerprints(m, [t.fingerprint], true);
  const img = m.querySelector('#tk-img');
  showTicket(img, t);
  ticketActions(m.querySelector('#acts'), t, img);
  const danger = m.querySelector('#danger');
  if (danger) {
    if (t.status === 'valid') {
      danger.innerHTML = '<button class="btn btn-danger btn-sm" id="rv">Annuler ce ticket</button><span class="hint muted">Ex. remboursement, ticket perdu ou fuité : il sera refusé au scan.</span>';
      danger.querySelector('#rv').onclick = async () => {
        const reason = prompt('Motif de l’annulation (obligatoire) :');
        if (!reason) return;
        try { await api(`/api/tickets/${t.id}/revoke`, { method: 'POST', body: { reason } }); toast('Ticket annulé'); closeModal(); onChange && onChange(); }
        catch (ex) { toast(ex.message, true); }
      };
    } else {
      danger.innerHTML = '<button class="btn btn-ghost btn-sm" id="rs">Rétablir ce ticket</button>';
      danger.querySelector('#rs').onclick = async () => {
        if (!confirm('Rétablir ce ticket ? Il redeviendra valide à l’entrée.')) return;
        try { await api(`/api/tickets/${t.id}/restore`, { method: 'POST' }); toast('Ticket rétabli'); closeModal(); onChange && onChange(); }
        catch (ex) { toast(ex.message, true); }
      };
    }
  }
}

// ------------------------------------------------------------------ Équipe
async function pageTeam() {
  const { users } = await api('/api/users');
  view.innerHTML = `
    <div class="page-head"><div><h1>Équipe</h1><p>Admins, vendeurs et agents de contrôle à l'entrée.</p></div></div>
    <div class="grid grid-2">
      <div class="card"><h2>Ajouter un membre</h2>
        <form id="uf"><div id="uf-err" class="alert alert-error hidden"></div>
          <div class="field"><label for="un">Nom affiché</label><input class="input" id="un" maxlength="50" required placeholder="Ex. Koffi (porte plage)"></div>
          <div class="field"><label for="uu">Identifiant de connexion</label><input class="input" id="uu" maxlength="30" required autocapitalize="none" placeholder="ex. koffi"></div>
          <div class="field"><label for="ur">Rôle</label><select class="input" id="ur">
            <option value="agent">Agent de contrôle — scanne les tickets à l'entrée</option>
            <option value="vendeur">Vendeur — génère et envoie les tickets</option>
            <option value="admin">Admin — tous les droits</option></select></div>
          <button class="btn btn-block">Créer le compte</button>
          <p class="hint muted">Un mot de passe sûr est généré automatiquement et affiché une seule fois.</p></form></div>
      <div class="card"><h2>Rôles</h2><dl class="kv">
        <dt>Agent</dt><dd>Accès uniquement au scanner. Ne voit ni les téléphones ni les paiements.</dd>
        <dt>Vendeur</dt><dd>Crée des tickets, les envoie, consulte la liste et le tableau de bord.</dd>
        <dt>Admin</dt><dd>Tout, plus : annulation de tickets, équipe, journal, export, paramètres.</dd></dl></div>
    </div>
    <div class="card mt"><div class="table-wrap"><table class="table"><thead><tr><th>Membre</th><th>Rôle</th><th>Activité</th><th>Dernière connexion</th><th></th></tr></thead><tbody>
      ${users.map((u) => `<tr data-id="${u.id}">
        <td><b>${h(u.display_name)}</b><br><span class="muted">@${h(u.username)}</span> ${u.active ? '' : '<span class="pill pill-bad">Désactivé</span>'}</td>
        <td><select class="input" data-role ${u.id === state.me.id ? 'disabled' : ''}>${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
        <td class="nowrap">${u.sold} vendu(s)<br><span class="muted">${u.admitted} entrée(s) validée(s)</span></td>
        <td class="nowrap">${fmtDate(u.last_login_at)}</td>
        <td class="nowrap">${u.id === state.me.id ? '<span class="muted">Vous</span>' : `
          <button class="btn btn-ghost btn-sm" data-reset>Nouveau mdp</button>
          <button class="btn ${u.active ? 'btn-danger' : 'btn-ghost'} btn-sm" data-toggle="${u.active ? 0 : 1}">${u.active ? 'Désactiver' : 'Réactiver'}</button>`}</td>
      </tr>`).join('')}</tbody></table></div></div>`;
  const showSecret = (r) => openModal(`${modalHead('Identifiants à transmettre')}
    <p>Donnez ces identifiants en main propre (ou par message privé). Le mot de passe ne sera plus affiché.</p>
    <div class="secret">${h(r.username)}<br>${h(r.password)}</div>
    <p class="hint muted">Connexion : ${h(location.origin)}/connexion</p>
    <button class="btn btn-block" data-close>J'ai noté</button>`, { small: true });
  view.querySelector('#uf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/users', { method: 'POST', body: {
        display_name: view.querySelector('#un').value, username: view.querySelector('#uu').value, role: view.querySelector('#ur').value } });
      await pageTeam(); showSecret(r);
    } catch (ex) { const el = view.querySelector('#uf-err'); el.textContent = ex.message; el.classList.remove('hidden'); }
  };
  view.querySelectorAll('tr[data-id]').forEach((tr) => {
    const id = tr.dataset.id;
    const sel = tr.querySelector('[data-role]');
    sel.onchange = async () => {
      try { await api(`/api/users/${id}`, { method: 'PATCH', body: { role: sel.value } }); toast('Rôle mis à jour'); }
      catch (ex) { toast(ex.message, true); pageTeam(); }
    };
    const rb = tr.querySelector('[data-reset]');
    if (rb) rb.onclick = async () => {
      if (!confirm('Générer un nouveau mot de passe ? L’ancien ne fonctionnera plus.')) return;
      try { showSecret(await api(`/api/users/${id}/reset-password`, { method: 'POST' })); } catch (ex) { toast(ex.message, true); }
    };
    const tb = tr.querySelector('[data-toggle]');
    if (tb) tb.onclick = async () => {
      try { await api(`/api/users/${id}`, { method: 'PATCH', body: { active: tb.dataset.toggle === '1' } }); pageTeam(); }
      catch (ex) { toast(ex.message, true); }
    };
  });
}

// ------------------------------------------------------------------ Journal
async function pageAudit() {
  view.innerHTML = `
    <div class="page-head"><div><h1>Journal & alertes</h1><p>Toutes les actions sont tracées : ventes, téléchargements, scans, annulations, connexions.</p></div>
      <select class="input input-auto" id="lvl" aria-label="Niveau"><option value="">Tout</option><option value="alert">Alertes (fraude)</option><option value="warn">Avertissements</option><option value="info">Informations</option></select></div>
    <div class="card"><div class="table-wrap" id="tbl"></div></div>`;
  const sel = view.querySelector('#lvl');
  const load = async () => {
    const { entries } = await api('/api/audit' + (sel.value ? `?level=${sel.value}` : ''));
    view.querySelector('#tbl').innerHTML = entries.length ? `<table class="table"><thead><tr><th>Quand</th><th>Qui</th><th>Action</th><th>Ticket</th><th>Détails</th><th>IP</th></tr></thead><tbody>
      ${entries.map((a) => `<tr><td class="nowrap mono">${fmtDate(a.at)}</td><td>${h(a.who || '—')}</td>
        <td class="lvl-${a.level}">${h(ACTIONS[a.action] || a.action)}</td><td class="code">${h(a.code || '')}</td>
        <td class="muted">${h(formatDetails(a.details))}</td><td class="muted mono">${h(a.ip || '')}</td></tr>`).join('')}</tbody></table>`
      : '<div class="empty">Rien à afficher.</div>';
  };
  sel.onchange = load;
  await load();
}
function formatDetails(json) {
  if (!json) return '';
  try { return Object.entries(JSON.parse(json)).map(([k, v]) => `${k}: ${v}`).join(' · '); } catch { return json; }
}

// ------------------------------------------------------------------ Paramètres
function pageSettings() {
  const s = state.settings;
  const f = (id, label, hint = '', type = 'text') => `<div class="field"><label for="s-${id}">${label}</label>
    <input class="input" id="s-${id}" type="${type}" value="${h(s[id])}">${hint ? `<span class="hint">${hint}</span>` : ''}</div>`;
  view.innerHTML = `
    <div class="page-head"><div><h1>Paramètres de l'événement</h1><p>Ces informations apparaissent sur les tickets. Un ticket re-téléchargé reprend toujours les infos à jour.</p></div></div>
    <div class="sell-layout">
      <form class="card" id="sf"><div id="sf-msg" class="alert hidden"></div>
        ${f('event_name', 'Nom de l’événement', 'Le dernier mot passe à la ligne en doré sur le ticket.')}
        ${f('event_tagline', 'Accroche')}
        ${f('organizer', 'Organisateur')}
        <div class="row">${f('event_date', 'Date')}${f('event_time', 'Heure')}</div>
        ${f('event_place', 'Lieu')}
        <div class="row">${f('price_solo', 'Prix SOLO', '', 'number')}${f('price_couple', 'Prix COUPLE', '', 'number')}</div>
        ${f('currency', 'Devise')}
        <div class="field"><label><input type="checkbox" id="s-sales_open" ${s.sales_open === '1' ? 'checked' : ''}> Ventes ouvertes</label>
          <span class="hint">Décochez pour bloquer la génération de nouveaux tickets (le contrôle d'entrée reste actif).</span></div>
        <button class="btn btn-block">Enregistrer</button>
        <p class="hint muted">Un changement de prix ne s'applique qu'aux nouveaux tickets.</p>
      </form>
      <div class="card preview-card"><h2>Aperçu</h2>
        <img class="ticket-img" id="pv1" alt="Aperçu solo">
        <img class="ticket-img mt" id="pv2" alt="Aperçu couple"></div>
    </div>`;
  showSpecimen(view.querySelector('#pv1'), 'solo');
  showSpecimen(view.querySelector('#pv2'), 'couple');
  view.querySelector('#sf').onsubmit = async (e) => {
    e.preventDefault();
    const body = {};
    for (const k of ['event_name', 'event_tagline', 'organizer', 'event_date', 'event_time', 'event_place', 'currency']) body[k] = view.querySelector('#s-' + k).value;
    body.price_solo = Number(view.querySelector('#s-price_solo').value);
    body.price_couple = Number(view.querySelector('#s-price_couple').value);
    body.sales_open = view.querySelector('#s-sales_open').checked;
    const msg = view.querySelector('#sf-msg');
    try {
      const r = await api('/api/settings', { method: 'PUT', body });
      state.settings = r.settings;
      renderSideEvent();
      msg.className = 'alert alert-ok'; msg.textContent = 'Paramètres enregistrés.';
      showSpecimen(view.querySelector('#pv1'), 'solo');
      showSpecimen(view.querySelector('#pv2'), 'couple');
    } catch (ex) { msg.className = 'alert alert-error'; msg.textContent = ex.message; }
  };
}
