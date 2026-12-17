<?php
declare(strict_types=1);

/**
 * Cryptographie de Sésame
 *
 * 1. Chaque ticket reçoit un CODE aléatoire (40 bits, base32 Crockford) : ex. DV-7KQ4-M9XA.
 * 2. Le contenu du QR est SIGNÉ en Ed25519 avec une clé privée qui ne quitte jamais le serveur
 *    (storage/keys/, hors du dossier web). Payload : HKF1.<code>.<série>.<S|C>.<signature base64url>
 *    → impossible de fabriquer ou de modifier un QR valide (Photoshop, générateur de QR...).
 * 3. Au contrôle : signature vérifiée, PUIS ticket cherché dans le registre, PUIS compteur d'entrées
 *    consommé de façon atomique → une copie du même ticket est refusée dès le 2e passage.
 *
 * Signature : libsodium si présent, sinon OpenSSL (PHP ≥ 8.4, cas du serveur Hostinger).
 * La clé est stockée sous forme de graine brute (32 octets) : les deux moteurs produisent la même signature.
 */
final class Security
{
    private const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford : sans I, L, O, U
    public const PAYLOAD_VERSION = 'HKF1';
    private const PKCS8_PREFIX = '302e020100300506032b657004220420';
    private const SPKI_PREFIX = '302a300506032b6570032100';

    /** @var array{seed:string,pub:string}|null */
    private static ?array $keys = null;

    // ------------------------------------------------------------------ Clés
    /** SESAME_CRYPTO=openssl force OpenSSL (tests CI : même moteur que le serveur Hostinger, sans sodium). */
    private static function sodium(): bool
    {
        return env('SESAME_CRYPTO') !== 'openssl' && function_exists('sodium_crypto_sign_detached');
    }

    public static function keyPath(): string
    {
        return SESAME_DATA . '/keys/ticket-signing-ed25519.json';
    }

    /** @return array{seed:string,pub:string} */
    private static function keys(): array
    {
        if (self::$keys) {
            return self::$keys;
        }
        $path = self::keyPath();
        if (!is_file($path)) {
            self::generateKeys();
        }
        $j = json_decode((string) file_get_contents($path), true);
        $seed = base64_decode($j['seed'] ?? '', true);
        $pub = base64_decode($j['pub'] ?? '', true);
        if (!is_string($seed) || strlen($seed) !== 32 || !is_string($pub) || strlen($pub) !== 32) {
            throw new RuntimeException('Clé de signature illisible : ' . $path);
        }
        return self::$keys = ['seed' => $seed, 'pub' => $pub];
    }

    public static function generateKeys(): void
    {
        $path = self::keyPath();
        if (is_file($path)) {
            return;
        }
        if (!is_dir(dirname($path))) {
            mkdir(dirname($path), 0700, true);
        }
        $seed = random_bytes(32);
        $pub = self::publicFromSeed($seed);
        $tmp = $path . '.tmp';
        file_put_contents($tmp, json_encode([
            'alg' => 'Ed25519',
            'created_at' => gmdate('c'),
            'seed' => base64_encode($seed),
            'pub' => base64_encode($pub),
        ], JSON_PRETTY_PRINT));
        chmod($tmp, 0600);
        rename($tmp, $path);
    }

    private static function publicFromSeed(string $seed): string
    {
        if (self::sodium()) {
            return sodium_crypto_sign_publickey(sodium_crypto_sign_seed_keypair($seed));
        }
        $key = openssl_pkey_get_private(self::privatePem($seed));
        $d = $key ? openssl_pkey_get_details($key) : false;
        $pub = $d['ed25519']['pub_key'] ?? null;
        if (!is_string($pub) || strlen($pub) !== 32) {
            throw new RuntimeException('Ed25519 indisponible : installez libsodium ou OpenSSL ≥ 1.1.1 avec PHP ≥ 8.4');
        }
        return $pub;
    }

