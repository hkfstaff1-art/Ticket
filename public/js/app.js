'use strict';
/* Sésame — application (vente, suivi, équipe, journal, paramètres, profil) */

const state = { me: null, rights: {}, settings: {}, payments: {}, app: {} };
const view = document.getElementById('view');
const modalRoot = document.getElementById('modal-root');

const ACTIONS = {
  login: 'Connexion', logout: 'Déconnexion', 'login.echec': 'Échec de connexion', 'login.bloque': 'Connexion bloquée (trop d’essais)',
  'motdepasse.change': 'Mot de passe changé', 'parametres.modifies': 'Paramètres modifiés', 'profil.modifie': 'Profil modifié', 'profil.photo': 'Photo de profil changée', 'utilisateur.photo': 'Photo d’un membre changée',
  'ticket.cree': 'Ticket créé', 'ticket.telecharge': 'Ticket envoyé / téléchargé', 'ticket.annule': 'Ticket annulé', 'ticket.retabli': 'Ticket rétabli',
  'ticket.modifie': 'Ticket modifié', 'ticket.reference_deja_utilisee': 'Référence de paiement réutilisée',
  'scan.ok': 'Scan : valide', 'scan.deja_utilise': 'Scan : DÉJÀ UTILISÉ', 'scan.faux_ticket': 'Scan : FAUX TICKET',
  'scan.signature_sans_ticket': 'Scan : signature sans ticket', 'scan.code_inconnu': 'Scan : code inconnu', 'scan.qr_inconnu': 'Scan : QR étranger',
  'scan.ticket_annule': 'Scan : ticket annulé', 'entree.validee': 'Entrée validée', 'entree.refusee': 'Entrée refusée (concurrence)',
  'export.csv': 'Export CSV', 'lot.cree': 'Lot de tickets papier créé', 'lot.modifie': 'Lot papier modifié',
  'lot.imprime': 'Lot papier imprimé', 'lot.invendus_annules': 'Invendus d’un lot annulés', 'utilisateur.cree': 'Membre créé', 'utilisateur.modifie': 'Membre modifié',
  'utilisateur.mdp_reinitialise': 'Mot de passe réinitialisé', 'cli.mdp_reinitialise': 'Mot de passe réinitialisé (serveur)', 'cli.admin_cree': 'Admin créé (serveur)', 'cli.remise_a_zero': 'Remise à zéro des tickets (serveur)',
};
const ROLE_LABEL = { admin: 'Admin', vendeur: 'Vendeur', agent: 'Agent de contrôle' };
const ROLE_DESC = {
  admin: 'Tous les droits : ventes, annulations, équipe, journal, paramètres et contrôle.',
  vendeur: 'Crée, envoie et corrige les tickets ; consulte la liste et le tableau de bord.',
  agent: 'Contrôle les tickets à l’entrée avec le scanner.',
};

// ------------------------------------------------------------------ Démarrage
(async function init() {
  await loadMe();
  renderChrome();
  window.addEventListener('hashchange', route);
  route();
})().catch((e) => toast(e.message, true));

async function loadMe() {
  const r = await api('/api/me');
  state.me = r.user;
  state.rights = r.rights;
  state.settings = r.settings;
  state.payments = r.payment_methods;
  state.app = r.app;
}

const isAgentOnly = () => !state.rights.list && !state.rights.sell;

function renderChrome() {
  const R = state.rights;
  const items = [
    ['#/', 'dash', 'Tableau de bord', R.list],
    ['#/vendre', 'plus', 'Nouveau ticket', R.sell],
    ['#/tickets', 'list', 'Tickets', R.list],
    ['#/papier', 'print', 'Tickets papier', R.paper],
    ['#/equipe', 'team', 'Équipe', R.users],
    ['#/journal', 'log', 'Journal & alertes', R.audit],
    ['#/parametres', 'cog', 'Paramètres', R.settings],
    ['#/profil', 'user', 'Mon profil', true],
    ['#/apropos', 'info', 'À propos', true],
  ];
  document.getElementById('nav').innerHTML =
    items.filter((i) => i[3]).map(([href, ic, label]) => `<a href="${href}" data-href="${href}">${ICONS[ic]}<span>${label}</span></a>`).join('') +
    (R.scan ? `<a href="/scan" class="nav-scan">${ICONS.scan}<span>Contrôle d'entrée</span></a>` : '');

  // Barre du bas (téléphone) : le bouton central est le Contrôle (ou la Vente pour un vendeur)
  const center = R.scan
    ? `<a href="/scan" class="tab-main" aria-label="Contrôle d'entrée">${ICONS.scan}<span>Contrôle</span></a>`
    : R.sell ? `<a href="#/vendre" data-href="#/vendre" class="tab-main" aria-label="Nouveau ticket">${ICONS.plus}<span>Vendre</span></a>` : '';
  const tab = (href, ic, label) => `<a href="${href}" data-href="${href}">${ICONS[ic]}<span>${label}</span></a>`;
  const left = [R.list && tab('#/', 'dash', 'Accueil'), R.list && tab('#/tickets', 'list', 'Tickets')].filter(Boolean);
  const right = [R.scan && R.sell && tab('#/vendre', 'plus', 'Vendre'), tab('#/profil', 'user', 'Profil')].filter(Boolean);
  document.getElementById('tabbar').innerHTML = [...left, center, ...right].join('');

  renderSideEvent();
  renderMe();
}

function renderMe() {
  const me = state.me;
  document.getElementById('me').innerHTML = `
    <a class="me-link" href="#/profil">${avatarHtml(me)}
    <div><div class="me-name">${h(me.display_name)}</div><div class="me-role">${h(ROLE_LABEL[me.role])} · mon profil</div></div></a>
    <button id="logout" title="Se déconnecter" aria-label="Se déconnecter">${ICONS.logout}</button>`;
  document.getElementById('logout').onclick = logout;
  const top = document.getElementById('top-avatar');
  if (me.avatar_v) top.innerHTML = `<img src="/api/avatars/${me.id}?v=${encodeURIComponent(me.avatar_v)}" alt="">`;
  else top.textContent = me.display_name.slice(0, 1).toUpperCase();
}

async function logout() {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  location.href = '/connexion';
}

function renderSideEvent() {
  const s = state.settings;
  document.getElementById('side-event').innerHTML = `<strong>${h(s.event_name)}</strong>${h(s.event_date)} · ${h(s.event_time)}<br>${h(s.event_place)}<br>
    <span class="${s.sales_open === '1' ? '' : 'lvl-warn'}">${s.sales_open === '1' ? 'Ventes ouvertes' : 'Ventes fermées'}</span>`;
}

