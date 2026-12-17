/**
 * Tests de bout en bout des protections anti-fraude de Sésame.
 * Démarre l'application PHP (php -S) sur une base temporaire, puis simule vendeurs, agents et fraudeurs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DATA = mkdtempSync(join(tmpdir(), 'sesame-test-'));
const PHP = process.env.PHP_BIN || 'php';
const PORT = 18000 + Math.floor(Math.random() * 2000);
const BASE = `http://127.0.0.1:${PORT}`;
const env = { ...process.env, DATA_DIR: DATA };
let server;

class Client {
  cookie = '';
  async req(method, url, body, { csrf = true, headers = {} } = {}) {
    const res = await fetch(BASE + url, {
      method,
      redirect: 'manual',
      headers: {
        ...(csrf ? { 'X-Sesame': '1' } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(this.cookie ? { Cookie: this.cookie } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers.get('set-cookie');
    if (set) this.cookie = set.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('json') ? await res.json() : await res.text();
    return { status: res.status, data, headers: res.headers };
  }
  login(username, password) {
    return this.req('POST', '/api/login', { username, password });
  }
}

const admin = new Client();
const vendeur = new Client();
const agent = new Client();
const agent2 = new Client();

const sell = (body) => vendeur.req('POST', '/api/tickets', { payment_method: 'especes', type: 'solo', ...body });

test.before(async () => {
  const out = execFileSync(PHP, ['bin/sesame', 'create-admin', 'admin'], { cwd: ROOT, env, encoding: 'utf8' });
  const adminPass = out.match(/Mot de passe : (\S+)/)[1];
  server = spawn(PHP, ['-S', `127.0.0.1:${PORT}`, '-t', 'public', 'public/index.php'], { cwd: ROOT, env, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(BASE + '/api/health')).ok) break;
    } catch { /* démarrage */ }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal((await admin.login('admin', adminPass)).status, 200);
  for (const [client, username, role] of [[vendeur, 'vente1', 'vendeur'], [agent, 'porte1', 'agent'], [agent2, 'porte2', 'agent']]) {
    const r = await admin.req('POST', '/api/users', { username, display_name: username, role });
    assert.equal(r.status, 201);
    assert.equal((await client.login(username, r.data.password)).status, 200);
  }
});

test.after(() => {
  server?.kill();
  try { rmSync(DATA, { recursive: true, force: true }); } catch { /* Windows : fichier verrouillé */ }
});

test('pages : redirection vers la connexion, en-têtes de sécurité', async () => {
  const r = await new Client().req('GET', '/app');
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), '/connexion');
  const login = await new Client().req('GET', '/connexion');
  assert.equal(login.status, 200);
  assert.match(login.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(login.headers.get('x-frame-options'), 'DENY');
});

test("mauvais mot de passe refusé, sans fuite d'information", async () => {
  const c = new Client();
  const r1 = await c.login('admin', 'faux');
  const r2 = await c.login('nexistepas', 'faux');
  assert.equal(r1.status, 401);
  assert.equal(r2.status, 401);
  assert.equal(r1.data.error, r2.data.error);
});

test('connexion bloquée après trop de tentatives', async () => {
  const c = new Client();
  let last;
  for (let i = 0; i < 10; i++) last = await c.login('cible', 'x' + i);
  assert.equal(last.status, 429);
});

test("requêtes sans en-tête anti-CSRF ou d'une autre origine rejetées", async () => {
  const body = { type: 'solo', holder_name: 'X', payment_method: 'especes' };
  assert.equal((await vendeur.req('POST', '/api/tickets', body, { csrf: false })).status, 403);
  assert.equal((await vendeur.req('POST', '/api/tickets', body, { headers: { Origin: 'https://site-pirate.example' } })).status, 403);
});