    private static function privatePem(string $seed): string
    {
        return "-----BEGIN PRIVATE KEY-----\n" . chunk_split(base64_encode(hex2bin(self::PKCS8_PREFIX) . $seed), 64, "\n") . "-----END PRIVATE KEY-----\n";
    }

    private static function publicPem(string $pub): string
    {
        return "-----BEGIN PUBLIC KEY-----\n" . chunk_split(base64_encode(hex2bin(self::SPKI_PREFIX) . $pub), 64, "\n") . "-----END PUBLIC KEY-----\n";
    }

    public static function publicKeyPem(): string
    {
        return self::publicPem(self::keys()['pub']);
    }

    private static function sign(string $msg): string
    {
        $k = self::keys();
        if (self::sodium()) {
            return sodium_crypto_sign_detached($msg, sodium_crypto_sign_secretkey(sodium_crypto_sign_seed_keypair($k['seed'])));
        }
        if (!openssl_sign($msg, $sig, openssl_pkey_get_private(self::privatePem($k['seed'])), 0)) {
            throw new RuntimeException('Signature impossible');
        }
        return $sig;
    }

    private static function verify(string $msg, string $sig): bool
    {
        $k = self::keys();
        if (self::sodium()) {
            return sodium_crypto_sign_verify_detached($sig, $msg, $k['pub']);
        }
        return openssl_verify($msg, $sig, openssl_pkey_get_public(self::publicPem($k['pub'])), 0) === 1;
    }

    // ------------------------------------------------------------------ Codes
    public static function randomCode(): string
    {
        $n = 0;
        foreach (str_split(random_bytes(5)) as $b) {
            $n = ($n << 8) | ord($b);
        }
        $s = '';
        for ($i = 0; $i < 8; $i++) {
            $s = self::B32[$n & 31] . $s;
            $n >>= 5;
        }
        return SESAME_CODE_PREFIX . '-' . substr($s, 0, 4) . '-' . substr($s, 4);
    }

    /** Normalise une saisie manuelle (minuscules, O→0, I/L→1, espaces, tirets...). */
    public static function normalizeCode(mixed $input): ?string
    {
        $raw = strtoupper((string) $input);
        $raw = preg_replace('/[^0-9A-Z]/', '', $raw) ?? '';
        $p = strtoupper(SESAME_CODE_PREFIX);
        if (str_starts_with($raw, $p)) {
            $raw = substr($raw, strlen($p));
        }
        $raw = strtr($raw, ['O' => '0', 'I' => '1', 'L' => '1']);
        if (strlen($raw) !== 8) {
            return null;
        }
        return SESAME_CODE_PREFIX . '-' . substr($raw, 0, 4) . '-' . substr($raw, 4);
    }

    // ------------------------------------------------------------------ Tickets
    private static function typeChar(string $type): string
    {
        return $type === 'couple' ? 'C' : 'S';
    }

    private static function message(string $code, int $serial, string $type): string
    {
        return 'sesame|' . self::PAYLOAD_VERSION . "|$code|$serial|" . self::typeChar($type);
    }

    public static function signTicket(string $code, int $serial, string $type): string
    {
        return self::b64url(self::sign(self::message($code, $serial, $type)));
    }

    /** @param array{code:string,serial:int|string,type:string,signature:string} $t */
    public static function qrPayload(array $t): string
    {
        return implode('.', [self::PAYLOAD_VERSION, $t['code'], (int) $t['serial'], self::typeChar($t['type']), $t['signature']]);
    }

    /**
     * Contenu réellement imprimé dans le QR : une adresse web. Lu par un appareil photo ordinaire, il ouvre la page
     * publique de l'événement (affiche, vidéo). Les données signées sont après « # » : le navigateur ne les envoie
     * jamais au serveur, et la page publique ne dit rien du ticket (ni valide, ni utilisé). Seul le scanner de
     * l'application lit la partie signée et contrôle le ticket.
     */
    public static function qrContent(array $t): string
    {
        return self::publicUrl() . '/e#' . self::qrPayload($t);
    }

