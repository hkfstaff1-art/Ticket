<?php
declare(strict_types=1);

/** Routes de l'API Sésame. */
final class Api
{
    public const PAYMENT_METHODS = [
        'especes' => 'Espèces',
        'mtn_momo' => 'MTN MoMo',
        'moov_money' => 'Moov Money',
        'celtiis_cash' => 'Celtiis Cash',
        'virement' => 'Virement',
        'autre' => 'Autre',
    ];
    /** Tickets papier : argent encaissé hors application (pas dans la recette). Jamais proposé à la vente. */
    private const PAPER_PAYMENT = 'hors_app';
    private const PAPER_PAYMENT_LABEL = 'Ticket papier · vendu hors application';
    private const PAPER_MAX = 300;
    private const ROLES = ['admin', 'vendeur', 'agent'];
    private const TICKET_SELECT = 'SELECT t.*, u.display_name AS created_by_name, rv.display_name AS revoked_by_name
        FROM tickets t JOIN users u ON u.id = t.created_by LEFT JOIN users rv ON rv.id = t.revoked_by';

    public static function dispatch(string $method, string $path): never
    {
        $routes = [
            ['POST', '#^/api/login$#', 'login'],
            ['POST', '#^/api/logout$#', 'logout'],
            ['GET', '#^/api/me$#', 'me'],
            ['PATCH', '#^/api/me$#', 'updateMe'],
            ['POST', '#^/api/me/password$#', 'changePassword'],
            ['PUT', '#^/api/me/avatar$#', 'putMyAvatar'],
            ['DELETE', '#^/api/me/avatar$#', 'deleteMyAvatar'],
            ['GET', '#^/api/avatars/(\d+)$#', 'getAvatar'],
            ['PUT', '#^/api/users/(\d+)/avatar$#', 'putUserAvatar'],
            ['DELETE', '#^/api/users/(\d+)/avatar$#', 'deleteUserAvatar'],
            ['PUT', '#^/api/settings$#', 'saveSettings'],
            ['POST', '#^/api/tickets$#', 'createTicket'],
            ['GET', '#^/api/tickets$#', 'listTickets'],
            ['GET', '#^/api/tickets/export\.csv$#', 'exportCsv'],
            ['GET', '#^/api/tickets/(\d+)$#', 'showTicket'],
            ['PATCH', '#^/api/tickets/(\d+)$#', 'updateTicket'],
            ['POST', '#^/api/tickets/(\d+)/downloaded$#', 'downloaded'],
            ['POST', '#^/api/tickets/(\d+)/revoke$#', 'revoke'],
            ['POST', '#^/api/tickets/(\d+)/restore$#', 'restore'],
            ['POST', '#^/api/scan/verify$#', 'verify'],
            ['POST', '#^/api/scan/checkin$#', 'checkin'],
            ['GET', '#^/api/scan/stats$#', 'scanStats'],
            ['GET', '#^/api/stats$#', 'stats'],
            ['GET', '#^/api/users$#', 'listUsers'],
            ['POST', '#^/api/users$#', 'createUser'],
            ['PATCH', '#^/api/users/(\d+)$#', 'updateUser'],
            ['POST', '#^/api/users/(\d+)/reset-password$#', 'resetPassword'],
            ['GET', '#^/api/audit$#', 'audit'],
            ['GET', '#^/api/batches$#', 'listBatches'],
            ['POST', '#^/api/batches$#', 'createBatch'],
            ['GET', '#^/api/batches/(\d+)$#', 'showBatch'],
            ['PATCH', '#^/api/batches/(\d+)$#', 'updateBatch'],
            ['POST', '#^/api/batches/(\d+)/printed$#', 'batchPrinted'],
            ['POST', '#^/api/batches/(\d+)/revoke-unused$#', 'revokeUnused'],
            ['GET', '#^/api/health$#', 'health'],
        ];
        foreach ($routes as [$m, $re, $fn]) {
            if (preg_match($re, $path, $mm)) {
                if ($m !== $method) {
                    continue;
                }
                $args = array_map('intval', array_slice($mm, 1));
                Http::json(self::$fn(...$args));
            }
        }
        throw new HttpError(404, 'Route inconnue');
    }