test('les rôles sont respectés', async () => {
  assert.equal((await agent.req('POST', '/api/tickets', { type: 'solo', holder_name: 'X', payment_method: 'especes' })).status, 403);
  assert.equal((await agent.req('GET', '/api/tickets')).status, 403);
  assert.equal((await vendeur.req('GET', '/api/users')).status, 403);
  assert.equal((await vendeur.req('POST', '/api/scan/verify', { code: 'DV-0000-0000' })).status, 403);
  assert.equal((await new Client().req('GET', '/api/tickets')).status, 401);
});

test('vente solo : prix, code unique, données de rendu', async () => {
  const r = await sell({ holder_name: 'Aïcha KOUDJO', holder_phone: '01 97 00 00 00', payment_method: 'mtn_momo', payment_ref: 'MP2612.0001' });
  assert.equal(r.status, 201);
  const t = r.data.ticket;
  assert.equal(t.price, 3000);
  assert.match(t.code, /^DV-[0-9A-Z]{4}-[0-9A-Z]{4}$/);
  assert.equal(t.holder_phone, '0197000000');
  // QR = adresse de la page publique ; les données signées sont après « # » (jamais envoyées au serveur par un navigateur)
  assert.match(t.qr_payload, new RegExp(`^${BASE.replace(/\./g, '\\.')}/e#HKF1\\.${t.code}\\.${t.serial}\\.S\\.[A-Za-z0-9_-]{86}$`));
  assert.match(t.fp, /^[0-9a-f]{64}$/);
  assert.equal(t.fingerprint.length, 12);
});

test('la signature est un Ed25519 standard vérifiable avec la clé publique', async () => {
  const { data } = await sell({ holder_name: 'Verif' });
  const pem = execFileSync(PHP, ['bin/sesame', 'public-key'], { cwd: ROOT, env, encoding: 'utf8' });
  const [, code, serial, tc, sig] = data.ticket.qr_payload.split('#')[1].split('.');
  const ok = crypto.verify(null, Buffer.from(`sesame|HKF1|${code}|${serial}|${tc}`), crypto.createPublicKey(pem), Buffer.from(sig, 'base64url'));
  assert.ok(ok);
});

test('une même référence de paiement ne peut pas produire deux tickets', async () => {
  const body = { holder_name: 'Copieur', payment_method: 'moov_money', payment_ref: 'REF-DOUBLE' };
  assert.equal((await sell(body)).status, 201);
  assert.equal((await sell({ ...body, holder_name: 'Autre' })).status, 409);
});

test('paiement mobile sans référence refusé', async () => {
  assert.equal((await sell({ holder_name: 'X', payment_method: 'mtn_momo' })).status, 400);
});

test('ticket solo : 1er scan valide, la copie est refusée', async () => {
  const { data } = await sell({ holder_name: 'Jean', holder_phone: '0100000000' });
  const payload = data.ticket.qr_payload;

  const v1 = await agent.req('POST', '/api/scan/verify', { payload });
  assert.equal(v1.data.result, 'valid');
  assert.equal(v1.data.ticket.holder_name, 'Jean');
  assert.equal(v1.data.ticket.holder_phone, undefined, 'un agent ne voit pas le téléphone');
  assert.equal(v1.data.ticket.qr_payload, undefined);

  assert.equal((await agent.req('POST', '/api/scan/checkin', { ticket_id: data.ticket.id, count: 1 })).status, 200);

  const v2 = await agent2.req('POST', '/api/scan/verify', { payload });
  assert.equal(v2.data.result, 'used');
  assert.equal(v2.data.checkins[0].agent, 'porte1');
  assert.equal((await agent2.req('POST', '/api/scan/checkin', { ticket_id: data.ticket.id, count: 1 })).status, 409);
  const detail = await admin.req('GET', `/api/tickets/${data.ticket.id}`);
  assert.equal(detail.data.ticket.replay_attempts, 1);
});

