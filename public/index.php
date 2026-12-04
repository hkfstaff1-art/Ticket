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
        readfile(dirname(__DIR__) . "/app/views/$view.html");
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