    // ============================================================ Auth
    private static function login(): array
    {
        $username = mb_strtolower(Http::str(Http::input('username'), 40));
        $password = (string) (is_string(Http::input('password')) ? Http::input('password') : '');
        $wait = Http::rateHit('ip:' . Http::ip(), 30, 900) ?: Http::rateHit('user:' . $username, 8, 900);
        if ($wait) {
            Auth::audit('login.bloque', 'warn', null, ['username' => $username]);
            throw new HttpError(429, 'Trop de tentatives. Réessayez dans ' . (int) ceil($wait / 60) . ' min.');
        }
        $user = Db::one('SELECT * FROM users WHERE username = ?', [$username]);
        $ok = Security::verifyPassword($password, $user['pass_hash'] ?? null);
        if (!$user || !$ok || !$user['active']) {
            Auth::audit('login.echec', 'warn', null, ['username' => $username]);
            throw new HttpError(401, 'Identifiants incorrects');
        }
        Http::rateReset('user:' . $username);
        if (password_needs_rehash($user['pass_hash'], defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT)) {
            Db::run('UPDATE users SET pass_hash = ? WHERE id = ?', [Security::hashPassword($password), $user['id']]);
        }
        Auth::login((int) $user['id']);
        Db::run("UPDATE users SET last_login_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [$user['id']]);
        Auth::audit('login', 'info', null, null, (int) $user['id']);
        return ['ok' => true, 'role' => $user['role']];
    }

    private static function logout(): array
    {
        if (Auth::$user) {
            Auth::audit('logout');
        }
        Auth::logout();
        return ['ok' => true];
    }

    private static function me(): array
    {
        Auth::require();
        $u = Db::one('SELECT u.id, u.username, u.display_name, u.role, u.phone, u.created_at, u.last_login_at, a.version AS avatar_v
            FROM users u LEFT JOIN avatars a ON a.user_id = u.id WHERE u.id = ?', [Auth::$user['id']]);
        $u['id'] = (int) $u['id'];
        return [
            'user' => $u, 'rights' => Auth::rights(), 'settings' => Db::settings(), 'payment_methods' => self::PAYMENT_METHODS,
            'app' => ['name' => 'Sésame by HKF', 'version' => SESAME_VERSION, 'released' => SESAME_RELEASED, 'php' => PHP_VERSION],
        ];
    }

    /** Chacun modifie son propre profil (nom affiché, identifiant, téléphone). */
    private static function updateMe(): array
    {
        Auth::require();
        $body = Http::body();
        $me = Db::one('SELECT * FROM users WHERE id = ?', [Auth::$user['id']]);
        $display = array_key_exists('display_name', $body) ? Http::str($body['display_name'], 50, true, 'Nom affiché') : $me['display_name'];
        $username = array_key_exists('username', $body) ? self::validUsername($body['username'], (int) $me['id']) : $me['username'];
        $phone = array_key_exists('phone', $body) ? self::phone($body['phone']) : $me['phone'];
        Db::run('UPDATE users SET display_name = ?, username = ?, phone = ? WHERE id = ?', [$display, $username, $phone, $me['id']]);
        Auth::audit('profil.modifie', 'info', null, self::diff($me, ['display_name' => $display, 'username' => $username, 'phone' => $phone]));
        return self::me();
    }

    // ============================================================ Photos de profil
    private const AVATAR_MAX = 300_000;
    private const AVATAR_TYPES = [IMAGETYPE_JPEG => 'image/jpeg', IMAGETYPE_PNG => 'image/png', IMAGETYPE_WEBP => 'image/webp'];

    /** Le corps de la requête est l'image elle-même ; son vrai format est vérifié (pas seulement l'en-tête). */
    private static function saveAvatar(int $userId): array
    {
        $raw = (string) file_get_contents('php://input', false, null, 0, self::AVATAR_MAX + 1);
        if ($raw === '') {
            throw new HttpError(400, 'Aucune image reçue');
        }
        if (strlen($raw) > self::AVATAR_MAX) {
            throw new HttpError(413, 'Image trop lourde (300 Ko maximum)');
        }
        $info = @getimagesizefromstring($raw);
        $mime = $info ? (self::AVATAR_TYPES[$info[2]] ?? null) : null;
        if ($mime === null || $info[0] < 16 || $info[1] < 16 || $info[0] > 2048 || $info[1] > 2048) {
            throw new HttpError(400, 'Format non accepté : photo JPEG, PNG ou WebP');
        }
        $version = substr(hash('sha256', $raw), 0, 12);
        $st = Db::pdo()->prepare('INSERT INTO avatars(user_id, mime, data, version) VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET mime = excluded.mime, data = excluded.data, version = excluded.version');
        $st->bindValue(1, $userId, PDO::PARAM_INT);
        $st->bindValue(2, $mime);
        $st->bindValue(3, $raw, PDO::PARAM_LOB);
        $st->bindValue(4, $version);
        $st->execute();
        return ['ok' => true, 'avatar_v' => $version];
    }

    private static function putMyAvatar(): array
    {
        Auth::require();
        $r = self::saveAvatar((int) Auth::$user['id']);
        Auth::audit('profil.photo');
        return $r;
    }

    private static function deleteMyAvatar(): array
    {
        Auth::require();
        Db::run('DELETE FROM avatars WHERE user_id = ?', [Auth::$user['id']]);
        Auth::audit('profil.photo', 'info', null, ['photo' => 'retirée']);
        return ['ok' => true, 'avatar_v' => null];
    }

    private static function putUserAvatar(int $id): array
    {
        Auth::require('users');
        $u = Db::one('SELECT username FROM users WHERE id = ?', [$id]) ?? throw new HttpError(404, 'Utilisateur introuvable');
        $r = self::saveAvatar($id);
        Auth::audit('utilisateur.photo', 'info', null, ['membre' => $u['username']]);
        return $r;
    }

    private static function deleteUserAvatar(int $id): array
    {
        Auth::require('users');
        $u = Db::one('SELECT username FROM users WHERE id = ?', [$id]) ?? throw new HttpError(404, 'Utilisateur introuvable');
        Db::run('DELETE FROM avatars WHERE user_id = ?', [$id]);
        Auth::audit('utilisateur.photo', 'info', null, ['membre' => $u['username'], 'photo' => 'retirée']);
        return ['ok' => true, 'avatar_v' => null];
    }

    /** Photo servie uniquement aux membres connectés ; l'URL contient la version (?v=) donc mise en cache privée. */
    private static function getAvatar(int $id): never
    {
        Auth::require();
        $a = Db::one('SELECT mime, data FROM avatars WHERE user_id = ?', [$id]) ?? throw new HttpError(404, 'Pas de photo');
        header('Content-Type: ' . $a['mime']);
        header('Content-Length: ' . strlen($a['data']));
        header('Cache-Control: private, max-age=2592000, immutable');
        header('Content-Disposition: inline');
        echo $a['data'];
        exit;
    }

    private static function validUsername(mixed $v, ?int $exceptId = null): string
    {
        $username = mb_strtolower(Http::str($v, 30, true, 'Identifiant'));
        if (!preg_match('/^[a-z0-9._-]{3,30}$/', $username)) {
            throw new HttpError(400, 'Identifiant : 3 à 30 caractères (lettres, chiffres, . _ -)');
        }
        if (Db::value('SELECT 1 FROM users WHERE username = ? AND id <> ?', [$username, $exceptId ?? 0])) {
            throw new HttpError(409, 'Cet identifiant est déjà utilisé');
        }
        return $username;
    }

    private static function phone(mixed $v): ?string
    {
        return preg_replace('/[^\d+]/', '', Http::str($v, 20, false, 'Téléphone')) ?: null;
    }

    /** @return array<string,array{0:mixed,1:mixed}> champs modifiés : [avant, après] */
    private static function diff(array $before, array $after): array
    {
        $out = [];
        foreach ($after as $k => $v) {
            if ((string) ($before[$k] ?? '') !== (string) ($v ?? '')) {
                $out[$k] = ($before[$k] ?? '∅') . ' → ' . ($v ?? '∅');
            }
        }
        return $out;
    }

    private static function changePassword(): array
    {
        Auth::require();
        $current = (string) Http::input('current');
        $next = (string) Http::input('next');
        $hash = Db::value('SELECT pass_hash FROM users WHERE id = ?', [Auth::$user['id']]);
        if (!Security::verifyPassword($current, $hash ?: null)) {
            throw new HttpError(400, 'Mot de passe actuel incorrect');
        }
        if (mb_strlen($next) < 8) {
            throw new HttpError(400, 'Le nouveau mot de passe doit faire au moins 8 caractères');
        }
        Db::run('UPDATE users SET pass_hash = ? WHERE id = ?', [Security::hashPassword($next), Auth::$user['id']]);
        Db::run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', [Auth::$user['id'], Auth::$sessionHash]);
        Auth::audit('motdepasse.change');
        return ['ok' => true];
    }

    // ============================================================ Paramètres
    private static function saveSettings(): array
    {
        Auth::require('settings');
        $rules = [
            'event_name' => [40, true, "Nom de l'événement"],
            'event_tagline' => [60, false, 'Accroche'],
            'organizer' => [30, true, 'Organisateur'],
            'event_date' => [40, true, 'Date'],
            'event_time' => [30, true, 'Heure'],
            'event_place' => [40, true, 'Lieu'],
            'currency' => [8, true, 'Devise'],
        ];
        $body = Http::body();
        $changes = [];
        foreach ($rules as $k => [$max, $req, $label]) {
            if (array_key_exists($k, $body)) {
                $changes[$k] = Http::str($body[$k], $max, $req, $label);
            }
        }
        foreach (['price_solo', 'price_couple'] as $k) {
            if (array_key_exists($k, $body)) {
                $n = $body[$k];
                if (!is_int($n) || $n < 0 || $n > 10_000_000) {
                    throw new HttpError(400, 'Prix invalide');
                }
                $changes[$k] = (string) $n;
            }
        }
        if (array_key_exists('promo_url', $body)) {
            $u = Http::str($body['promo_url'], 300, false, 'Lien de la vidéo');
            if ($u !== '' && (!preg_match('~^https://[^\s<>"]+$~', $u) || !filter_var($u, FILTER_VALIDATE_URL))) {
                throw new HttpError(400, 'Lien de la vidéo : collez une adresse complète qui commence par https://');
            }
            $changes['promo_url'] = $u;
        }
        if (array_key_exists('sales_open', $body)) {
            $changes['sales_open'] = $body['sales_open'] ? '1' : '0';
        }
        Db::tx(function () use ($changes) {
            foreach ($changes as $k => $v) {
                Db::run('UPDATE settings SET value = ? WHERE key = ?', [$v, $k]);
            }
        });
        Auth::audit('parametres.modifies', 'info', null, $changes);
        return ['settings' => Db::settings()];
    }

    // ============================================================ Tickets
    /** @param array<string,mixed> $t */
    public static function publicTicket(array $t, bool $full = true): array
    {
        $out = [
            'id' => (int) $t['id'], 'code' => $t['code'], 'serial' => (int) $t['serial'], 'type' => $t['type'],
            'price' => (int) $t['price'], 'holder_name' => $t['holder_name'], 'partner_name' => $t['partner_name'],
            'max_entries' => (int) $t['max_entries'], 'entries_used' => (int) $t['entries_used'], 'status' => $t['status'],
            'created_at' => $t['created_at'], 'first_checkin_at' => $t['first_checkin_at'], 'last_checkin_at' => $t['last_checkin_at'],
            'replay_attempts' => (int) $t['replay_attempts'], 'revoked_at' => $t['revoked_at'], 'revoke_reason' => $t['revoke_reason'],
            'fingerprint' => Security::fingerprintColors($t['code']),
            'kind' => $t['kind'] ?? 'nominatif', 'batch_id' => isset($t['batch_id']) ? (int) $t['batch_id'] : null,
        ];
        if (!$full) {
            return $out;
        }
        return $out + [
            'holder_phone' => $t['holder_phone'], 'payment_method' => $t['payment_method'],
            'payment_method_label' => self::paymentLabel($t['payment_method']),
            'payment_ref' => $t['payment_ref'], 'note' => $t['note'],
            'created_by_name' => $t['created_by_name'] ?? null, 'revoked_by_name' => $t['revoked_by_name'] ?? null,
            // Données nécessaires au dessin du ticket (fait dans le navigateur)
            'qr_payload' => Security::qrContent($t), 'fp' => Security::fingerprintHex($t['code']),
        ];
    }

    private static function paymentLabel(string $m): string
    {
        return $m === self::PAPER_PAYMENT ? self::PAPER_PAYMENT_LABEL : (self::PAYMENT_METHODS[$m] ?? $m);
    }

    private static function ticket(int $id): array
    {
        $t = Db::one(self::TICKET_SELECT . ' WHERE t.id = ?', [$id]);
        if (!$t) {
            throw new HttpError(404, 'Ticket introuvable');
        }
        return $t;
    }

    private static function createTicket(): array
    {
        Auth::require('sell');
        $s = Db::settings();
        if (($s['sales_open'] ?? '1') !== '1') {
            throw new HttpError(409, 'Les ventes sont fermées (Paramètres).');
        }
        $type = Http::input('type');
        if (!in_array($type, ['solo', 'couple'], true)) {
            throw new HttpError(400, 'Type de ticket invalide');
        }
        $holder = Http::str(Http::input('holder_name'), 50, true, 'Nom du titulaire');
        $partner = $type === 'couple' ? (Http::str(Http::input('partner_name'), 50, false, 'Nom du/de la partenaire') ?: null) : null;
        $phone = preg_replace('/[^\d+]/', '', Http::str(Http::input('holder_phone'), 20, false, 'Téléphone')) ?: null;
        $method = (string) Http::input('payment_method');
        if (!isset(self::PAYMENT_METHODS[$method])) {
            throw new HttpError(400, 'Moyen de paiement invalide');
        }
        $ref = Http::str(Http::input('payment_ref'), 60, false, 'Référence de paiement') ?: null;
        if ($method !== 'especes' && $ref === null) {
            throw new HttpError(400, 'La référence de la transaction est obligatoire pour un paiement mobile / virement');
        }
        $note = null; // champ « note interne » retiré de l'interface
        $price = (int) ($type === 'couple' ? $s['price_couple'] : $s['price_solo']);
        $max = $type === 'couple' ? 2 : 1;

        if ($ref !== null) {
            $dup = Db::value('SELECT code FROM tickets WHERE payment_method = ? AND payment_ref = ?', [$method, $ref]);
            if ($dup) {
                Auth::audit('ticket.reference_deja_utilisee', 'warn', null, ['payment_method' => $method, 'payment_ref' => $ref, 'existing' => $dup]);
                throw new HttpError(409, "Cette référence de paiement a déjà servi pour le ticket $dup. Un paiement = un ticket.");
            }
        }
        try {
            $id = Db::tx(fn () => self::insertTicket([
                'type' => $type, 'price' => $price, 'holder_name' => $holder, 'partner_name' => $partner, 'holder_phone' => $phone,
                'payment_method' => $method, 'payment_ref' => $ref, 'note' => $note, 'max_entries' => $max,
            ]));
        } catch (PDOException $e) {
            if (str_contains($e->getMessage(), 'UNIQUE') && str_contains($e->getMessage(), 'payment')) {
                throw new HttpError(409, 'Cette référence de paiement a déjà servi. Un paiement = un ticket.');
            }
            throw $e;
        }
        $t = self::ticket($id);
        Auth::audit('ticket.cree', 'info', $id, ['code' => $t['code'], 'type' => $type, 'price' => $price, 'holder_name' => $holder]);
        http_response_code(201);
        return ['ticket' => self::publicTicket($t)];
    }

    /**
     * Insère un ticket signé (à appeler dans une transaction) : numéro suivant, code aléatoire unique, signature Ed25519.
     * @param array<string,mixed> $f
     */
    private static function insertTicket(array $f): int
    {
        $serial = (int) Db::value('SELECT COALESCE(MAX(serial), 0) + 1 FROM tickets');
        for ($i = 0; $i < 5; $i++) {
            $code = Security::randomCode();
            if (Db::value('SELECT 1 FROM tickets WHERE code = ?', [$code])) {
                continue;
            }
            Db::run('INSERT INTO tickets(code, serial, type, price, holder_name, partner_name, holder_phone, payment_method,
                payment_ref, note, max_entries, signature, created_by, kind, batch_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', [
                $code, $serial, $f['type'], $f['price'], $f['holder_name'], $f['partner_name'], $f['holder_phone'], $f['payment_method'],
                $f['payment_ref'], $f['note'], $f['max_entries'], Security::signTicket($code, $serial, $f['type']), Auth::$user['id'],
                $f['kind'] ?? 'nominatif', $f['batch_id'] ?? null,
            ]);
            return (int) Db::pdo()->lastInsertId();
        }
        throw new RuntimeException('Impossible de générer un code unique');
    }

    // ============================================================ Tickets papier (lots)
    private const BATCH_SELECT = "SELECT b.*, u.display_name AS created_by_name,
        (SELECT COUNT(*) FROM tickets t WHERE t.batch_id = b.id AND t.status = 'valid' AND t.entries_used > 0) AS used,
        (SELECT COUNT(*) FROM tickets t WHERE t.batch_id = b.id AND t.status = 'revoked') AS revoked,
        (SELECT MIN(serial) FROM tickets t WHERE t.batch_id = b.id) AS first_serial,
        (SELECT MAX(serial) FROM tickets t WHERE t.batch_id = b.id) AS last_serial
        FROM batches b JOIN users u ON u.id = b.created_by";

    /** @param array<string,mixed> $b */
    private static function publicBatch(array $b): array
    {
        foreach (['id', 'quantity', 'price', 'print_count', 'used', 'revoked', 'first_serial', 'last_serial'] as $k) {
            $b[$k] = (int) $b[$k];
        }
        unset($b['created_by']);
        return $b;
    }

    private static function batch(int $id): array
    {
        return Db::one(self::BATCH_SELECT . ' WHERE b.id = ?', [$id]) ?? throw new HttpError(404, 'Lot introuvable');
    }

    private static function listBatches(): array
    {
        Auth::require('paper');
        return ['batches' => array_map(fn ($b) => self::publicBatch($b), Db::all(self::BATCH_SELECT . ' ORDER BY b.id DESC'))];
    }

    /**
     * Génère un lot de tickets papier : chacun a son propre code et sa propre signature (une photocopie ne passe qu'une fois),
     * sans nom (« HKF Staff Group – » + ligne à remplir à la main) et sans encaissement dans l'application.
     */
    private static function createBatch(): array
    {
        Auth::require('paper');
        $s = Db::settings();
        if (($s['sales_open'] ?? '1') !== '1') {
            throw new HttpError(409, 'Les ventes sont fermées (Paramètres).');
        }
        $type = Http::input('type');
        if (!in_array($type, ['solo', 'couple'], true)) {
            throw new HttpError(400, 'Type de ticket invalide');
        }
        $qty = Http::input('quantity');
        if (!is_int($qty) && !(is_string($qty) && ctype_digit($qty))) {
            throw new HttpError(400, "Nombre d'exemplaires invalide");
        }
        $qty = (int) $qty;
        if ($qty < 1 || $qty > self::PAPER_MAX) {
            throw new HttpError(400, "Nombre d'exemplaires : de 1 à " . self::PAPER_MAX . ' par lot');
        }
        $consignee = Http::str(Http::input('consignee'), 60, false, 'Remis à') ?: null;
        $price = (int) ($type === 'couple' ? $s['price_couple'] : $s['price_solo']);
        $max = $type === 'couple' ? 2 : 1;
        $id = Db::tx(function () use ($type, $qty, $price, $max, $consignee) {
            Db::run('INSERT INTO batches(type, quantity, price, consignee, created_by) VALUES (?, ?, ?, ?, ?)', [$type, $qty, $price, $consignee, Auth::$user['id']]);
            $batchId = (int) Db::pdo()->lastInsertId();
            for ($i = 0; $i < $qty; $i++) {
                self::insertTicket([
                    'type' => $type, 'price' => $price, 'holder_name' => '', 'partner_name' => null, 'holder_phone' => null,
                    'payment_method' => self::PAPER_PAYMENT, 'payment_ref' => null, 'note' => null, 'max_entries' => $max,
                    'kind' => 'papier', 'batch_id' => $batchId,
                ]);
            }
            return $batchId;
        });
        Auth::audit('lot.cree', 'warn', null, ['lot' => $id, 'type' => $type, 'exemplaires' => $qty, 'remis_a' => $consignee]);
        http_response_code(201);
        return self::showBatch($id);
    }

    private static function showBatch(int $id): array
    {
        Auth::require('paper');
        $b = self::batch($id);
        $rows = Db::all(self::TICKET_SELECT . ' WHERE t.batch_id = ? ORDER BY t.serial', [$id]);
        return ['batch' => self::publicBatch($b), 'tickets' => array_map(fn ($t) => self::publicTicket($t), $rows)];
    }

    private static function updateBatch(int $id): array
    {
        Auth::require('paper');
        $b = self::batch($id);
        $consignee = Http::str(Http::input('consignee'), 60, false, 'Remis à') ?: null;
        Db::run('UPDATE batches SET consignee = ? WHERE id = ?', [$consignee, $id]);
        Auth::audit('lot.modifie', 'info', null, ['lot' => $id] + self::diff($b, ['consignee' => $consignee]));
        return ['batch' => self::publicBatch(self::batch($id))];
    }

    /** Chaque impression est tracée (réimprimer un lot = autant de copies en circulation). */
    private static function batchPrinted(int $id): array
    {
        Auth::require('paper');
        self::batch($id);
        Db::run("UPDATE batches SET print_count = print_count + 1, printed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?", [$id]);
        $n = (int) Db::value('SELECT print_count FROM batches WHERE id = ?', [$id]);
        Auth::audit('lot.imprime', $n > 1 ? 'warn' : 'info', null, ['lot' => $id, 'impression' => $n]);
        return ['ok' => true, 'print_count' => $n];
    }

    /** Invendus rendus, lot perdu ou volé : tous les tickets du lot pas encore utilisés sont annulés d'un coup. */
    private static function revokeUnused(int $id): array
    {
        Auth::require('paper');
        self::batch($id);
        $reason = Http::str(Http::input('reason'), 200, true, "Motif d'annulation");
        $n = Db::run("UPDATE tickets SET status = 'revoked', revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), revoked_by = ?, revoke_reason = ?
            WHERE batch_id = ? AND status = 'valid' AND entries_used = 0", [Auth::$user['id'], $reason, $id]);
        Auth::audit('lot.invendus_annules', 'warn', null, ['lot' => $id, 'tickets' => $n, 'reason' => $reason]);
        return ['revoked' => $n, 'batch' => self::publicBatch(self::batch($id))];
    }

    private static function listTickets(): array
    {
        Auth::require('list');
        $where = [];
        $params = [];
        $q = Http::str(Http::query('q'), 60);
        if ($q !== '') {
            $l = "LIKE ? ESCAPE '!'";
            $where[] = "(t.code $l OR t.holder_name $l OR t.partner_name $l OR t.holder_phone $l OR t.payment_ref $l OR t.serial = ?)";
            $like = '%' . preg_replace('/[%_!]/', '!$0', $q) . '%';
            array_push($params, $like, $like, $like, $like, $like, ctype_digit($q) ? (int) $q : -1);
        }
        $kind = Http::query('kind');
        if (in_array($kind, ['nominatif', 'papier'], true)) {
            $where[] = 't.kind = ?';
            $params[] = $kind;
        }
        $batch = Http::query('batch');
        if (is_string($batch) && ctype_digit($batch)) {
            $where[] = 't.batch_id = ?';
            $params[] = (int) $batch;
        }
        $type = Http::query('type');
        if (in_array($type, ['solo', 'couple'], true)) {
            $where[] = 't.type = ?';
            $params[] = $type;
        }
        $where[] = match (Http::query('status')) {
            'revoked' => "t.status = 'revoked'",
            'entered' => "t.status = 'valid' AND t.entries_used > 0",
            'waiting' => "t.status = 'valid' AND t.entries_used = 0",
            'alert' => 't.replay_attempts > 0',
            default => '1=1',
        };
        $rows = Db::all(self::TICKET_SELECT . ' WHERE ' . implode(' AND ', $where) . ' ORDER BY t.serial DESC LIMIT 1000', $params);
        return ['tickets' => array_map(fn ($t) => self::publicTicket($t), $rows)];
    }

    private static function showTicket(int $id): array
    {
        Auth::require('list');
        $t = self::ticket($id);
        return [
            'ticket' => self::publicTicket($t),
            'checkins' => self::checkinsOf($id),
            'history' => Db::all('SELECT a.at, a.action, a.level, a.details, u.display_name AS who FROM audit a
                LEFT JOIN users u ON u.id = a.user_id WHERE a.ticket_id = ? ORDER BY a.id DESC LIMIT 100', [$id]),
        ];
    }

    /**
     * Correction des informations d'un ticket (faute de frappe, téléphone...).
     * Le type (Solo/Couple), le code et le numéro ne changent jamais : ils sont signés dans le QR.
     * Vendeur : nom, partenaire, téléphone. Admin : en plus, moyen de paiement et référence.
     */
    private static function updateTicket(int $id): array
    {
        Auth::require('sell');
        $t = self::ticket($id);
        $body = Http::body();
        $new = [
            // Ticket papier : le nom peut rester vide (il est écrit à la main sur le ticket)
            'holder_name' => array_key_exists('holder_name', $body)
                ? Http::str($body['holder_name'], 50, $t['kind'] !== 'papier', 'Nom du titulaire') : $t['holder_name'],
            'partner_name' => $t['type'] === 'couple' && array_key_exists('partner_name', $body)
                ? (Http::str($body['partner_name'], 50, false, 'Nom du/de la partenaire') ?: null) : $t['partner_name'],
            'holder_phone' => array_key_exists('holder_phone', $body) ? self::phone($body['holder_phone']) : $t['holder_phone'],
            'payment_method' => $t['payment_method'],
            'payment_ref' => $t['payment_ref'],
        ];
        if ($t['kind'] === 'papier' && (array_key_exists('payment_method', $body) || array_key_exists('payment_ref', $body))) {
            throw new HttpError(400, 'Un ticket papier est payé hors application : pas de moyen de paiement à saisir');
        }
        if (Auth::can('revoke') && $t['kind'] !== 'papier') {
            if (array_key_exists('payment_method', $body)) {
                if (!isset(self::PAYMENT_METHODS[$body['payment_method']])) {
                    throw new HttpError(400, 'Moyen de paiement invalide');
                }
                $new['payment_method'] = $body['payment_method'];
            }
            if (array_key_exists('payment_ref', $body)) {
                $new['payment_ref'] = Http::str($body['payment_ref'], 60, false, 'Référence de paiement') ?: null;
            }
            if ($new['payment_method'] !== 'especes' && $new['payment_ref'] === null) {
                throw new HttpError(400, 'La référence de la transaction est obligatoire pour un paiement mobile / virement');
            }
            if ($new['payment_ref'] !== null && Db::value('SELECT code FROM tickets WHERE payment_method = ? AND payment_ref = ? AND id <> ?', [$new['payment_method'], $new['payment_ref'], $id])) {
                throw new HttpError(409, 'Cette référence de paiement a déjà servi pour un autre ticket.');
            }
        } elseif (array_key_exists('payment_method', $body) || array_key_exists('payment_ref', $body)) {
            throw new HttpError(403, 'Seul un admin peut modifier le paiement');
        }
        $changes = self::diff($t, $new);
        if ($changes) {
            Db::run('UPDATE tickets SET holder_name = ?, partner_name = ?, holder_phone = ?, payment_method = ?, payment_ref = ? WHERE id = ?',
                [$new['holder_name'], $new['partner_name'], $new['holder_phone'], $new['payment_method'], $new['payment_ref'], $id]);
            Auth::audit('ticket.modifie', 'warn', $id, $changes);
        }
        return ['ticket' => self::publicTicket(self::ticket($id))];
    }

    private static function checkinsOf(int $id): array
    {
        return Db::all('SELECT c.count, c.method, c.at, u.display_name AS agent FROM checkins c
            JOIN users u ON u.id = c.user_id WHERE c.ticket_id = ? ORDER BY c.id', [$id]);
    }

    private static function downloaded(int $id): array
    {
        Auth::require('list');
        $t = self::ticket($id);
        $how = in_array(Http::input('how'), ['telechargement', 'partage', 'impression'], true) ? Http::input('how') : 'telechargement';
        Auth::audit('ticket.telecharge', 'info', $id, ['code' => $t['code'], 'via' => $how]);
        return ['ok' => true];
    }

    private static function revoke(int $id): array
    {
        Auth::require('revoke');
        $reason = Http::str(Http::input('reason'), 200, true, "Motif d'annulation");
        $n = Db::run("UPDATE tickets SET status = 'revoked', revoked_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), revoked_by = ?, revoke_reason = ?
            WHERE id = ? AND status = 'valid'", [Auth::$user['id'], $reason, $id]);
        if (!$n) {
            throw new HttpError(409, 'Ticket introuvable ou déjà annulé');
        }
        Auth::audit('ticket.annule', 'warn', $id, ['reason' => $reason]);
        return ['ticket' => self::publicTicket(self::ticket($id))];
    }

    private static function restore(int $id): array
    {
        Auth::require('revoke');
        $n = Db::run("UPDATE tickets SET status = 'valid', revoked_at = NULL, revoked_by = NULL, revoke_reason = NULL
            WHERE id = ? AND status = 'revoked'", [$id]);
        if (!$n) {
            throw new HttpError(409, 'Ticket introuvable ou non annulé');
        }
        Auth::audit('ticket.retabli', 'warn', $id);
        return ['ticket' => self::publicTicket(self::ticket($id))];
    }

    private static function exportCsv(): never
    {
        Auth::require('audit');
        $rows = Db::all(self::TICKET_SELECT . ' ORDER BY t.serial');
        $cell = function ($v): string {
            $s = (string) ($v ?? '');
            if (preg_match('/^[=+\-@\t\r]/', $s)) {
                $s = "'" . $s; // anti-injection de formules Excel
            }
            return '"' . str_replace('"', '""', $s) . '"';
        };
        $lines = [implode(';', array_map($cell, ['N°', 'Code', 'Nature', 'Lot', 'Type', 'Prix', 'Titulaire', 'Partenaire', 'Téléphone', 'Paiement', 'Référence',
            'Vendu par', 'Créé le', 'Statut', 'Entrées', 'Max', 'Première entrée', 'Tentatives de réutilisation', 'Note']))];
        foreach ($rows as $t) {
            $lines[] = implode(';', array_map($cell, [$t['serial'], $t['code'], $t['kind'] === 'papier' ? 'papier' : 'nominatif', $t['batch_id'],
                $t['type'], $t['price'], $t['holder_name'], $t['partner_name'],
                $t['holder_phone'], self::paymentLabel($t['payment_method']), $t['payment_ref'], $t['created_by_name'], $t['created_at'],
                $t['status'] === 'revoked' ? 'ANNULÉ' : 'valide', $t['entries_used'], $t['max_entries'], $t['first_checkin_at'],
                $t['replay_attempts'], $t['note']]));
        }
        Auth::audit('export.csv', 'info', null, ['rows' => count($rows)]);
        header('Content-Type: text/csv; charset=utf-8');
        header('Content-Disposition: attachment; filename="tickets-sesame.csv"');
        header('Cache-Control: no-store');
        echo "\u{FEFF}" . implode("\r\n", $lines);
        exit;
    }

    // ============================================================ Contrôle à l'entrée
    private static function verify(): array
    {
        Auth::require('scan');
        if (Http::rateHit('scan:' . Auth::$user['id'], 120, 60)) {
            throw new HttpError(429, 'Trop de scans, patientez quelques secondes');
        }
        $payload = Http::input('payload');
        if (is_string($payload) && $payload !== '') {
            $method = 'qr';
            $extrait = mb_substr($payload, 0, 60);
            $v = Security::verifyPayload(mb_substr($payload, 0, 400));
            if (!$v['ok']) {
                if ($v['reason'] === 'format') {
                    Auth::audit('scan.qr_inconnu', 'warn', null, ['extrait' => $extrait]);
                    return ['result' => 'invalid', 'title' => 'QR NON RECONNU', 'message' => "Ce QR code n'est pas un ticket Sésame."];
                }
                Auth::audit('scan.faux_ticket', 'alert', null, ['code' => $v['code'] ?? null, 'extrait' => $extrait]);
                return ['result' => 'forged', 'title' => 'FAUX TICKET', 'message' => "Signature invalide : ce ticket a été falsifié. Refuser l'entrée."];
            }
            $t = Db::one('SELECT * FROM tickets WHERE code = ?', [$v['code']]);
            if (!$t || (int) $t['serial'] !== $v['serial'] || $t['type'] !== $v['type']) {
                Auth::audit('scan.signature_sans_ticket', 'alert', null, ['code' => $v['code']]);
                return ['result' => 'forged', 'title' => 'TICKET INCONNU', 'message' => "Ce ticket n'existe pas dans le registre. Refuser l'entrée et prévenir l'admin."];
            }
            $code = $t['code'];
        } else {
            $method = 'manuel';
            $code = Security::normalizeCode(Http::input('code'));
            if ($code === null) {
                return ['result' => 'invalid', 'title' => 'CODE INVALIDE', 'message' => 'Format attendu : ' . SESAME_CODE_PREFIX . '-XXXX-XXXX'];
            }
        }
        $t = Db::one(self::TICKET_SELECT . ' WHERE t.code = ?', [$code]);
        if (!$t) {
            Auth::audit('scan.code_inconnu', 'warn', null, ['code' => $code, 'method' => $method]);
            return ['result' => 'forged', 'title' => 'CODE INCONNU', 'message' => "Aucun ticket avec ce code. Refuser l'entrée."];
        }
        $id = (int) $t['id'];
        $base = ['ticket' => self::publicTicket($t, false), 'checkins' => self::checkinsOf($id), 'method' => $method];
        if ($t['batch_id']) {
            $base['batch'] = ['id' => (int) $t['batch_id'], 'consignee' => Db::value('SELECT consignee FROM batches WHERE id = ?', [$t['batch_id']]) ?: null];
        }
        if ($t['status'] === 'revoked') {
            Auth::audit('scan.ticket_annule', 'warn', $id, ['method' => $method]);
            return $base + ['result' => 'revoked', 'title' => 'TICKET ANNULÉ', 'message' => 'Annulé : ' . ($t['revoke_reason'] ?: 'sans motif')];
        }
        if ((int) $t['entries_used'] >= (int) $t['max_entries']) {
            Db::run('UPDATE tickets SET replay_attempts = replay_attempts + 1 WHERE id = ?', [$id]);
            Auth::audit('scan.deja_utilise', 'alert', $id, ['method' => $method]);
            $base['ticket']['replay_attempts']++;
            return $base + ['result' => 'used', 'title' => 'DÉJÀ UTILISÉ', 'message' => "Ce ticket a déjà servi. Probable copie : refuser l'entrée."];
        }
        Auth::audit('scan.ok', 'info', $id, ['method' => $method]);
        $used = (int) $t['entries_used'];
        $remaining = (int) $t['max_entries'] - $used;
        return $base + [
            'result' => 'valid', 'remaining' => $remaining,
            'title' => $used > 0 ? 'ENTRÉE RESTANTE' : 'TICKET VALIDE',
            'message' => $used > 0 ? "Déjà $used entrée(s). Reste $remaining."
                : ($t['kind'] === 'papier' ? "Ticket papier : vérifiez l'empreinte de couleurs, puis faites entrer." : "Vérifiez le nom et l'empreinte, puis faites entrer."),
        ];
    }

    private static function checkin(): array
    {
        Auth::require('scan');
        $id = Http::input('ticket_id');
        $count = Http::input('count') ?? 1;
        $method = Http::input('method') === 'manuel' ? 'manuel' : 'qr';
        if (!is_int($id) || !in_array($count, [1, 2], true)) {
            throw new HttpError(400, 'Requête invalide');
        }
        // Mise à jour ATOMIQUE : deux agents ne peuvent pas faire entrer deux fois le même ticket.
        $done = Db::tx(function () use ($id, $count, $method) {
            $n = Db::run("UPDATE tickets SET entries_used = entries_used + ?,
                first_checkin_at = COALESCE(first_checkin_at, strftime('%Y-%m-%dT%H:%M:%fZ','now')),
                last_checkin_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
                WHERE id = ? AND status = 'valid' AND entries_used + ? <= max_entries", [$count, $id, $count]);
            if (!$n) {
                return false;
            }
            Db::run('INSERT INTO checkins(ticket_id, user_id, count, method) VALUES (?, ?, ?, ?)', [$id, Auth::$user['id'], $count, $method]);
            return true;
        });
        if (!$done) {
            Auth::audit('entree.refusee', 'alert', Db::value('SELECT id FROM tickets WHERE id = ?', [$id]) ? $id : null, ['count' => $count]);
            throw new HttpError(409, 'Entrée refusée : ticket déjà utilisé ou annulé entre-temps.');
        }
        Auth::audit('entree.validee', 'info', $id, ['count' => $count, 'method' => $method]);
        return ['ok' => true, 'ticket' => self::publicTicket(self::ticket($id), false)];
    }

    private static function scanStats(): array
    {
        Auth::require('scan');
        $g = Db::one("SELECT COALESCE(SUM(max_entries),0) AS expected, COALESCE(SUM(entries_used),0) AS inside FROM tickets WHERE status = 'valid'");
        return [
            'expected' => (int) $g['expected'], 'inside' => (int) $g['inside'],
            'mine' => (int) Db::value('SELECT COALESCE(SUM(count),0) FROM checkins WHERE user_id = ?', [Auth::$user['id']]),
        ];
    }

    // ============================================================ Tableau de bord
    private static function stats(): array
    {
        Auth::require('list');
        $ints = fn (array $r) => array_map(fn ($v) => is_numeric($v) ? (int) $v : $v, $r);
        return [
            // Recette, ventes : tickets vendus DANS l'application uniquement. Entrées et personnes : tous les tickets.
            'totals' => $ints(Db::one("SELECT
                COALESCE(SUM(CASE WHEN kind<>'papier' THEN 1 END),0) AS tickets,
                COALESCE(SUM(CASE WHEN kind<>'papier' AND type='solo' THEN 1 END),0) AS solo,
                COALESCE(SUM(CASE WHEN kind<>'papier' AND type='couple' THEN 1 END),0) AS couple,
                COALESCE(SUM(max_entries),0) AS persons,
                COALESCE(SUM(CASE WHEN kind<>'papier' THEN price END),0) AS revenue,
                COALESCE(SUM(entries_used),0) AS inside,
                COALESCE(SUM(CASE WHEN replay_attempts > 0 THEN 1 END),0) AS replayed
                FROM tickets WHERE status = 'valid'")),
            'paper' => $ints(Db::one("SELECT COUNT(*) AS printed,
                COALESCE(SUM(CASE WHEN entries_used > 0 THEN 1 END),0) AS used,
                COALESCE(SUM(entries_used),0) AS inside,
                COALESCE(SUM(CASE WHEN entries_used > 0 THEN price END),0) AS used_value
                FROM tickets WHERE kind = 'papier' AND status = 'valid'")),
            'revoked' => $ints(Db::one("SELECT COUNT(*) AS n, COALESCE(SUM(price),0) AS amount FROM tickets WHERE status='revoked' AND kind<>'papier'")),
            'by_payment' => array_map(fn ($r) => $ints($r) + ['label' => self::paymentLabel($r['payment_method'])],
                Db::all("SELECT payment_method, COUNT(*) AS n, SUM(price) AS amount FROM tickets WHERE status='valid' AND kind<>'papier' GROUP BY payment_method ORDER BY amount DESC")),
            'by_seller' => array_map($ints, Db::all("SELECT u.display_name AS seller, COUNT(*) AS n, SUM(t.price) AS amount FROM tickets t
                JOIN users u ON u.id = t.created_by WHERE t.status='valid' AND t.kind<>'papier' GROUP BY u.id ORDER BY amount DESC")),
            'alerts' => Auth::can('audit') ? Db::all("SELECT a.at, a.action, a.level, a.details, a.ticket_id, t.code, u.display_name AS who
                FROM audit a LEFT JOIN tickets t ON t.id = a.ticket_id LEFT JOIN users u ON u.id = a.user_id
                WHERE a.level = 'alert' ORDER BY a.id DESC LIMIT 15") : [],
        ];
    }

    // ============================================================ Équipe
    private static function listUsers(): array
    {
        Auth::require('users');
        return ['users' => array_map(fn ($u) => ['id' => (int) $u['id'], 'active' => (int) $u['active'], 'sold' => (int) $u['sold'], 'admitted' => (int) $u['admitted']] + $u,
            Db::all('SELECT u.id, u.username, u.display_name, u.role, u.phone, u.active, u.created_at, u.last_login_at,
                (SELECT version FROM avatars WHERE user_id = u.id) AS avatar_v,
                (SELECT COUNT(*) FROM tickets t WHERE t.created_by = u.id) AS sold,
                (SELECT COALESCE(SUM(count),0) FROM checkins c WHERE c.user_id = u.id) AS admitted
                FROM users u ORDER BY u.active DESC, u.role, u.display_name'))];
    }

    private static function createUser(): array
    {
        Auth::require('users');
        $username = self::validUsername(Http::input('username'));
        $phone = self::phone(Http::input('phone'));
        $display = Http::str(Http::input('display_name'), 50, true, 'Nom affiché');
        $role = Http::input('role');
        if (!in_array($role, self::ROLES, true)) {
            throw new HttpError(400, 'Rôle invalide');
        }
        $password = Security::randomPassword();
        Db::run('INSERT INTO users(username, display_name, role, phone, pass_hash) VALUES (?, ?, ?, ?, ?)', [$username, $display, $role, $phone, Security::hashPassword($password)]);
        Auth::audit('utilisateur.cree', 'info', null, ['username' => $username, 'role' => $role]);
        http_response_code(201);
        return ['username' => $username, 'password' => $password];
    }

    private static function updateUser(int $id): array
    {
        Auth::require('users');
        $u = Db::one('SELECT * FROM users WHERE id = ?', [$id]) ?? throw new HttpError(404, 'Utilisateur introuvable');
        $body = Http::body();
        $role = $body['role'] ?? $u['role'];
        $active = array_key_exists('active', $body) ? ($body['active'] ? 1 : 0) : (int) $u['active'];
        $display = array_key_exists('display_name', $body) ? Http::str($body['display_name'], 50, true, 'Nom affiché') : $u['display_name'];
        $username = array_key_exists('username', $body) ? self::validUsername($body['username'], $id) : $u['username'];
        $phone = array_key_exists('phone', $body) ? self::phone($body['phone']) : $u['phone'];
        if (!in_array($role, self::ROLES, true)) {
            throw new HttpError(400, 'Rôle invalide');
        }
        if ($id === Auth::$user['id'] && ($role !== 'admin' || !$active)) {
            throw new HttpError(400, 'Vous ne pouvez pas retirer vos propres droits admin');
        }
        $admins = (int) Db::value("SELECT COUNT(*) FROM users WHERE role='admin' AND active=1");
        if ($u['role'] === 'admin' && $u['active'] && ($role !== 'admin' || !$active) && $admins <= 1) {
            throw new HttpError(400, 'Il doit rester au moins un admin actif');
        }
        Db::run('UPDATE users SET role = ?, active = ?, display_name = ?, username = ?, phone = ? WHERE id = ?', [$role, $active, $display, $username, $phone, $id]);
        if (!$active || $role !== $u['role']) {
            Db::run('DELETE FROM sessions WHERE user_id = ?', [$id]);
        }
        Auth::audit('utilisateur.modifie', 'warn', null, ['membre' => $u['username']] + self::diff($u, ['display_name' => $display, 'username' => $username, 'phone' => $phone, 'role' => $role, 'active' => $active]));
        return ['ok' => true];
    }

    private static function resetPassword(int $id): array
    {
        Auth::require('users');
        $u = Db::one('SELECT * FROM users WHERE id = ?', [$id]) ?? throw new HttpError(404, 'Utilisateur introuvable');
        $password = Security::randomPassword();
        Db::run('UPDATE users SET pass_hash = ? WHERE id = ?', [Security::hashPassword($password), $id]);
        Db::run('DELETE FROM sessions WHERE user_id = ?', [$id]);
        Auth::audit('utilisateur.mdp_reinitialise', 'warn', null, ['username' => $u['username']]);
        return ['username' => $u['username'], 'password' => $password];
    }

    // ============================================================ Journal
    private static function audit(): array
    {
        Auth::require('audit');
        $level = in_array(Http::query('level'), ['info', 'warn', 'alert'], true) ? Http::query('level') : null;
        return ['entries' => Db::all('SELECT a.id, a.at, a.action, a.level, a.details, a.ip, a.ticket_id, t.code, u.display_name AS who
            FROM audit a LEFT JOIN tickets t ON t.id = a.ticket_id LEFT JOIN users u ON u.id = a.user_id '
            . ($level ? 'WHERE a.level = ? ' : '') . 'ORDER BY a.id DESC LIMIT 500', $level ? [$level] : [])];
    }

    private static function health(): array
    {
        return ['ok' => true, 'db' => (bool) Db::value('SELECT 1')];
    }
}