test('plusieurs validations simultanées de la même copie : une seule entrée', async () => {
  const { data } = await sell({ holder_name: 'Course' });
  const results = await Promise.all([agent, agent2, agent].map((a) => a.req('POST', '/api/scan/checkin', { ticket_id: data.ticket.id, count: 1 })));
  assert.equal(results.filter((r) => r.status === 200).length, 1);
  assert.equal((await admin.req('GET', `/api/tickets/${data.ticket.id}`)).data.ticket.entries_used, 1);
});

test('ticket couple : 2 entrées max, en une ou deux fois', async () => {
  const { data } = await sell({ type: 'couple', holder_name: 'A', partner_name: 'B' });
  assert.equal(data.ticket.price, 5000);
  assert.equal(data.ticket.max_entries, 2);
  const payload = data.ticket.qr_payload;
  assert.equal((await agent.req('POST', '/api/scan/checkin', { ticket_id: data.ticket.id, count: 1 })).status, 200);
  const v = await agent.req('POST', '/api/scan/verify', { payload });
  assert.equal(v.data.result, 'valid');
  assert.equal(v.data.remaining, 1);
  assert.equal((await agent.req('POST', '/api/scan/checkin', { ticket_id: data.ticket.id, count: 2 })).status, 409);
  assert.equal((await agent.req('POST', '/api/scan/checkin', { ticket_id: data.ticket.id, count: 1 })).status, 200);
  assert.equal((await agent.req('POST', '/api/scan/verify', { payload })).data.result, 'used');
});

test('faux tickets : QR modifié, signature inventée, autre clé, QR étranger, code deviné', async () => {
  const { data } = await sell({ holder_name: 'Vrai' });
  const parts = data.ticket.qr_payload.split('#')[1].split('.');
  const verify = async (payload) => (await agent.req('POST', '/api/scan/verify', { payload })).data.result;

  assert.equal(await verify([parts[0], parts[1], parts[2], 'C', parts[4]].join('.')), 'forged', 'SOLO transformé en COUPLE');
  assert.equal(await verify(`${BASE}/e#` + [parts[0], parts[1], parts[2], 'C', parts[4]].join('.')), 'forged', 'idem dans l’adresse');
  assert.equal(await verify('https://exemple.com/e#HKF1.bidon'), 'invalid');
  assert.equal(await verify(['HKF1', 'DV-ABCD-EFGH', '999', 'S', crypto.randomBytes(64).toString('base64url')].join('.')), 'forged');

  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  const otherSig = crypto.sign(null, Buffer.from(`sesame|HKF1|${parts[1]}|${parts[2]}|S`), privateKey).toString('base64url');
  assert.equal(await verify([...parts.slice(0, 4), otherSig].join('.')), 'forged', 'signature faite avec une autre clé');

  assert.equal(await verify('https://exemple.com'), 'invalid');
  assert.equal((await agent.req('POST', '/api/scan/verify', { code: 'DV-ZZZZ-ZZZZ' })).data.result, 'forged');

  const alerts = await admin.req('GET', '/api/audit?level=alert');
  assert.ok(alerts.data.entries.filter((e) => e.action === 'scan.faux_ticket').length >= 3);
});

test('saisie manuelle tolérante (minuscules, O/0, espaces)', async () => {
  const { data } = await sell({ holder_name: 'Manuel' });
  const typed = data.ticket.code.toLowerCase().replace(/-/g, ' ').replace(/0/g, 'o');
  const r = await agent.req('POST', '/api/scan/verify', { code: typed });
  assert.equal(r.data.result, 'valid');
  assert.equal(r.data.ticket.code, data.ticket.code);
});

test("ticket annulé refusé à l'entrée ; seul un admin peut annuler", async () => {
  const { data } = await sell({ holder_name: 'Rembourse' });
  assert.equal((await vendeur.req('POST', `/api/tickets/${data.ticket.id}/revoke`, { reason: 'x' })).status, 403);
  assert.equal((await admin.req('POST', `/api/tickets/${data.ticket.id}/revoke`, { reason: 'Remboursé' })).status, 200);
  assert.equal((await agent.req('POST', '/api/scan/verify', { payload: data.ticket.qr_payload })).data.result, 'revoked');
  assert.equal((await agent.req('POST', '/api/scan/checkin', { ticket_id: data.ticket.id, count: 1 })).status, 409);
});

