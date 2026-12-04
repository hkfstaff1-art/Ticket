<?php
declare(strict_types=1);

// Serveur de développement PHP (php -S) : laisser passer les fichiers statiques.
if (PHP_SAPI === 'cli-server') {
    $file = __DIR__ . parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH);
    if (preg_match('#/\.#', $file)) {
        http_response_code(403);
        exit;
    }
    if ($file !== __DIR__ . '/' && is_file($file)) {
        if (str_ends_with($file, '.wasm')) {
            header('Content-Type: application/wasm');
            readfile($file);
            exit;
        }
        return false;
    }
}

require dirname(__DIR__) . '/app/bootstrap.php';
require dirname(__DIR__) . '/app/Api.php';

Http::securityHeaders();

$method = Http::method();
$path = Http::path();

try {
    Db::migrate();
    Auth::load();

    if (str_starts_with($path, '/api/')) {
        Auth::csrfGuard();
        Api::dispatch($method, $path);
    }

    $page = static function (string $view): never {
        header('Content-Type: text/html; charset=utf-8');
        header('Cache-Control: no-store');
        // Version des fichiers JS/CSS dans l'URL : après chaque déploiement, le CDN d'Hostinger et les
        // navigateurs chargent immédiatement les nouveaux fichiers au lieu d'une copie en cache.
        $v = substr(md5(implode('|', array_map(static fn (string $f) => (string) @filemtime(__DIR__ . $f),
            ['/css/sesame.css', '/js/common.js', '/js/app.js', '/js/scan.js', '/js/login.js', '/build/ticket.js', '/sw.js']))), 0, 10);
        echo preg_replace('#(src|href)="(/(?:css|js|build|vendor)/[^"?]+.(?:css|js))"#', '$1="$2?v=' . $v . '"',
            (string) file_get_contents(dirname(__DIR__) . "/app/views/$view.html"));
        exit;
    };

    match ($path) {
        '/' => Http::redirect(!Auth::$user ? '/connexion' : (Auth::$user['role'] === 'agent' ? '/scan' : '/app')),
        '/connexion' => $page('login'),
        '/app' => Auth::$user ? $page('app') : Http::redirect('/connexion'),
        '/scan' => Auth::$user ? $page('scan') : Http::redirect('/connexion'),
        default => (function () {
            http_response_code(404);
            header('Content-Type: text/plain; charset=utf-8');
            echo 'Page introuvable';
            exit;
        })(),
    };
} catch (HttpError $e) {
    Http::json(['error' => $e->getMessage()], $e->status);
} catch (Throwable $e) {
    error_log('[sesame] ' . $e);
    Http::json(['error' => 'Erreur interne'], 500);
}
