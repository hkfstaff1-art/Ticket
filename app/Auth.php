<?php
declare(strict_types=1);

/** Sessions, rôles, protection CSRF et journal d'audit. */
final class Auth
{
    public const RIGHTS = [
        'admin' => ['sell', 'scan', 'revoke', 'users', 'settings', 'audit', 'list', 'paper'],
        'vendeur' => ['sell', 'list'],
        'agent' => ['scan'],
    ];
    public const ALL_RIGHTS = ['sell', 'scan', 'revoke', 'users', 'settings', 'audit', 'list', 'paper'];

    /** @var array{id:int,username:string,display_name:string,role:string}|null */
    public static ?array $user = null;
    public static ?string $sessionHash = null;

    private static function cookieName(): string
    {
        return Http::isHttps() ? '__Host-sesame' : 'sesame';
    }

    public static function load(): void
    {
        $token = $_COOKIE[self::cookieName()] ?? null;
        if (!is_string($token) || $token === '') {
            return;
        }
        $h = hash('sha256', $token);
        $row = Db::one('SELECT u.id, u.username, u.display_name, u.role, u.active, s.expires_at
            FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?', [$h]);
        if ($row && $row['active'] && strtotime($row['expires_at']) > time()) {
            self::$user = ['id' => (int) $row['id'], 'username' => $row['username'], 'display_name' => $row['display_name'], 'role' => $row['role']];
            self::$sessionHash = $h;
        } elseif ($row) {
            Db::run('DELETE FROM sessions WHERE token_hash = ?', [$h]);
        }
    }

    public static function login(int $userId): void
    {
        $token = Security::randomToken();
        $expires = time() + SESAME_SESSION_HOURS * 3600;
        Db::run('INSERT INTO sessions(token_hash, user_id, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?)', [
            hash('sha256', $token), $userId, gmdate('Y-m-d\TH:i:s\Z', $expires), Http::ip(),
            mb_substr((string) ($_SERVER['HTTP_USER_AGENT'] ?? ''), 0, 200),
        ]);
        if (random_int(1, 20) === 1) {
            Db::run("DELETE FROM sessions WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%fZ','now')");
        }
        setcookie(self::cookieName(), $token, [
            'expires' => $expires, 'path' => '/', 'secure' => Http::isHttps(), 'httponly' => true, 'samesite' => 'Strict',
        ]);
    }

    public static function logout(): void
    {
        if (self::$sessionHash) {
            Db::run('DELETE FROM sessions WHERE token_hash = ?', [self::$sessionHash]);
        }
        setcookie(self::cookieName(), '', [
            'expires' => 1, 'path' => '/', 'secure' => Http::isHttps(), 'httponly' => true, 'samesite' => 'Strict',
        ]);
    }

    public static function can(string $right): bool
    {
        return self::$user !== null && in_array($right, self::RIGHTS[self::$user['role']] ?? [], true);
    }

    /** @return array<string,bool> */
    public static function rights(): array
    {
        $out = [];
        foreach (self::ALL_RIGHTS as $r) {
            $out[$r] = self::can($r);
        }
        return $out;
    }

    public static function require(?string $right = null): void
    {
        if (!self::$user) {
            throw new HttpError(401, 'Connexion requise');
        }
        if ($right !== null && !self::can($right)) {
            throw new HttpError(403, 'Accès non autorisé pour votre rôle');
        }
    }

    /**
     * Anti-CSRF : toute requête qui modifie quelque chose doit porter l'en-tête X-Sesame
     * (impossible depuis un formulaire d'un autre site) et venir de la même origine.
     * S'ajoute au cookie SameSite=Strict.
     */
    public static function csrfGuard(): void
    {
        if (in_array(Http::method(), ['GET', 'HEAD', 'OPTIONS'], true)) {
            return;
        }
        $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
        if ($origin !== '' && parse_url($origin, PHP_URL_HOST) . (parse_url($origin, PHP_URL_PORT) ? ':' . parse_url($origin, PHP_URL_PORT) : '') !== ($_SERVER['HTTP_HOST'] ?? '')) {
            throw new HttpError(403, 'Origine refusée');
        }
        if (($_SERVER['HTTP_X_SESAME'] ?? '') !== '1') {
            throw new HttpError(403, 'Requête refusée');
        }
    }

    /** @param array<string,mixed>|null $details */
    public static function audit(string $action, string $level = 'info', ?int $ticketId = null, ?array $details = null, ?int $userId = null): void
    {
        Db::run('INSERT INTO audit(user_id, action, level, ticket_id, details, ip) VALUES (?, ?, ?, ?, ?, ?)', [
            $userId ?? self::$user['id'] ?? null, $action, $level, $ticketId,
            $details ? json_encode($details, JSON_UNESCAPED_UNICODE) : null, Http::ip(),
        ]);
    }
}