function route() {
  const hash = location.hash || '#/';
  document.querySelectorAll('#nav a[data-href], #tabbar a[data-href]').forEach((a) => a.classList.toggle('active', a.dataset.href === hash));
  closeModal();
  const R = state.rights;
  const routes = {
    '#/': [R.list, pageDashboard],
    '#/vendre': [R.sell, pageSell],
    '#/tickets': [R.list, pageTickets],
    '#/papier': [R.paper, pagePaper],
    '#/equipe': [R.users, pageTeam],
    '#/journal': [R.audit, pageAudit],
    '#/parametres': [R.settings, pageSettings],
    '#/profil': [true, pageProfile],
    '#/apropos': [true, pageAbout],
  };
  const [allowed, fn] = routes[hash] || [];
  if (!fn || !allowed) {
    if (isAgentOnly()) { location.href = '/scan'; return; }
    location.hash = R.list ? '#/' : '#/vendre';
    return;
  }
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
function closeModal() {
  modalRoot.innerHTML = '';
  document.removeEventListener('keydown', escClose);
}
const modalHead = (title) => `<div class="modal-head"><h2>${title}</h2><button class="close-x" data-close aria-label="Fermer">✕</button></div>`;

/**
 * Fenêtre de confirmation dans l'application (remplace confirm() / prompt() du navigateur).
 * Elle s'ouvre AU-DESSUS d'une éventuelle fenêtre déjà ouverte, sans la fermer.
 * Renvoie true (confirmation), le texte saisi (si `input`), ou null (annulé).
 */
function askDialog({ title, message = '', okLabel = 'Confirmer', danger = false, input = null }) {
  return new Promise((resolve) => {
    const layer = document.createElement('div');
    layer.className = 'modal-bg dialog-layer';
    layer.innerHTML = `<form class="modal modal-sm dialog" role="alertdialog" aria-modal="true" aria-labelledby="dlg-t" novalidate>
      <h2 id="dlg-t">${h(title)}</h2>
      ${message ? `<p class="dialog-msg">${h(message)}</p>` : ''}
      ${input ? `<div class="field"><label for="dlg-in">${h(input.label)}${input.required ? ' *' : ''}</label>
        <input class="input" id="dlg-in" maxlength="${input.maxlength || 200}" placeholder="${h(input.placeholder || '')}" value="${h(input.value || '')}" autocomplete="off">
        <span class="hint dialog-err hidden">Ce champ est obligatoire.</span></div>` : ''}
      <div class="dialog-btns"><button type="button" class="btn btn-ghost" data-no>Annuler</button>
        <button class="btn ${danger ? 'btn-danger' : ''}" data-yes>${h(okLabel)}</button></div></form>`;
    document.body.appendChild(layer);
    const form = layer.querySelector('form');
    const field = layer.querySelector('#dlg-in');
    const done = (v) => { document.removeEventListener('keydown', onKey, true); layer.remove(); resolve(v); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); done(null); } };
    document.addEventListener('keydown', onKey, true);
    layer.addEventListener('click', (e) => { if (e.target === layer) done(null); });
    layer.querySelector('[data-no]').onclick = () => done(null);
    form.onsubmit = (e) => {
      e.preventDefault();
      if (!field) return done(true);
      const v = field.value.trim();
      if (input.required && !v) { layer.querySelector('.dialog-err').classList.remove('hidden'); field.focus(); return; }
      done(v);
    };
    (field || layer.querySelector('[data-yes]')).focus();
  });
}
const confirmDialog = (title, message, opts = {}) => askDialog({ title, message, ...opts }).then((v) => v === true);

/**
 * Pagination (10 par page). `render(pageItems, offset)` renvoie le HTML de la page ; `after(pageItems)` branche
 * les boutons après chaque affichage. La barre de pages est ajoutée dessous.
 */
function paginate(container, items, render, after, perPage = 10) {
  let page = 0;
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const draw = () => {
    const start = page * perPage;
    const slice = items.slice(start, start + perPage);
    container.innerHTML = render(slice, start) + (pages > 1 ? `
      <nav class="pager" aria-label="Pages">
        <button type="button" class="btn btn-ghost btn-sm" data-pg="prev" ${page === 0 ? 'disabled' : ''} aria-label="Page précédente">‹ Préc.</button>
        <span class="pager-info">${start + 1}–${Math.min(start + perPage, items.length)} sur ${items.length} · page ${page + 1}/${pages}</span>
        <button type="button" class="btn btn-ghost btn-sm" data-pg="next" ${page >= pages - 1 ? 'disabled' : ''} aria-label="Page suivante">Suiv. ›</button>
      </nav>` : '');
    container.querySelectorAll('[data-pg]').forEach((b) => (b.onclick = () => {
      page += b.dataset.pg === 'next' ? 1 : -1;
      draw();
      container.scrollIntoView({ block: 'nearest' });
    }));
    if (after) after(slice);
  };
  draw();
}

/** Affiche une erreur dans le bandeau d'un formulaire. */
function formError(el, msg) { el.textContent = msg; el.classList.remove('hidden'); }

/**
 * Choisir une photo (galerie ou appareil photo), la recadrer en carré 320 × 320 et la compresser en JPEG
 * directement sur le téléphone : l'envoi pèse ~20 Ko, même depuis une photo de 5 Mo.
 */
function pickPhoto() {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files && input.files[0];
      if (!file) return resolve(null);
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const size = 320;
        const side = Math.min(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, size, size);
        ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size);
        URL.revokeObjectURL(url);
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Image illisible'))), 'image/jpeg', 0.85);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Ce fichier n’est pas une image lisible')); };
      img.src = url;
    };
    input.click();
  });
}

/** Bloc photo (aperçu + Changer / Retirer). `endpoint` : /api/me/avatar ou /api/users/:id/avatar */
function photoEditor(container, user, endpoint, onChange) {
  const draw = () => {
    container.innerHTML = `${avatarHtml(user)}<div><div class="btns">
      <button type="button" class="btn btn-ghost btn-sm" data-pick>${ICONS.camera} ${user.avatar_v ? 'Changer la photo' : 'Ajouter une photo'}</button>
      ${user.avatar_v ? '<button type="button" class="btn btn-ghost btn-sm" data-del>Retirer</button>' : ''}</div>
      <span class="hint muted">Photo carrée, recadrée automatiquement.</span></div>`;
    container.querySelector('[data-pick]').onclick = async () => {
      try {
        const blob = await pickPhoto();
        if (!blob) return;
        const r = await api(endpoint, { method: 'PUT', body: blob });
        user.avatar_v = r.avatar_v; draw(); onChange && onChange(); toast('Photo enregistrée');
      } catch (ex) { toast(ex.message, true); }
    };
    const del = container.querySelector('[data-del]');
    if (del) del.onclick = async () => {
      if (!(await confirmDialog('Retirer la photo ?', 'L’initiale du nom sera affichée à la place.', { okLabel: 'Retirer', danger: true }))) return;
      try { await api(endpoint, { method: 'DELETE' }); user.avatar_v = null; draw(); onChange && onChange(); }
      catch (ex) { toast(ex.message, true); }
    };
  };
  draw();
}