test('un compte désactivé perd immédiatement sa session', async () => {
  const r = await admin.req('POST', '/api/users', { username: 'temp', display_name: 'Temp', role: 'agent' });
  const c = new Client();
  await c.login('temp', r.data.password);
  assert.equal((await c.req('GET', '/api/me')).status, 200);
  const id = (await admin.req('GET', '/api/users')).data.users.find((u) => u.username === 'temp').id;
  await admin.req('PATCH', `/api/users/${id}`, { active: false });
  assert.equal((await c.req('GET', '/api/me')).status, 401);
});

test("le dernier admin ne peut pas être retiré", async () => {
  const me = (await admin.req('GET', '/api/me')).data.user;
  assert.equal((await admin.req('PATCH', `/api/users/${me.id}`, { role: 'agent' })).status, 400);
});

test("recherche : les jokers SQL sont traités comme du texte", async () => {
  await sell({ holder_name: 'Cent%Pour' });
  const r = await vendeur.req('GET', '/api/tickets?q=' + encodeURIComponent('%'));
  assert.ok(r.data.tickets.length >= 1);
  assert.ok(r.data.tickets.every((t) => t.holder_name.includes('%')));
});

test("export CSV protégé contre l'injection de formules", async () => {
  await sell({ holder_name: '=HYPERLINK("x")' });
  const r = await admin.req('GET', '/api/tickets/export.csv');
  assert.ok(r.data.includes(`"'=HYPERLINK(""x"")"`));
  assert.equal((await vendeur.req('GET', '/api/tickets/export.csv')).status, 403);
});

test('fichiers sensibles inaccessibles depuis le web', async () => {
  for (const p of ['/../storage/sesame.db', '/app/Api.php', '/.htaccess']) {
    const r = await new Client().req('GET', p);
    assert.notEqual(r.status, 200, p);
  }
});

test('profil : chacun modifie ses infos et son mot de passe ; identifiant unique', async () => {
  const r = await admin.req('POST', '/api/users', { username: 'profil1', display_name: 'Profil', role: 'agent', phone: '+229 01 00 00 00' });
  const c = new Client();
  await c.login('profil1', r.data.password);
  const up = await c.req('PATCH', '/api/me', { display_name: 'Profil Modifié', username: 'Profil.Deux', phone: '0197 00 00 00' });
  assert.equal(up.status, 200);
  assert.equal(up.data.user.display_name, 'Profil Modifié');
  assert.equal(up.data.user.username, 'profil.deux');
  assert.equal(up.data.user.phone, '0197000000');
  assert.ok(up.data.app.version);
  assert.equal((await c.req('PATCH', '/api/me', { username: 'vente1' })).status, 409);
  assert.equal((await c.req('POST', '/api/me/password', { current: 'mauvais', next: 'nouveau-mdp-1' })).status, 400);
  assert.equal((await c.req('POST', '/api/me/password', { current: r.data.password, next: 'nouveau-mdp-1' })).status, 200);
  assert.equal((await new Client().login('profil.deux', 'nouveau-mdp-1')).status, 200);
});

test("équipe : l'admin modifie nom, identifiant, téléphone et rôle ; un vendeur ne peut pas", async () => {
  const r = await admin.req('POST', '/api/users', { username: 'membre1', display_name: 'Membre', role: 'agent' });
  const id = (await admin.req('GET', '/api/users')).data.users.find((u) => u.username === 'membre1').id;
  assert.equal(r.status, 201);
  const up = await admin.req('PATCH', `/api/users/${id}`, { display_name: 'Membre Plage', username: 'membre.plage', phone: '0160000000', role: 'vendeur' });
  assert.equal(up.status, 200);
  const u = (await admin.req('GET', '/api/users')).data.users.find((x) => x.id === id);
  assert.deepEqual([u.display_name, u.username, u.phone, u.role], ['Membre Plage', 'membre.plage', '0160000000', 'vendeur']);
  assert.equal((await vendeur.req('PATCH', `/api/users/${id}`, { display_name: 'Pirate' })).status, 403);
});

