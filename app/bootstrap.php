<?php
declare(strict_types=1);

/**
 * Sésame by HKF — amorçage commun (web + ligne de commande).
 * Configuration facultative : fichier .env à la racine (CLE=valeur) ou variables d'environnement.
 */

define('SESAME_ROOT', dirname(__DIR__));

(function (): void {
    $env = SESAME_ROOT . '/.env';
    if (!is_file($env)) {
        return;
    }
    foreach (file($env, FILE_IGNORE_NEW_LINES | FILE_SKIP_EMPTY_LINES) as $line) {
        if ($line === '' || $line[0] === '#' || !str_contains($line, '=')) {
            continue;
        }
        [$k, $v] = array_map('trim', explode('=', $line, 2));
        if (getenv($k) === false) {
            putenv("$k=" . trim($v, "\"'"));
        }
    }
})();

function env(string $key, ?string $default = null): ?string
{
    $v = getenv($key);
    return $v === false || $v === '' ? $default : $v;
}

define('SESAME_VERSION', '1.3.1');
define('SESAME_RELEASED', '2026-12-07');

define('SESAME_DATA', rtrim(env('DATA_DIR', SESAME_ROOT . '/storage'), '/\\'));
define('SESAME_CODE_PREFIX', env('CODE_PREFIX', 'DV'));
define('SESAME_SESSION_HOURS', (int) env('SESSION_TTL_HOURS', '14'));

date_default_timezone_set('UTC');
mb_internal_encoding('UTF-8');

require __DIR__ . '/Db.php';
require __DIR__ . '/Security.php';
require __DIR__ . '/Http.php';
require __DIR__ . '/Auth.php';