/** Modale « Modifier le ticket » : corrections de saisie. Le type, le code et le N° sont signés dans le QR : jamais modifiables. */
function editTicketModal(t, onSaved) {
  const paper = t.kind === 'papier';
  const admin = !!state.rights.revoke && !paper;
  const m = openModal(`${modalHead(`Modifier le ticket N° ${fmtSerial(t.serial)}`)}
    <form id="ef"><div id="ef-err" class="alert alert-error hidden"></div>
      ${paper ? '<p class="hint muted">Ticket papier : le nom est écrit à la main. Vous pouvez le noter ici si vous le connaissez (facultatif).</p>' : ''}
      <div class="field"><label for="e-holder">${t.type === 'couple' ? 'Nom de la personne 1' : 'Nom du titulaire'}${paper ? '' : ' *'}</label>
        <input class="input" id="e-holder" maxlength="50" ${paper ? '' : 'required'} value="${h(t.holder_name)}"></div>
      ${t.type === 'couple' ? `<div class="field"><label for="e-partner">Nom de la personne 2</label>
        <input class="input" id="e-partner" maxlength="50" value="${h(t.partner_name || '')}"></div>` : ''}
      <div class="field"><label for="e-phone">Téléphone (WhatsApp)</label>
        <input class="input" id="e-phone" type="tel" maxlength="20" value="${h(t.holder_phone || '')}"></div>
      ${admin ? `<div class="field"><label for="e-pay">Moyen de paiement</label>
          <select class="input" id="e-pay">${Object.entries(state.payments).map(([k, v]) => `<option value="${k}" ${t.payment_method === k ? 'selected' : ''}>${h(v)}</option>`).join('')}</select></div>
        <div class="field" id="e-ref-field"><label for="e-ref">N° de la transaction *</label>
          <input class="input" id="e-ref" maxlength="60" autocomplete="off" value="${h(t.payment_ref || '')}"></div>` : ''}
      <p class="hint muted">Le type (${t.type === 'couple' ? 'Couple' : 'Solo'}), le code et le numéro ne changent pas : ils sont scellés dans le QR.
        Pour changer de type, annulez ce ticket et créez-en un nouveau. Chaque modification est inscrite au journal.</p>
      <button class="btn btn-block">Enregistrer</button></form>`, { small: true });
  const pay = m.querySelector('#e-pay');
  if (pay) {
    const sync = () => m.querySelector('#e-ref-field').classList.toggle('hidden', pay.value === 'especes');
    pay.onchange = sync; sync();
  }
  m.querySelector('#ef').onsubmit = async (e) => {
    e.preventDefault();
    const body = { holder_name: m.querySelector('#e-holder').value, holder_phone: m.querySelector('#e-phone').value };
    if (t.type === 'couple') body.partner_name = m.querySelector('#e-partner').value;
    if (pay) { body.payment_method = pay.value; body.payment_ref = pay.value === 'especes' ? '' : m.querySelector('#e-ref').value; }
    try {
      await api(`/api/tickets/${t.id}`, { method: 'PATCH', body });
      toast('Ticket mis à jour');
      onSaved && onSaved();
    } catch (ex) { formError(m.querySelector('#ef-err'), ex.message); }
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
const holderOf = (t) => {
  const named = t.partner_name ? `${t.holder_name} & ${t.partner_name}` : t.holder_name;
  return t.kind === 'papier' && !named ? 'Ticket papier (nom à la main)' : named;
};
const paperPill = (t) => (t.kind === 'papier' ? ` <span class="pill pill-paper">Papier · lot ${t.batch_id}</span>` : '');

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
      <div class="card stat"><div class="stat-label">Recette encaissée (application)</div>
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
    ${st.paper && st.paper.printed ? `<div class="card mt paper-stat"><div><div class="stat-label">Tickets papier (vendus hors application)</div>
      <div class="stat-value">${st.paper.printed}<small>imprimés</small></div>
      <div class="stat-sub">${st.paper.used} utilisé(s) à l'entrée · ${st.paper.inside} pers. · non comptés dans la recette</div></div>
      ${state.rights.paper ? `<a class="btn btn-ghost" href="#/papier">${ICONS.print} Gérer les lots</a>` : ''}</div>` : ''}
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
    ${state.rights.paper ? `<p class="hint muted">Tickets à remettre en main propre, sans nom, vendus hors application (commerçants) ? <a href="#/papier">Générer des tickets papier</a></p>` : ''}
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
        <div class="field"><label for="f-pay">Moyen de paiement *</label>
          <select class="input" id="f-pay">${Object.entries(state.payments).map(([k, v]) => `<option value="${k}">${h(v)}</option>`).join('')}</select></div>
        <div class="field hidden" id="ref-field"><label for="f-ref">N° de la transaction *</label>
          <input class="input" id="f-ref" maxlength="60" autocomplete="off" placeholder="Ex. 1234567890 (reçu par SMS)">
          <span class="hint">Le numéro (ID) indiqué dans le SMS de confirmation du paiement. Il empêche qu'un même paiement serve pour deux tickets.</span></div>
        <button class="btn btn-green btn-block" id="sell-btn" ${closed ? 'disabled' : ''}>Générer le ticket</button>
      </form>
      <div class="card preview-card" id="sell-preview">
        <h2>Aperçu</h2>
        <img class="ticket-img" id="specimen" alt="Aperçu du ticket">
      </div>
    </div>`;
  const form = view.querySelector('#sell');
  const typeOf = () => form.querySelector('input[name=type]:checked').value;
  const pay = form.querySelector('#f-pay');
  const refreshRef = () => {
    const cash = pay.value === 'especes';
    form.querySelector('#ref-field').classList.toggle('hidden', cash);
    if (cash) form.querySelector('#f-ref').value = '';
  };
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
        payment_ref: form.querySelector('#f-ref').value,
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
  container.querySelector('[data-a=dl]').onclick = (e) => downloadTicket(t, e.currentTarget);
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

/** Télécharge l'image PNG du ticket (dessinée dans le navigateur) et l'inscrit au journal. */
async function downloadTicket(t, btn) {
  if (btn) btn.disabled = true;
  try {
    const url = URL.createObjectURL(await ticketBlob(t));
    const a = document.createElement('a');
    a.href = url; a.download = ticketFileName(t);
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    logDownload(t, 'telechargement');
    toast(`Ticket N° ${fmtSerial(t.serial)} téléchargé`);
  } catch (ex) { toast(ex.message, true); } finally { if (btn) btn.disabled = false; }
}

/** Boutons « Voir » et « Télécharger » d'une ligne de tableau de tickets. */
const ticketRowButtons = (t) => `<div class="row-actions row-actions-sm">
  <button type="button" class="btn btn-ghost btn-sm" data-view="${t.id}">${ICONS.eye} Voir</button>
  <button type="button" class="btn btn-sm" data-dl="${t.id}" title="Télécharger l’image du ticket" aria-label="Télécharger le ticket N° ${fmtSerial(t.serial)}">${ICONS.download}</button></div>`;
function bindTicketRowButtons(root, tickets, onView) {
  root.querySelectorAll('[data-view]').forEach((b) => (b.onclick = (e) => { e.stopPropagation(); onView(Number(b.dataset.view)); }));
  root.querySelectorAll('[data-dl]').forEach((b) => (b.onclick = (e) => {
    e.stopPropagation();
    downloadTicket(tickets.find((x) => String(x.id) === b.dataset.dl), b);
  }));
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
        <select class="input" id="fk" aria-label="Nature"><option value="">Tous tickets</option><option value="nominatif">Vendus dans l’app</option><option value="papier">Tickets papier</option></select>
        <select class="input" id="fs" aria-label="Statut"><option value="">Tous statuts</option><option value="waiting">En attente</option>
          <option value="entered">Entrés</option><option value="alert">Tentatives de fraude</option><option value="revoked">Annulés</option></select>
      </div>
      <div class="table-wrap" id="tbl"></div>
    </div>`;
  let timer;
  const load = async () => {
    const qs = new URLSearchParams({ q: view.querySelector('#q').value, type: view.querySelector('#ft').value, status: view.querySelector('#fs').value, kind: view.querySelector('#fk').value });
    const { tickets } = await api('/api/tickets?' + qs);
    view.querySelector('#count').textContent = `${tickets.length} ticket(s)`;
    const tbl = view.querySelector('#tbl');
    if (!tickets.length) { tbl.innerHTML = '<div class="empty"><img src="/img/mascotte/09_reflechit.svg" alt="">Aucun ticket trouvé.</div>'; return; }
    paginate(tbl, tickets, (rows) => `<table class="table"><thead><tr><th>N°</th><th>Code</th><th>Titulaire</th><th>Type</th><th>Paiement</th><th>Vendu</th><th>Statut</th><th>Empreinte</th><th></th></tr></thead>
      <tbody>${rows.map((t, i) => `<tr class="clickable" data-id="${t.id}" tabindex="0">
        <td class="mono">${fmtSerial(t.serial)}</td><td class="code">${h(t.code)}</td>
        <td><b>${h(holderOf(t))}</b><br><span class="muted">${h(t.holder_phone || '')}</span></td>
        <td>${typePill(t)}${paperPill(t)}</td><td>${h(t.payment_method_label)}<br><span class="muted">${h(t.payment_ref || '')}</span></td>
        <td class="nowrap">${fmtDate(t.created_at)}<br><span class="muted">${h(t.created_by_name)}</span></td>
        <td>${statusPill(t)}${t.replay_attempts ? ` <span class="pill pill-bad" title="Présenté après utilisation">⚠ ${t.replay_attempts}</span>` : ''}</td>
        <td><span data-fp="${i}"></span></td><td>${ticketRowButtons(t)}</td></tr>`).join('')}</tbody></table>`,
    (rows) => {
      hydrateFingerprints(tbl, rows.map((t) => t.fingerprint));
      tbl.querySelectorAll('tr[data-id]').forEach((tr) => {
        tr.onclick = () => ticketDetail(Number(tr.dataset.id), load);
        tr.onkeydown = (e) => { if (e.key === 'Enter' && e.target === tr) tr.click(); };
      });
      bindTicketRowButtons(tbl, rows, (id) => ticketDetail(id, load));
    });
  };
  view.querySelector('#q').oninput = () => { clearTimeout(timer); timer = setTimeout(load, 250); };
  view.querySelector('#ft').onchange = load;
  view.querySelector('#fk').onchange = load;
  const preset = sessionStorage.getItem('sesame-kind');
  if (preset) { view.querySelector('#fk').value = preset; sessionStorage.removeItem('sesame-kind'); }
  view.querySelector('#fs').onchange = load;
  await load();
}

async function ticketDetail(id, onChange, onBack) {
  const { ticket: t, checkins, history } = await api(`/api/tickets/${id}`);
  const m = openModal(`${modalHead(`Ticket N° ${fmtSerial(t.serial)} · ${h(t.code)}`)}
    ${onBack ? '<button type="button" class="btn btn-ghost btn-sm back-btn" id="tk-back">‹ Retour au lot</button>' : ''}
    <img class="ticket-img print-area" id="tk-img" alt="Ticket">
    <div class="ticket-actions" id="acts"></div>
    <div class="grid grid-2 mt">
      <div><div class="detail-head"><h2 class="detail-h">Informations</h2>${state.rights.sell ? `<button class="btn btn-ghost btn-sm" id="edit-t">${ICONS.edit} Modifier</button>` : ''}</div><dl class="kv">
        <dt>Titulaire</dt><dd><b>${h(holderOf(t))}</b></dd>
        <dt>Téléphone</dt><dd>${h(t.holder_phone || '—')}</dd>
        <dt>Type</dt><dd>${typePill(t)}${paperPill(t)} ${fmtMoney(t.price)} ${h(state.settings.currency)}</dd>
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
  if (onBack) m.querySelector('#tk-back').onclick = onBack;
  const eb = m.querySelector('#edit-t');
  if (eb) eb.onclick = () => editTicketModal(t, () => { onChange && onChange(); ticketDetail(id, onChange, onBack); });
  const img = m.querySelector('#tk-img');
  showTicket(img, t);
  ticketActions(m.querySelector('#acts'), t, img);
  const danger = m.querySelector('#danger');
  if (danger) {
    if (t.status === 'valid') {
      danger.innerHTML = '<button class="btn btn-danger btn-sm" id="rv">Annuler ce ticket</button><span class="hint muted">Ex. remboursement, ticket perdu ou fuité : il sera refusé au scan.</span>';
      danger.querySelector('#rv').onclick = async () => {
        const reason = await askDialog({
          title: `Annuler le ticket N° ${fmtSerial(t.serial)} ?`, message: 'Il sera refusé au scan. Vous pourrez le rétablir plus tard.',
          input: { label: 'Motif de l’annulation', required: true, placeholder: 'Ex. remboursement, ticket perdu' },
          okLabel: 'Annuler le ticket', danger: true });
        if (!reason) return;
        try { await api(`/api/tickets/${t.id}/revoke`, { method: 'POST', body: { reason } }); toast('Ticket annulé'); closeModal(); onChange && onChange(); onBack && onBack(); }
        catch (ex) { toast(ex.message, true); }
      };
    } else {
      danger.innerHTML = '<button class="btn btn-ghost btn-sm" id="rs">Rétablir ce ticket</button>';
      danger.querySelector('#rs').onclick = async () => {
        if (!(await confirmDialog(`Rétablir le ticket N° ${fmtSerial(t.serial)} ?`, 'Il redeviendra valide à l’entrée.', { okLabel: 'Rétablir' }))) return;
        try { await api(`/api/tickets/${t.id}/restore`, { method: 'POST' }); toast('Ticket rétabli'); closeModal(); onChange && onChange(); onBack && onBack(); }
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
          <div class="field"><label for="up">Téléphone</label><input class="input" id="up" type="tel" maxlength="20" placeholder="Facultatif"></div>
          <div class="field"><label for="ur">Rôle</label><select class="input" id="ur">
            <option value="agent">Agent de contrôle (scanner)</option>
            <option value="vendeur">Vendeur (tickets)</option>
            <option value="admin">Admin (tous les droits)</option></select></div>
          <button class="btn btn-block">Créer le compte</button>
          <p class="hint muted">Un mot de passe sûr est généré automatiquement et affiché une seule fois.</p></form></div>
      <div class="card"><h2>Rôles</h2><dl class="kv">
        <dt>Agent</dt><dd>Accès uniquement au scanner. Ne voit ni les téléphones ni les paiements.</dd>
        <dt>Vendeur</dt><dd>Crée des tickets, les envoie, consulte la liste et le tableau de bord.</dd>
        <dt>Admin</dt><dd>Tout, plus : annulation de tickets, équipe, journal, export, paramètres.</dd></dl></div>
    </div>
    <div class="card mt"><div class="table-wrap" id="ul"></div></div>`;
  const userRows = (rows) => `<table class="table"><thead><tr><th>Membre</th><th>Rôle</th><th>Activité</th><th>Dernière connexion</th><th></th></tr></thead><tbody>
      ${rows.map((u) => `<tr data-id="${u.id}">
        <td><div class="member">${avatarHtml(u)}<div><b>${h(u.display_name)}</b><br><span class="muted">@${h(u.username)}${u.phone ? ` · ${h(u.phone)}` : ''}</span> ${u.active ? '' : '<span class="pill pill-bad">Désactivé</span>'}</div></div></td>
        <td class="nowrap">${h(ROLE_LABEL[u.role])}</td>
        <td class="nowrap">${u.sold} vendu(s)<br><span class="muted">${u.admitted} entrée(s) validée(s)</span></td>
        <td class="nowrap">${fmtDate(u.last_login_at)}</td>
        <td class="nowrap"><button class="btn btn-ghost btn-sm" data-edit>${ICONS.edit} Modifier</button>
          ${u.id === state.me.id ? '<span class="muted">Vous</span>' : `
          <button class="btn btn-ghost btn-sm" data-reset>Nouveau mdp</button>
          <button class="btn ${u.active ? 'btn-danger' : 'btn-ghost'} btn-sm" data-toggle="${u.active ? 0 : 1}">${u.active ? 'Désactiver' : 'Réactiver'}</button>`}</td>
      </tr>`).join('')}</tbody></table>`;
  const showSecret = (r) => openModal(`${modalHead('Identifiants à transmettre')}
    <p>Donnez ces identifiants en main propre (ou par message privé). Le mot de passe ne sera plus affiché.</p>
    <div class="secret">${h(r.username)}<br>${h(r.password)}</div>
    <p class="hint muted">Connexion : ${h(location.origin)}/connexion</p>
    <button class="btn btn-block" data-close>J'ai noté</button>`, { small: true });
  view.querySelector('#uf').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/users', { method: 'POST', body: {
        display_name: view.querySelector('#un').value, username: view.querySelector('#uu').value,
        phone: view.querySelector('#up').value, role: view.querySelector('#ur').value } });
      await pageTeam(); showSecret(r);
    } catch (ex) { const el = view.querySelector('#uf-err'); el.textContent = ex.message; el.classList.remove('hidden'); }
  };
  paginate(view.querySelector('#ul'), users, userRows, () => view.querySelectorAll('#ul tr[data-id]').forEach((tr) => {
    const id = tr.dataset.id;
    tr.querySelector('[data-edit]').onclick = () => editMemberModal(users.find((u) => String(u.id) === id));
    const rb = tr.querySelector('[data-reset]');
    if (rb) rb.onclick = async () => {
      if (!(await confirmDialog('Générer un nouveau mot de passe ?', 'L’ancien mot de passe ne fonctionnera plus.', { okLabel: 'Générer' }))) return;
      try { showSecret(await api(`/api/users/${id}/reset-password`, { method: 'POST' })); } catch (ex) { toast(ex.message, true); }
    };
    const tb = tr.querySelector('[data-toggle]');
    if (tb) tb.onclick = async () => {
      if (tb.dataset.toggle === '0' && !(await confirmDialog('Désactiver ce compte ?', 'Le membre ne pourra plus se connecter (vous pourrez le réactiver).', { okLabel: 'Désactiver', danger: true }))) return;
      try { await api(`/api/users/${id}`, { method: 'PATCH', body: { active: tb.dataset.toggle === '1' } }); pageTeam(); }
      catch (ex) { toast(ex.message, true); }
    };
  }));
}