test('ticket : correction des infos ; paiement modifiable par un admin seulement ; QR inchangé', async () => {
  const { data } = await sell({ type: 'couple', holder_name: 'Ama', partner_name: 'Kofi', holder_phone: '0100000001' });
  const t = data.ticket;
  const up = await vendeur.req('PATCH', `/api/tickets/${t.id}`, { holder_name: 'Amah', partner_name: 'Koffi', holder_phone: '0100000002' });
  assert.equal(up.status, 200);
  assert.deepEqual([up.data.ticket.holder_name, up.data.ticket.partner_name, up.data.ticket.holder_phone], ['Amah', 'Koffi', '0100000002']);
  assert.equal(up.data.ticket.qr_payload, t.qr_payload);
  assert.equal(up.data.ticket.type, 'couple');
  assert.equal((await vendeur.req('PATCH', `/api/tickets/${t.id}`, { payment_method: 'mtn_momo', payment_ref: 'X1' })).status, 403);
  assert.equal((await admin.req('PATCH', `/api/tickets/${t.id}`, { payment_method: 'mtn_momo', payment_ref: '' })).status, 400);
  assert.equal((await admin.req('PATCH', `/api/tickets/${t.id}`, { payment_method: 'moov_money', payment_ref: 'REF-DOUBLE' })).status, 409);
  const ok = await admin.req('PATCH', `/api/tickets/${t.id}`, { payment_method: 'mtn_momo', payment_ref: 'MTN-777' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.ticket.payment_ref, 'MTN-777');
  assert.equal((await agent.req('PATCH', `/api/tickets/${t.id}`, { holder_name: 'X' })).status, 403);
  const hist = (await admin.req('GET', `/api/tickets/${t.id}`)).data.history;
  assert.ok(hist.some((a) => a.action === 'ticket.modifie'));
});

test('application installable : manifeste et service worker servis', async () => {
  const m = await new Client().req('GET', '/manifest.webmanifest');
  assert.equal(m.status, 200);
  const sw = await new Client().req('GET', '/sw.js');
  assert.equal(sw.status, 200);
  assert.ok(String(sw.data).includes("startsWith('/api/')"));
});

test('les pages chargent JS et CSS avec un marqueur de version (anti-cache après déploiement)', async () => {
  const r = await new Client().req('GET', '/connexion');
  assert.match(r.data, /href="\/css\/sesame\.css\?v=[0-9a-f]{10}"/);
  assert.match(r.data, /src="\/js\/login\.js\?v=[0-9a-f]{10}"/);
});

test('photo de profil : vrai format vérifié, taille limitée, visible seulement connecté, droits respectés', async () => {
  const png = readFileSync(join(ROOT, 'public/build/icons/icon-192.png'));
  const put = (client, url, bytes, type) => fetch(BASE + url, {
    method: 'PUT', headers: { 'X-Sesame': '1', 'Content-Type': type, Cookie: client.cookie }, body: bytes,
  });
  const r = await put(vendeur, '/api/me/avatar', png, 'image/png');
  assert.equal(r.status, 200);
  const v = (await r.json()).avatar_v;
  const me = (await vendeur.req('GET', '/api/me')).data.user;
  assert.equal(me.avatar_v, v);

  const img = await fetch(`${BASE}/api/avatars/${me.id}?v=${v}`, { headers: { Cookie: agent.cookie } });
  assert.equal(img.status, 200);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.from(await img.arrayBuffer()).equals(png));
  assert.equal((await fetch(`${BASE}/api/avatars/${me.id}`)).status, 401);

  // Faux fichier image (texte / script déguisé) et fichier trop lourd refusés
  assert.equal((await put(vendeur, '/api/me/avatar', Buffer.from('<script>alert(1)</script>'), 'image/jpeg')).status, 400);
  assert.equal((await put(vendeur, '/api/me/avatar', Buffer.concat([png, Buffer.alloc(310_000)]), 'image/png')).status, 413);

  // Un vendeur ne change pas la photo d'un autre ; l'admin oui
  assert.equal((await put(vendeur, `/api/users/${me.id}/avatar`, png, 'image/png')).status, 403);
  assert.equal((await put(admin, `/api/users/${me.id}/avatar`, png, 'image/png')).status, 200);
  assert.ok((await admin.req('GET', '/api/users')).data.users.find((u) => u.id === me.id).avatar_v);

  assert.equal((await vendeur.req('DELETE', '/api/me/avatar')).status, 200);
  assert.equal((await vendeur.req('GET', '/api/me')).data.user.avatar_v, null);
});