    public static function publicUrl(): string
    {
        $url = env('PUBLIC_URL');
        if ($url) {
            return rtrim($url, '/');
        }
        $https = (($_SERVER['HTTPS'] ?? '') !== '' && $_SERVER['HTTPS'] !== 'off') || ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https';
        $host = preg_replace('/[^A-Za-z0-9.:-]/', '', (string) ($_SERVER['HTTP_HOST'] ?? 'localhost'));
        return ($https ? 'https' : 'http') . '://' . $host;
    }

    /**
     * Analyse et vérifie un QR scanné (ancien format « HKF1.… » ou adresse « https://…/e#HKF1.… »).
     * @return array{ok:bool,reason?:string,code?:string,serial?:int,type?:string}
     */
    public static function verifyPayload(string $payload): array
    {
        $payload = trim($payload);
        if (preg_match('~^https?://[^#\s]{1,200}#(HKF\d\..+)$~', $payload, $m)) {
            $payload = $m[1];
        }
        $parts = explode('.', $payload);
        if (count($parts) !== 5 || $parts[0] !== self::PAYLOAD_VERSION) {
            return ['ok' => false, 'reason' => 'format'];
        }
        [, $code, $serial, $tc, $sig] = $parts;
        if (!preg_match('/^[A-Z0-9]+-[0-9A-Z]{4}-[0-9A-Z]{4}$/', $code) || !preg_match('/^\d{1,7}$/', $serial) || !preg_match('/^[SC]$/', $tc)) {
            return ['ok' => false, 'reason' => 'format'];
        }
        $type = $tc === 'C' ? 'couple' : 'solo';
        $raw = self::b64urlDecode($sig);
        if ($raw === null || strlen($raw) !== 64 || !self::verify(self::message($code, (int) $serial, $type), $raw)) {
            return ['ok' => false, 'reason' => 'signature', 'code' => $code];
        }
        return ['ok' => true, 'code' => $code, 'serial' => (int) $serial, 'type' => $type];
    }

    /** Empreinte visuelle déterministe : 32 octets dérivés du code (pastilles + guilloches du ticket). */
    public static function fingerprintHex(string $code): string
    {
        return hash('sha256', "fp|$code");
    }

    /** @return list<string> 12 couleurs */
    public static function fingerprintColors(string $code): array
    {
        $palette = ['#002946', '#66BD45', '#FF7A59', '#FFC857', '#2A9D8F', '#8E44AD', '#E63946', '#0A84FF'];
        $fp = hash('sha256', "fp|$code", true);
        $out = [];
        for ($i = 0; $i < 12; $i++) {
            $out[] = $palette[ord($fp[$i]) % 8];
        }
        return $out;
    }

    // ------------------------------------------------------------------ Mots de passe, jetons
    public static function hashPassword(string $password): string
    {
        return password_hash($password, defined('PASSWORD_ARGON2ID') ? PASSWORD_ARGON2ID : PASSWORD_BCRYPT);
    }

    public static function verifyPassword(string $password, ?string $hash): bool
    {
        // Hash factice si l'utilisateur n'existe pas : même temps de réponse.
        static $dummy = null;
        $dummy ??= self::hashPassword(bin2hex(random_bytes(8)));
        $ok = password_verify($password, $hash ?? $dummy);
        return $hash !== null && $ok;
    }

    public static function randomPassword(): string
    {
        $alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
        $s = '';
        for ($i = 0; $i < 12; $i++) {
            $s .= $alphabet[random_int(0, strlen($alphabet) - 1)];
        }
        return $s;
    }

    public static function randomToken(): string
    {
        return self::b64url(random_bytes(32));
    }

    public static function b64url(string $bin): string
    {
        return rtrim(strtr(base64_encode($bin), '+/', '-_'), '=');
    }

    public static function b64urlDecode(string $s): ?string
    {
        if (!preg_match('/^[A-Za-z0-9_-]+$/', $s)) {
            return null;
        }
        $r = base64_decode(strtr($s, '-_', '+/') . str_repeat('=', (4 - strlen($s) % 4) % 4), true);
        return $r === false ? null : $r;
    }
}