function editMemberModal(u) {
  const self = u.id === state.me.id;
  const m = openModal(`${modalHead(`Modifier · ${h(u.display_name)}`)}
    <div class="photo-edit" id="m-photo"></div>
    <form id="mf"><div id="mf-err" class="alert alert-error hidden"></div>
      <div class="field"><label for="m-name">Nom affiché *</label><input class="input" id="m-name" maxlength="50" required value="${h(u.display_name)}"></div>
      <div class="field"><label for="m-user">Identifiant de connexion *</label><input class="input" id="m-user" maxlength="30" required autocapitalize="none" value="${h(u.username)}"></div>
      <div class="field"><label for="m-phone">Téléphone</label><input class="input" id="m-phone" type="tel" maxlength="20" value="${h(u.phone || '')}"></div>
      <div class="field"><label for="m-role">Rôle</label><select class="input" id="m-role" ${self ? 'disabled' : ''}>
        ${Object.entries(ROLE_LABEL).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
        <span class="hint">${self ? 'Vous ne pouvez pas changer votre propre rôle.' : 'Un changement de rôle déconnecte le membre (il se reconnecte avec ses nouveaux droits).'}</span></div>
      <button class="btn btn-block">Enregistrer</button></form>`, { small: true });
  // La liste derrière la fenêtre se met à jour aussitôt avec la nouvelle photo
  photoEditor(m.querySelector('#m-photo'), u, `/api/users/${u.id}/avatar`, async () => {
    if (self) { await loadMe(); renderMe(); }
    pageTeam();
  });
  m.querySelector('#mf').onsubmit = async (e) => {
    e.preventDefault();
    const body = { display_name: m.querySelector('#m-name').value, username: m.querySelector('#m-user').value, phone: m.querySelector('#m-phone').value };
    if (!self) body.role = m.querySelector('#m-role').value;
    try {
      await api(`/api/users/${u.id}`, { method: 'PATCH', body });
      toast('Membre mis à jour');
      if (self) { await loadMe(); renderChrome(); }
      pageTeam();
    } catch (ex) { formError(m.querySelector('#mf-err'), ex.message); }
  };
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
    const tbl = view.querySelector('#tbl');
    if (!entries.length) { tbl.innerHTML = '<div class="empty">Rien à afficher.</div>'; return; }
    paginate(tbl, entries, (rows) => `<table class="table"><thead><tr><th>Quand</th><th>Qui</th><th>Action</th><th>Ticket</th><th>Détails</th><th>IP</th></tr></thead><tbody>
      ${rows.map((a) => `<tr><td class="nowrap mono">${fmtDate(a.at)}</td><td>${h(a.who || '—')}</td>
        <td class="lvl-${a.level}">${h(ACTIONS[a.action] || a.action)}</td><td class="code">${h(a.code || '')}</td>
        <td class="muted">${h(formatDetails(a.details))}</td><td class="muted mono">${h(a.ip || '')}</td></tr>`).join('')}</tbody></table>`);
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
        ${f('promo_url', 'Lien de la vidéo (TikTok, Instagram…)', 'Quelqu’un qui scanne un ticket avec l’appareil photo de son téléphone arrive sur <a href="/e" target="_blank" rel="noopener">la page de l’événement</a> (affiche + ce lien). Seul le scanner de Sésame contrôle le ticket.', 'url')}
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
    for (const k of ['event_name', 'event_tagline', 'organizer', 'event_date', 'event_time', 'event_place', 'currency', 'promo_url']) body[k] = view.querySelector('#s-' + k).value;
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

// ------------------------------------------------------------------ Mon profil (tous les rôles)
function pageProfile() {
  const me = state.me;
  const R = state.rights;
  const links = [
    R.paper && ['#/papier', 'print', 'Tickets papier'],
    R.users && ['#/equipe', 'team', 'Équipe'],
    R.audit && ['#/journal', 'log', 'Journal & alertes'],
    R.settings && ['#/parametres', 'cog', 'Paramètres de l’événement'],
    R.scan && ['/scan', 'scan', 'Contrôle d’entrée'],
  ].filter(Boolean);
  view.innerHTML = `
    <div class="page-head"><div class="profile-head">${avatarHtml(me)}
      <div><h1>${h(me.display_name)}</h1><p>@${h(me.username)} · <b>${h(ROLE_LABEL[me.role])}</b></p></div></div></div>
    <div class="grid grid-2">
      <form class="card" id="pf"><h2>Mes informations</h2><div class="photo-edit" id="p-photo"></div><div id="pf-msg" class="alert hidden"></div>
        <div class="field"><label for="p-name">Nom affiché *</label><input class="input" id="p-name" maxlength="50" required value="${h(me.display_name)}"></div>
        <div class="field"><label for="p-user">Identifiant de connexion *</label><input class="input" id="p-user" maxlength="30" required autocapitalize="none" value="${h(me.username)}">
          <span class="hint">C'est ce que vous tapez pour vous connecter.</span></div>
        <div class="field"><label for="p-phone">Téléphone</label><input class="input" id="p-phone" type="tel" maxlength="20" value="${h(me.phone || '')}"></div>
        <button class="btn btn-block">Enregistrer</button>
      </form>
      <form class="card" id="pw"><h2>Mot de passe</h2><div id="pw-msg" class="alert hidden"></div>
        <div class="field"><label for="pc">Mot de passe actuel</label><input class="input" id="pc" type="password" autocomplete="current-password" required></div>
        <div class="field"><label for="pn">Nouveau mot de passe</label><input class="input" id="pn" type="password" autocomplete="new-password" minlength="8" required>
          <span class="hint">8 caractères minimum. Vos autres appareils seront déconnectés.</span></div>
        <div class="field"><label for="pn2">Confirmer le nouveau mot de passe</label><input class="input" id="pn2" type="password" autocomplete="new-password" minlength="8" required></div>
        <button class="btn btn-block">Changer le mot de passe</button>
      </form>
    </div>
    <div class="grid grid-2 mt">
      <div class="card"><h2>Mon rôle</h2><p>${h(ROLE_DESC[me.role])}</p>
        <dl class="kv"><dt>Compte créé</dt><dd>${fmtDate(me.created_at, false)}</dd><dt>Connexion</dt><dd>${fmtDate(me.last_login_at)}</dd></dl></div>
      <div class="card"><div class="link-list">
        <button type="button" id="install" class="hidden">${ICONS.install} Installer l’application sur ce téléphone</button>
        ${links.map(([href, ic, label]) => `<a href="${href}" class="only-mobile-flex">${ICONS[ic]} ${label}</a>`).join('')}
        <a href="#/apropos">${ICONS.info} À propos de Sésame</a>
        <button type="button" id="out" class="danger">${ICONS.logout} Se déconnecter</button>
      </div><p class="hint muted" id="install-hint"></p></div>
    </div>`;

  passwordToggles(view);
  photoEditor(view.querySelector('#p-photo'), state.me, '/api/me/avatar', () => {
    renderMe();
    view.querySelector('.profile-head .avatar').outerHTML = avatarHtml(state.me);
  });
  const show = (el, ok, text) => { el.className = 'alert ' + (ok ? 'alert-ok' : 'alert-error'); el.textContent = text; };
  view.querySelector('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const msg = view.querySelector('#pf-msg');
    try {
      const r = await api('/api/me', { method: 'PATCH', body: {
        display_name: view.querySelector('#p-name').value, username: view.querySelector('#p-user').value, phone: view.querySelector('#p-phone').value } });
      state.me = r.user;
      renderMe();
      pageProfile();
      show(view.querySelector('#pf-msg'), true, 'Profil enregistré.');
    } catch (ex) { show(msg, false, ex.message); }
  };
  view.querySelector('#pw').onsubmit = async (e) => {
    e.preventDefault();
    const msg = view.querySelector('#pw-msg');
    const next = view.querySelector('#pn').value;
    if (next !== view.querySelector('#pn2').value) { show(msg, false, 'Les deux nouveaux mots de passe ne sont pas identiques.'); return; }
    try {
      await api('/api/me/password', { method: 'POST', body: { current: view.querySelector('#pc').value, next } });
      e.target.reset();
      show(msg, true, 'Mot de passe modifié.');
    } catch (ex) { show(msg, false, ex.message); }
  };
  view.querySelector('#out').onclick = logout;

  // Installation de l'application (Android/Chrome : bouton ; iPhone : explication)
  const btn = view.querySelector('#install');
  const hint = view.querySelector('#install-hint');
  const refresh = () => {
    if (isInstalled()) { btn.classList.add('hidden'); hint.textContent = 'Application installée sur cet appareil.'; return; }
    if (installPrompt) { btn.classList.remove('hidden'); hint.textContent = ''; return; }
    hint.textContent = /iphone|ipad/i.test(navigator.userAgent)
      ? 'Pour installer l’application : touchez Partager ⬆︎ puis « Sur l’écran d’accueil ».'
      : 'Pour installer l’application : menu du navigateur ⋮ puis « Installer l’application » ou « Ajouter à l’écran d’accueil ».';
  };
  btn.onclick = async () => { if (await promptInstall()) toast('Installation en cours…'); refresh(); };
  document.addEventListener('sesame:installable', refresh, { once: true });
  refresh();
}

// ------------------------------------------------------------------ À propos
function pageAbout() {
  const a = state.app;
  const s = state.settings;
  view.innerHTML = `
    <div class="card"><div class="about-hero"><img src="/img/logo-sesame.svg" alt="">
      <div><div class="brand-name">Sésame</div><div class="muted">by HKF Staff Group — billetterie sécurisée</div>
      <p class="mt"><span class="version-tag">Version ${h(a.version)}</span> <span class="muted">du ${h(fmtDate(a.released + 'T12:00:00Z', false))}</span></p></div></div></div>
    <div class="grid grid-2 mt">
      <div class="card"><h2>L’événement</h2><dl class="kv">
        <dt>Nom</dt><dd><b>${h(s.event_name)}</b> — ${h(s.event_tagline)}</dd>
        <dt>Date</dt><dd>${h(s.event_date)} · ${h(s.event_time)}</dd>
        <dt>Lieu</dt><dd>${h(s.event_place)}</dd>
        <dt>Tarifs</dt><dd>Solo ${fmtMoney(s.price_solo)} · Couple ${fmtMoney(s.price_couple)} ${h(s.currency)}</dd>
        <dt>Organisateur</dt><dd>${h(s.organizer)}</dd></dl></div>
      <div class="card"><h2>Comment Sésame protège les tickets</h2>
        <ul class="plain-list">
          <li><b>QR signé</b> : chaque QR porte une signature numérique (Ed25519) que seul le serveur sait produire. Un faux fait sur Photoshop ou un générateur de QR est refusé.</li>
          <li><b>Une seule entrée</b> : au scan, le ticket est marqué « entré ». Une copie ou une capture d’écran du même ticket est refusée dès le 2<sup>e</sup> passage.</li>
          <li><b>Empreinte de couleurs</b> : les 12 pastilles du ticket correspondent à celles affichées par le scanner : l’agent voit tout de suite un ticket retouché.</li>
          <li><b>Un paiement = un ticket</b> : un même N° de transaction ne peut pas servir deux fois.</li>
          <li><b>Tout est tracé</b> : ventes, modifications, envois, scans et connexions figurent au journal.</li>
        </ul></div>
    </div>
    <div class="card mt"><h2>Informations techniques</h2><dl class="kv">
      <dt>Application</dt><dd>${h(a.name)} ${h(a.version)}</dd>
      <dt>Serveur</dt><dd>PHP ${h(a.php)} · base SQLite</dd>
      <dt>Connecté</dt><dd>${h(state.me.display_name)} (${h(ROLE_LABEL[state.me.role])})</dd>
      <dt>Réalisation</dt><dd>HKF Staff Group</dd></dl></div>`;
}

// ------------------------------------------------------------------ Tickets papier (non nominatifs, vendus hors application)
async function pagePaper() {
  const s = state.settings;
  const cur = h(s.currency);
  const closed = s.sales_open !== '1';
  const { batches } = await api('/api/batches');
  view.innerHTML = `
    <div class="page-head"><div><h1>Tickets papier</h1>
      <p>Tickets sans nom, imprimés en lot et vendus hors application (commerçants, points de vente). Le nom est écrit à la main lors de la vente.</p></div></div>
    ${closed ? '<div class="alert alert-warn">Les ventes sont fermées : impossible de générer un lot.</div>' : ''}
    <div class="grid grid-2">
      <form class="card" id="bf"><h2>Nouveau lot</h2><div id="bf-err" class="alert alert-error hidden"></div>
        <div class="types">
          <div class="type-opt"><input type="radio" name="bt" id="b-solo" value="solo" checked><label for="b-solo"><div class="type-name">SOLO</div>
            <div class="type-price">${fmtMoney(s.price_solo)} <small>${cur}</small></div><div class="type-desc">1 entrée par ticket</div></label></div>
          <div class="type-opt couple"><input type="radio" name="bt" id="b-couple" value="couple"><label for="b-couple"><div class="type-name">COUPLE</div>
            <div class="type-price">${fmtMoney(s.price_couple)} <small>${cur}</small></div><div class="type-desc">2 entrées par ticket</div></label></div>
        </div>
        <div class="field"><label for="b-qty">Nombre de tickets *</label>
          <input class="input" id="b-qty" type="number" inputmode="numeric" min="1" max="300" value="20" required>
          <span class="hint">Vous téléchargez ensuite un PDF A4 : 6 tickets par page (ex. 100 tickets = 17 pages), tous différents, bord à bord, séparés par un trait de découpe en pointillés.</span></div>
        <div class="field"><label for="b-to">Remis à (commerçant, point de vente)</label>
          <input class="input" id="b-to" maxlength="60" placeholder="Ex. Boutique Chez Maman, Fidjrossè"></div>
        <button class="btn btn-green btn-block" ${closed ? 'disabled' : ''}>${ICONS.print} Générer le lot</button>
      </form>
      <div class="card"><h2>Comment ça marche</h2><ul class="plain-list">
        <li>Les tickets portent « Titulaire : <b>${h(s.organizer)} –</b> » suivi d'une ligne : le vendeur y écrit le nom du client au stylo.</li>
        <li><b>Hors recette</b> : l'argent est encaissé hors application, ces tickets ne sont pas comptés dans la recette.</li>
        <li><b>Même sécurité</b> : chaque ticket a un code unique signé. Une photocopie ne passe qu'une fois ; un faux est refusé.</li>
        <li><b>Invendus, lot perdu ou volé</b> : « Annuler les invendus » bloque d'un coup tous les tickets du lot pas encore passés à l'entrée.</li>
        <li><b>Impression</b> : envoyez le PDF à l’imprimeur (A4 couleur, taille réelle 100 %), il coupe sur les traits. Chaque téléchargement est inscrit au journal.</li></ul></div>
    </div>
    <div class="card mt"><h2>Lots</h2><div class="table-wrap" id="bl"></div></div>`;

  const list = view.querySelector('#bl');
  const lotRows = (rows) => `<table class="table"><thead><tr><th>Lot</th><th>Type</th><th>Tickets</th><th>Remis à</th><th>Créé</th><th>Utilisés</th><th></th></tr></thead><tbody>
    ${rows.map((b) => `<tr data-id="${b.id}">
      <td class="mono nowrap"><b>Lot ${b.id}</b><br><span class="muted">N° ${fmtSerial(b.first_serial)}–${fmtSerial(b.last_serial)}</span></td>
      <td>${typePill(b)}</td>
      <td>${b.quantity}${b.revoked ? `<br><span class="pill pill-bad">${b.revoked} annulé(s)</span>` : ''}</td>
      <td>${h(b.consignee || '—')}</td>
      <td class="nowrap">${fmtDate(b.created_at)}<br><span class="muted">${h(b.created_by_name)}${b.print_count ? ` · PDF téléchargé ${b.print_count}×` : ' · PDF pas encore téléchargé'}</span></td>
      <td>${b.used} / ${b.quantity}</td>
      <td><div class="row-actions"><button class="btn btn-sm" data-print>${ICONS.download} PDF A4</button>
        <button class="btn btn-ghost btn-sm" data-see>${ICONS.eye} Voir les tickets</button>
        <button class="btn btn-ghost btn-sm" data-edit title="Modifier « Remis à »" aria-label="Modifier « Remis à »">${ICONS.edit}</button>
        ${b.quantity - b.used - b.revoked > 0 ? '<button class="btn btn-danger btn-sm" data-revoke title="Annuler tous les tickets du lot pas encore passés à l’entrée">Annuler les invendus</button>' : ''}</div></td>
    </tr>`).join('')}</tbody></table>`;
  const bindLots = () => list.querySelectorAll('tr[data-id]').forEach((tr) => {
    const b = batches.find((x) => String(x.id) === tr.dataset.id);
    tr.querySelector('[data-print]').onclick = () => reprintBatch(b);
    tr.querySelector('[data-see]').onclick = () => batchDetail(b.id);
    tr.querySelector('[data-edit]').onclick = async () => {
      const to = await askDialog({ title: `Lot ${b.id} · remis à`, message: 'Commerçant ou point de vente qui a reçu ce lot (laisser vide pour effacer).',
        input: { label: 'Remis à', value: b.consignee || '', maxlength: 60, placeholder: 'Ex. Boutique Chez Maman, Fidjrossè' }, okLabel: 'Enregistrer' });
      if (to === null) return;
      try { await api(`/api/batches/${b.id}`, { method: 'PATCH', body: { consignee: to } }); toast('Lot modifié'); pagePaper(); } catch (ex) { toast(ex.message, true); }
    };
    const rv = tr.querySelector('[data-revoke]');
    if (rv) rv.onclick = () => revokeUnusedDialog(b, pagePaper);
  });
  if (batches.length) paginate(list, batches, lotRows, bindLots);
  else list.innerHTML = '<div class="empty"><img src="/img/mascotte/09_reflechit.svg" alt="">Aucun lot pour l’instant.</div>';

  view.querySelector('#bf').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    btn.disabled = true;
    try {
      const r = await api('/api/batches', { method: 'POST', body: {
        type: view.querySelector('input[name=bt]:checked').value,
        quantity: Number(view.querySelector('#b-qty').value),
        consignee: view.querySelector('#b-to').value } });
      toast(`Lot ${r.batch.id} créé : ${r.batch.quantity} tickets`);
      await pagePaper();
      printBatch(r.batch, r.tickets);
    } catch (ex) { formError(view.querySelector('#bf-err'), ex.message); btn.disabled = false; }
  };
}