test('tickets papier : lot sans nom, hors recette, codes uniques signés, copie refusée, invendus annulables', async () => {
  const before = (await admin.req('GET', '/api/stats')).data;

  // Droits : seul l'admin génère des lots
  assert.equal((await vendeur.req('POST', '/api/batches', { type: 'solo', quantity: 3 })).status, 403);
  assert.equal((await admin.req('POST', '/api/batches', { type: 'solo', quantity: 0 })).status, 400);
  assert.equal((await admin.req('POST', '/api/batches', { type: 'solo', quantity: 301 })).status, 400);

  const r = await admin.req('POST', '/api/batches', { type: 'couple', quantity: 5, consignee: 'Boutique Chez Maman' });
  assert.equal(r.status, 201);
  const { batch, tickets } = r.data;
  assert.equal(batch.quantity, 5);
  assert.equal(tickets.length, 5);
  assert.equal(new Set(tickets.map((t) => t.code)).size, 5, 'chaque ticket a son propre code');
  assert.equal(new Set(tickets.map((t) => t.qr_payload)).size, 5);
  for (const t of tickets) {
    assert.equal(t.kind, 'papier');
    assert.equal(t.holder_name, '');
    assert.equal(t.max_entries, 2);
    assert.equal(t.batch_id, batch.id);
  }

  // Pas de recette ni de vente comptée ; personnes attendues comptées
  const after = (await admin.req('GET', '/api/stats')).data;
  assert.equal(after.totals.revenue, before.totals.revenue);
  assert.equal(after.totals.tickets, before.totals.tickets);
  assert.equal(after.totals.persons, before.totals.persons + 10);
  assert.equal(after.paper.printed - (before.paper?.printed || 0), 5);

  // Au scan : valide, signalé comme papier avec son lot ; une photocopie ne repasse pas
  const [t1, t2] = tickets;
  const v = await agent.req('POST', '/api/scan/verify', { payload: t1.qr_payload });
  assert.equal(v.data.result, 'valid');
  assert.equal(v.data.ticket.kind, 'papier');
  assert.equal(v.data.batch.consignee, 'Boutique Chez Maman');
  assert.equal((await agent.req('POST', '/api/scan/checkin', { ticket_id: t1.id, count: 2 })).status, 200);
  assert.equal((await agent2.req('POST', '/api/scan/verify', { payload: t1.qr_payload })).data.result, 'used');

  // Nom ajouté après coup (facultatif), paiement non modifiable
  assert.equal((await vendeur.req('PATCH', `/api/tickets/${t2.id}`, { holder_name: 'Koffi', partner_name: 'Ama' })).status, 200);
  assert.equal((await vendeur.req('PATCH', `/api/tickets/${t2.id}`, { holder_name: '' })).status, 200);
  assert.equal((await admin.req('PATCH', `/api/tickets/${t2.id}`, { payment_method: 'mtn_momo', payment_ref: 'X' })).status, 400);

  // Impression tracée, liste filtrable
  assert.equal((await admin.req('POST', `/api/batches/${batch.id}/printed`)).data.print_count, 1);
  const list = (await admin.req('GET', `/api/tickets?kind=papier&batch=${batch.id}`)).data.tickets;
  assert.equal(list.length, 5);

  // Lot rendu ou perdu : les 4 non utilisés sont annulés, le ticket déjà entré ne bouge pas
  assert.equal((await vendeur.req('POST', `/api/batches/${batch.id}/revoke-unused`, { reason: 'x' })).status, 403);
  const rv = await admin.req('POST', `/api/batches/${batch.id}/revoke-unused`, { reason: 'Invendus rendus' });
  assert.equal(rv.data.revoked, 4);
  assert.equal((await agent.req('POST', '/api/scan/verify', { payload: t2.qr_payload })).data.result, 'revoked');
  const lots = (await admin.req('GET', '/api/batches')).data.batches;
  const lot = lots.find((b) => b.id === batch.id);
  assert.deepEqual([lot.used, lot.revoked, lot.consignee, lot.print_count], [1, 4, 'Boutique Chez Maman', 1]);
  assert.equal((await vendeur.req('GET', '/api/batches')).status, 403);
});

