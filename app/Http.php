<?php
declare(strict_types=1);

final class HttpError extends RuntimeException
{
    public function __construct(public readonly int $status, string $message)
    {
        parent::__construct($message);
    }
}

final class Http
{
    /** @var array<string,mixed>|null */
    private static ?array $body = null;

    public static function method(): string
    {
        return strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    }

    public static function path(): string
    {
        $p = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
        return '/' . trim(rawurldecode($p), '/');
    }

    public static function isHttps(): bool
    {
        return (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off')
            || (($_SERVER['SERVER_PORT'] ?? '') === '443')
            || (env('TRUST_PROXY') === '1' && ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https');
    }

    public static function ip(): string
    {
        return substr((string) ($_SERVER['REMOTE_ADDR'] ?? ''), 0, 45);
    }

    /** @return array<string,mixed> */
    public static function body(): array
    {
        if (self::$body !== null) {
            return self::$body;
        }
        $raw = file_get_contents('php://input', false, null, 0, 20_001) ?: '';
        if (strlen($raw) > 20_000) {
            throw new HttpError(413, 'Requête trop volumineuse');
        }
        if ($raw === '') {
            return self::$body = [];
        }
        $data = json_decode($raw, true);
        if (!is_array($data)) {
            throw new HttpError(400, 'Requête invalide');
        }
        return self::$body = $data;
    }

    public static function input(string $key): mixed
    {
        return self::body()[$key] ?? null;
    }

    public static function query(string $key): string
    {
        $v = $_GET[$key] ?? '';
        return is_string($v) ? $v : '';
    }

    /** Nettoie et valide un champ texte. */
    public static function str(mixed $v, int $max = 120, bool $required = false, string $label = 'Champ'): string
    {
        if (is_array($v) || is_object($v)) {
            throw new HttpError(400, "$label invalide");
        }
        $s = (string) ($v ?? '');
        if (!mb_check_encoding($s, 'UTF-8')) {
            throw new HttpError(400, "$label invalide");
        }
        $s = preg_replace('/[\x00-\x1F\x7F]/u', ' ', $s) ?? '';
        $s = trim(preg_replace('/\s+/u', ' ', $s) ?? '');
        if ($required && $s === '') {
            throw new HttpError(400, "$label obligatoire");
        }
        if (mb_strlen($s) > $max) {
            throw new HttpError(400, "$label trop long ($max caractères max.)");
        }
        return $s;
    }

    public static function securityHeaders(): void
    {
        header("Content-Security-Policy: default-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; style-src 'self'; "
            . "script-src 'self' 'wasm-unsafe-eval'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; "
            . "form-action 'self'; object-src 'none'");
        header('X-Content-Type-Options: nosniff');
        header('X-Frame-Options: DENY');
        header('Referrer-Policy: no-referrer');
        header('Permissions-Policy: camera=(self), microphone=(), geolocation=()');
        header('Cross-Origin-Opener-Policy: same-origin');
        if (self::isHttps()) {
            header('Strict-Transport-Security: max-age=31536000');
        }
    }

    /** @param int $status 0 = conserver le code déjà défini (ex. 201) */
    public static function json(mixed $data, int $status = 0): never
    {
        if ($status > 0) {
            http_response_code($status);
        }
        header('Content-Type: application/json; charset=utf-8');
        header('Cache-Control: no-store');
        echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
        exit;
    }

    public static function redirect(string $to): never
    {
        header('Location: ' . $to, true, 302);
        exit;
    }

    /**
     * Limiteur de débit persistant (table rate_limits).
     * @return int secondes à attendre si la limite est dépassée, 0 sinon
     */
    public static function rateHit(string $key, int $max, int $windowSec): int
    {
        $now = time();
        return (int) Db::tx(function () use ($key, $max, $windowSec, $now) {
            $row = Db::one('SELECT n, reset_at FROM rate_limits WHERE k = ?', [$key]);
            if (!$row || $row['reset_at'] < $now) {
                Db::run('INSERT OR REPLACE INTO rate_limits(k, n, reset_at) VALUES (?, 1, ?)', [$key, $now + $windowSec]);
                if (random_int(1, 50) === 1) {
                    Db::run('DELETE FROM rate_limits WHERE reset_at < ?', [$now]);
                }
                return 0;
            }
            Db::run('UPDATE rate_limits SET n = n + 1 WHERE k = ?', [$key]);
            return $row['n'] + 1 > $max ? max(1, $row['reset_at'] - $now) : 0;
        });
    }

    public static function rateReset(string $key): void
    {
        Db::run('DELETE FROM rate_limits WHERE k = ?', [$key]);
    }
}