/** Réimpression : confirmation dans l'application si le lot a déjà été imprimé. */
async function reprintBatch(b) {
  if (b.print_count && !(await confirmDialog(`Télécharger à nouveau le PDF du lot ${b.id} ?`,
    `Ce lot a déjà été téléchargé ${b.print_count} fois. Une nouvelle impression met des copies en circulation (mêmes codes : chacun ne passera qu’une fois à l’entrée).`,
    { okLabel: 'Continuer' }))) return;
  try { const r = await api(`/api/batches/${b.id}`); printBatch(r.batch, r.tickets); } catch (ex) { toast(ex.message, true); }
}

async function revokeUnusedDialog(b, onDone) {
  const reason = await askDialog({
    title: `Annuler les invendus du lot ${b.id} ?`,
    message: 'Tous les tickets de ce lot qui ne sont pas encore passés à l’entrée seront refusés au scan.',
    input: { label: 'Motif', required: true, placeholder: 'Ex. invendus rendus, lot perdu' },
    okLabel: 'Annuler les invendus', danger: true });
  if (!reason) return;
  try { const r = await api(`/api/batches/${b.id}/revoke-unused`, { method: 'POST', body: { reason } }); toast(`${r.revoked} ticket(s) annulé(s)`); onDone && onDone(); }
  catch (ex) { toast(ex.message, true); }
}