test('remise à zéro (serveur) : confirmation exigée, sauvegarde, tickets et lots supprimés, comptes conservés', async () => {
  const run = (...a) => { try { return { code: 0, out: execFileSync(PHP, [join(ROOT, 'bin/sesame'), ...a], { env, encoding: 'utf8', stdio: 'pipe' }) }; } catch (e) { return { code: e.status, out: String(e.stderr) }; } };
  const before = (await admin.req('GET', '/api/tickets')).data.tickets.length;
  assert.ok(before > 0);
  assert.notEqual(run('reset-data').code, 0); // sans « CONFIRMER » : rien n'est supprimé
  assert.equal((await admin.req('GET', '/api/tickets')).data.tickets.length, before);
  const r = run('reset-data', 'CONFIRMER');
  assert.equal(r.code, 0);
  assert.match(r.out, /Sauvegarde : .*sesame-avant-remise-a-zero-/);
  assert.equal((await admin.req('GET', '/api/tickets')).data.tickets.length, 0);
  assert.equal((await admin.req('GET', '/api/batches')).data.batches.length, 0);
  assert.equal((await admin.req('GET', '/api/me')).status, 200); // comptes et sessions conservés
  const audit = (await admin.req('GET', '/api/audit')).data.entries;
  assert.ok(audit.some((a) => a.action === 'cli.remise_a_zero'));
  // La numérotation repart de 1
  const t = await admin.req('POST', '/api/batches', { type: 'solo', quantity: 2 });
  assert.equal(t.data.batch.id, 1);
  assert.equal(t.data.tickets[0].serial, 1);
});

test('page publique /e : affiche et infos de l’événement, sans connexion, sans rien révéler du ticket', async () => {
  const anon = new Client();
  await admin.req('PUT', '/api/settings', { promo_url: 'https://www.tiktok.com/@hkfstaff/video/123' });
  const r = await anon.req('GET', '/e');
  assert.equal(r.status, 200);
  assert.match(r.data, /affiche\.jpg/);
  assert.match(r.data, /href="https:\/\/www\.tiktok\.com\/@hkfstaff\/video\/123"/);
  assert.match(r.data, /billet d'entrée/);
  assert.doesNotMatch(r.data, /DV-[0-9A-Z]{4}-[0-9A-Z]{4}/);
  assert.equal((await admin.req('PUT', '/api/settings', { promo_url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await admin.req('PUT', '/api/settings', { promo_url: 'https://x.com/"><script>' })).status, 400);
  await admin.req('PUT', '/api/settings', { promo_url: '' });
  assert.doesNotMatch((await anon.req('GET', '/e')).data, /Voir la vidéo/);
});