/** Détail d'un lot : la liste de ses tickets (10 par page), chacun avec « Voir » et « Télécharger ». */
async function batchDetail(id) {
  const { batch: b, tickets } = await api(`/api/batches/${id}`);
  const m = openModal(`${modalHead(`Lot ${b.id} · ${b.quantity} ticket(s) ${b.type === 'couple' ? 'Couple' : 'Solo'}`)}
    <p class="muted">N° ${fmtSerial(b.first_serial)}–${fmtSerial(b.last_serial)} · remis à <b>${h(b.consignee || '—')}</b> · ${b.used} utilisé(s)${b.revoked ? ` · ${b.revoked} annulé(s)` : ''}</p>
    <div class="btns mt"><button class="btn btn-sm" id="bd-print">${ICONS.print} PDF du lot à imprimer</button></div>
    <div class="table-wrap mt" id="bd-list"></div>`);
  m.querySelector('#bd-print').onclick = () => reprintBatch(b);
  const box = m.querySelector('#bd-list');
  paginate(box, tickets, (rows) => `<table class="table"><thead><tr><th>N°</th><th>Code</th><th>Titulaire</th><th>Statut</th><th>Empreinte</th><th></th></tr></thead><tbody>
    ${rows.map((t, i) => `<tr data-id="${t.id}"><td class="mono">${fmtSerial(t.serial)}</td><td class="code">${h(t.code)}</td>
      <td>${h(holderOf(t))}</td><td>${statusPill(t)}</td><td><span data-fp="${i}"></span></td><td>${ticketRowButtons(t)}</td></tr>`).join('')}</tbody></table>`,
  (rows) => {
    hydrateFingerprints(box, rows.map((t) => t.fingerprint));
    bindTicketRowButtons(box, rows, (tid) => ticketDetail(tid, null, () => batchDetail(id)));
  });
}

/**
 * Planches A4 au format PDF, à envoyer à l'imprimeur : chaque ticket du lot est unique (son code, son N°, son QR signé),
 * posé bord à bord sur la page ; un trait de découpe en pointillés marque le bord de chaque ticket. Tout est fait dans le navigateur.
 */
const SHEET_FORMATS = {
  // Tickets bord à bord : le trait de découpe en pointillés est posé exactement sur la limite entre deux tickets
  // (aucun blanc à recouper). gap > 0 laisserait un espace blanc entre les tickets.
  // 6 par page : A4 paysage, 2 colonnes × 3 rangées, ticket de 13,8 × 5,2 cm (QR ≈ 2,3 cm)
  6: { pageW: 297, pageH: 210, cols: 2, rows: 3, tw: 138, gap: 0, px: 1600, label: '6 par page · ticket 13,8 × 5,2 cm (recommandé)' },
  // 4 par page : A4 portrait, 1 colonne × 4 rangées, ticket de 17,5 × 6,7 cm (QR ≈ 3 cm)
  4: { pageW: 210, pageH: 297, cols: 1, rows: 4, tw: 175, gap: 0, px: 1900, label: '4 par page · grand ticket 17,5 × 6,7 cm' },
};

async function printBatch(batch, tickets) {
  const s = state.settings;
  const typeName = batch.type === 'couple' ? 'Couple' : 'Solo';
  const m = openModal(`${modalHead(`PDF à imprimer · lot ${batch.id}`)}
    <p><b>${tickets.length} tickets ${typeName}</b>, tous différents (N° ${fmtSerial(batch.first_serial)} à ${fmtSerial(batch.last_serial)}).</p>
    <div class="field"><label>Format sur la feuille A4</label>
      ${Object.entries(SHEET_FORMATS).sort((x, y) => y[0] - x[0]).map(([k, f], i) => `<label class="radio-line"><input type="radio" name="pf" value="${k}" ${i === 0 ? 'checked' : ''}>
        <span>${f.label} : <b>${Math.ceil(tickets.length / k)} page(s)</b></span></label>`).join('')}</div>
    <div id="pp-run" class="hidden"><p id="pp-status">Préparation des tickets… <b id="pp-n">0</b> / ${tickets.length}</p>
      <div class="progress"><i id="pp-bar"></i></div></div>
    <button class="btn btn-green btn-block mt" id="pp-go">${ICONS.download} Télécharger le PDF</button>
    <p class="hint muted mt">À dire à l'imprimeur : <b>A4, couleur, taille réelle (100 %, sans « ajuster à la page »)</b>, puis couper sur les <b>pointillés</b> : ils marquent le bord exact de chaque ticket.
      Chaque ticket est unique : n'en photocopiez pas, imprimez le PDF.</p>`, { small: true });
  const go = m.querySelector('#pp-go');
  go.onclick = async () => {
    const fmt = SHEET_FORMATS[m.querySelector('input[name=pf]:checked').value];
    go.disabled = true;
    m.querySelectorAll('input[name=pf]').forEach((r) => (r.disabled = true));
    m.querySelector('#pp-run').classList.remove('hidden');
    const bar = m.querySelector('#pp-bar');
    try {
      const images = [];
      for (let i = 0; i < tickets.length; i++) {
        if (!document.body.contains(m)) return; // fenêtre fermée : on arrête
        images.push(await ticketJpeg(tickets[i], fmt.px));
        m.querySelector('#pp-n').textContent = String(i + 1);
        bar.style.width = ((i + 1) / tickets.length) * 100 + '%';
      }
      m.querySelector('#pp-status').textContent = 'Assemblage du PDF…';
      const footer = (p, n, first, last) => `${s.event_name} · ${s.organizer} · Lot ${batch.id} · ${typeName} · N° ${fmtSerial(first.serial)} à ${fmtSerial(last.serial)} · page ${p}/${n}` +
        ' · Imprimer en A4 couleur, taille réelle (100 %) · couper sur les pointillés';
      const pdf = buildSheetPdf(images, tickets, fmt, footer);
      const name = `tickets-lot-${batch.id}-${typeName.toLowerCase()}-${tickets.length}.pdf`;
      const url = URL.createObjectURL(pdf);
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      api(`/api/batches/${batch.id}/printed`, { method: 'POST' }).catch(() => {});
      m.querySelector('#pp-status').innerHTML = `<b>PDF téléchargé</b> : ${h(name)} (${Math.ceil(tickets.length / (fmt.cols * fmt.rows))} page(s), ${(pdf.size / 1048576).toFixed(1)} Mo).
        Envoyez ce fichier à l'imprimeur.`;
      go.disabled = false;
      go.innerHTML = `${ICONS.download} Télécharger à nouveau`;
    } catch (ex) { m.querySelector('#pp-status').textContent = ex.message; go.disabled = false; }
  };
}

/** Ticket en JPEG (coins droits pour la coupe) : { bytes, w, h }. */
async function ticketJpeg(t, width) {
  const png = await window.SesameTicket.renderPng(t, state.settings, { width, print: true });
  const bmp = await createImageBitmap(png);
  const canvas = document.createElement('canvas');
  canvas.width = bmp.width; canvas.height = bmp.height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bmp, 0, 0);
  bmp.close?.();
  const jpg = await new Promise((ok, ko) => canvas.toBlob((b) => (b ? ok(b) : ko(new Error('Conversion de l’image impossible'))), 'image/jpeg', 0.86));
  return { bytes: new Uint8Array(await jpg.arrayBuffer()), w: canvas.width, h: canvas.height };
}

/**
 * Petit générateur PDF (sans bibliothèque) : images JPEG posées en grille, traits de coupe, pied de page.
 * Unités PDF : points (1 mm = 72 / 25,4 pt), origine en bas à gauche.
 */
function buildSheetPdf(images, tickets, fmt, footer) {
  const pt = (mm) => (mm * 72) / 25.4;
  const n = (v) => (Math.round(v * 100) / 100).toString();
  const th = (fmt.tw * images[0].h) / images[0].w;
  const g = fmt.gap;
  // Grille : chaque case = ticket + g ; les traits de découpe passent au milieu des espaces (et à g/2 autour du bloc).
  const left = (fmt.pageW - fmt.cols * (fmt.tw + g)) / 2;
  const top = (fmt.pageH - fmt.rows * (th + g)) / 2;
  const perPage = fmt.cols * fmt.rows;
  const pageCount = Math.ceil(images.length / perPage);
  // Texte : Helvetica en WinAnsi (accents français pris en charge)
  const winAnsi = (str) => {
    let out = '';
    for (const ch of String(str).replace(/[–—]/g, '-').replace(/[’‘]/g, "'")) {
      const c = ch.codePointAt(0);
      const b = c < 128 || (c >= 160 && c < 256) ? c : 63;
      out += b === 40 || b === 41 || b === 92 ? '\\' + String.fromCharCode(b) : String.fromCharCode(b);
    }
    return out;
  };
  const latin1 = (str) => { const u = new Uint8Array(str.length); for (let i = 0; i < str.length; i++) u[i] = str.charCodeAt(i) & 255; return u; };

  const parts = [];
  const offsets = [];
  let size = 0;
  const push = (x) => { const u = typeof x === 'string' ? latin1(x) : x; parts.push(u); size += u.length; };
  const obj = (id, body, stream) => {
    offsets[id] = size;
    if (stream) {
      push(`${id} 0 obj\n${body.replace('>>', `/Length ${stream.length} >>`)}\nstream\n`);
      push(stream);
      push('\nendstream\nendobj\n');
    } else push(`${id} 0 obj\n${body}\nendobj\n`);
  };

  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  const FONT = 3;
  const firstImg = 4;
  const firstPage = firstImg + images.length;
  const kids = [];
  for (let p = 0; p < pageCount; p++) kids.push(`${firstPage + p * 2} 0 R`);
  const ZAPF = firstPage + pageCount * 2;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${pageCount} >>`);
  obj(FONT, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  images.forEach((im, i) => obj(firstImg + i,
    `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode >>`, im.bytes));

  const PW = pt(fmt.pageW);
  const PH = pt(fmt.pageH);
  for (let p = 0; p < pageCount; p++) {
    const from = p * perPage;
    const count = Math.min(perPage, images.length - from);
    let c = '';
    for (let k = 0; k < count; k++) {
      const col = k % fmt.cols;
      const row = Math.floor(k / fmt.cols);
      const x = pt(left + g / 2 + col * (fmt.tw + g));
      const y = PH - pt(top + g / 2 + row * (th + g) + th);
      c += `q ${n(pt(fmt.tw))} 0 0 ${n(pt(th))} ${n(x)} ${n(y)} cm /Im${from + k} Do Q\n`;
    }
    // Traits de découpe en pointillés sur le bord de chaque ticket (limite commune entre deux tickets), d'un bord à l'autre de la feuille
    const rowsUsed = Math.ceil(count / fmt.cols);
    const yCut = (j) => top + j * (th + g);
    const xCut = (i) => left + i * (fmt.tw + g);
    const lastY = rowsUsed === fmt.rows ? fmt.pageH : yCut(rowsUsed);
    c += '0.8 w 0.55 0.6 0.65 RG [4 2.5] 0 d\n';
    for (let j = 0; j <= rowsUsed; j++) c += `0 ${n(PH - pt(yCut(j)))} m ${n(PW)} ${n(PH - pt(yCut(j)))} l S\n`;
    for (let i = 0; i <= fmt.cols; i++) c += `${n(pt(xCut(i)))} ${n(PH)} m ${n(pt(xCut(i)))} ${n(PH - pt(lastY))} l S\n`;
    c += '[] 0 d\n';
    // Ciseaux au début de chaque trait horizontal
    for (let j = 0; j <= rowsUsed; j++) {
      const y = PH - pt(yCut(j));
      c += `1 1 1 rg ${n(pt(3) - 1)} ${n(y - 5)} 14 10 re f BT /F2 10 Tf 0.35 0.4 0.45 rg ${n(pt(3))} ${n(y - 3.5)} Td (\\042) Tj ET\n`;
    }
    // Pied de page sur fond blanc (il croise les traits verticaux)
    const bottomMargin = fmt.pageH - yCut(fmt.rows);
    const text = winAnsi(footer(p + 1, pageCount, tickets[from], tickets[from + count - 1]));
    const fy = Math.max(2, Math.min(6, bottomMargin / 2 - 1));
    c += `1 1 1 rg ${n(pt(left) - 2)} ${n(pt(fy) - 2.5)} ${n(text.length * 3.6 + 4)} 10 re f\n`;
    c += `BT /F1 7 Tf 0.36 0.42 0.48 rg ${n(pt(left))} ${n(pt(fy))} Td (${text}) Tj ET\n`;
    const xobjs = Array.from({ length: count }, (_, k) => `/Im${from + k} ${firstImg + from + k} 0 R`).join(' ');
    obj(firstPage + p * 2, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(PW)} ${n(PH)}] /Resources << /Font << /F1 ${FONT} 0 R /F2 ${ZAPF} 0 R >> /XObject << ${xobjs} >> >> /Contents ${firstPage + p * 2 + 1} 0 R >>`);
    obj(firstPage + p * 2 + 1, '<< >>', latin1(c));
  }
  obj(ZAPF, '<< /Type /Font /Subtype /Type1 /BaseFont /ZapfDingbats >>');
  const total = ZAPF + 1;
  const xref = size;
  let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
  for (let i = 1; i < total; i++) x += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  push(x + `trailer\n<< /Size ${total} /Root 1 0 R /Info << /Title (${winAnsi('Tickets ' + state.settings.event_name)}) /Producer (Sesame by HKF Staff Group) >> >>\nstartxref\n${xref}\n%%EOF\n`);
  return new Blob(parts, { type: 'application/pdf' });
}

