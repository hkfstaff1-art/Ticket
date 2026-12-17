<?php
declare(strict_types=1);

/** Base SQLite (un seul fichier, storage/sesame.db) : aucune base MySQL à créer. */
final class Db
{
    private static ?PDO $pdo = null;

    public const DEFAULT_SETTINGS = [
        'event_name' => 'La Dernière Vague',
        'event_tagline' => "Beach party de fin d'année",
        'organizer' => 'HKF Staff Group',
        // Modifiables dans « Paramètres » (les tickets se redessinent avec les nouvelles infos).
        'event_date' => 'Samedi 2 janvier 2027',
        'event_time' => 'Dès 14h00',
        'event_place' => 'Plage de Fidjrossè',
        'price_solo' => '3000',
        'price_couple' => '5000',
        'currency' => 'FCFA',
        'sales_open' => '1',
        // Page publique (QR lu par un appareil photo ordinaire) : lien d'une vidéo TikTok / Instagram de l'événement
        'promo_url' => '',
    ];

    public static function pdo(): PDO
    {
        if (self::$pdo) {
            return self::$pdo;
        }
        if (!is_dir(SESAME_DATA)) {
            mkdir(SESAME_DATA, 0700, true);
        }
        $pdo = new PDO('sqlite:' . SESAME_DATA . '/sesame.db', null, null, [
            PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
            PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
            PDO::ATTR_STRINGIFY_FETCHES => false,
        ]);
        $pdo->exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 8000; PRAGMA synchronous = NORMAL;');
        self::$pdo = $pdo;
        return $pdo;
    }

    private const SCHEMA_VERSION = 5;

    public static function migrate(bool $force = false): void
    {
        if (!$force && (int) self::value('PRAGMA user_version') >= self::SCHEMA_VERSION) {
            return;
        }
        self::pdo()->exec(<<<'SQL'
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  display_name  TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','vendeur','agent')),
  phone         TEXT,
  pass_hash     TEXT NOT NULL,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  last_login_at TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  expires_at  TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS tickets (
  id               INTEGER PRIMARY KEY,
  code             TEXT NOT NULL UNIQUE,
  serial           INTEGER NOT NULL UNIQUE,
  type             TEXT NOT NULL CHECK (type IN ('solo','couple')),
  price            INTEGER NOT NULL,
  holder_name      TEXT NOT NULL,
  partner_name     TEXT,
  holder_phone     TEXT,
  payment_method   TEXT NOT NULL,
  payment_ref      TEXT,
  note             TEXT,
  max_entries      INTEGER NOT NULL,
  entries_used     INTEGER NOT NULL DEFAULT 0,
  status           TEXT NOT NULL DEFAULT 'valid' CHECK (status IN ('valid','revoked')),
  signature        TEXT NOT NULL,
  created_by       INTEGER NOT NULL REFERENCES users(id),
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  revoked_at       TEXT,
  revoked_by       INTEGER REFERENCES users(id),
  revoke_reason    TEXT,
  first_checkin_at TEXT,
  last_checkin_at  TEXT,
  replay_attempts  INTEGER NOT NULL DEFAULT 0,
  CHECK (entries_used >= 0 AND entries_used <= max_entries)
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_tickets_payment_ref
  ON tickets(payment_method, payment_ref) WHERE payment_ref IS NOT NULL AND payment_ref <> '';
CREATE TABLE IF NOT EXISTS checkins (
  id         INTEGER PRIMARY KEY,
  ticket_id  INTEGER NOT NULL REFERENCES tickets(id),
  user_id    INTEGER NOT NULL REFERENCES users(id),
  count      INTEGER NOT NULL,
  method     TEXT NOT NULL,
  at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE IF NOT EXISTS audit (
  id         INTEGER PRIMARY KEY,
  at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  user_id    INTEGER REFERENCES users(id),
  action     TEXT NOT NULL,
  level      TEXT NOT NULL DEFAULT 'info' CHECK (level IN ('info','warn','alert')),
  ticket_id  INTEGER REFERENCES tickets(id),
  details    TEXT,
  ip         TEXT
);
CREATE INDEX IF NOT EXISTS ix_audit_at ON audit(at);
CREATE INDEX IF NOT EXISTS ix_audit_level ON audit(level);
-- v4 : lots de tickets papier non nominatifs (vendus hors application, nom écrit à la main)
CREATE TABLE IF NOT EXISTS batches (
  id          INTEGER PRIMARY KEY,
  type        TEXT NOT NULL CHECK (type IN ('solo','couple')),
  quantity    INTEGER NOT NULL,
  price       INTEGER NOT NULL,
  consignee   TEXT,
  created_by  INTEGER NOT NULL REFERENCES users(id),
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  printed_at  TEXT,
  print_count INTEGER NOT NULL DEFAULT 0
);
-- v3 : photos de profil (petites images JPEG/PNG/WebP, 300 Ko max)
CREATE TABLE IF NOT EXISTS avatars (
  user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mime       TEXT NOT NULL,
  data       BLOB NOT NULL,
  version    TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS rate_limits (k TEXT PRIMARY KEY, n INTEGER NOT NULL, reset_at INTEGER NOT NULL);
SQL);
        $ins = self::pdo()->prepare('INSERT OR IGNORE INTO settings(key, value) VALUES (?, ?)');
        foreach (self::DEFAULT_SETTINGS as $k => $v) {
            $ins->execute([$k, $v]);
        }
        // v2 : téléphone des membres de l'équipe
        $cols = array_column(self::all('PRAGMA table_info(users)'), 'name');
        if (!in_array('phone', $cols, true)) {
            self::pdo()->exec('ALTER TABLE users ADD COLUMN phone TEXT');
        }
        // v4 : nature du ticket (nominatif / papier) et lot
        $cols = array_column(self::all('PRAGMA table_info(tickets)'), 'name');
        if (!in_array('kind', $cols, true)) {
            self::pdo()->exec("ALTER TABLE tickets ADD COLUMN kind TEXT NOT NULL DEFAULT 'nominatif'");
        }
        if (!in_array('batch_id', $cols, true)) {
            self::pdo()->exec('ALTER TABLE tickets ADD COLUMN batch_id INTEGER REFERENCES batches(id)');
        }
        self::pdo()->exec('CREATE INDEX IF NOT EXISTS ix_tickets_batch ON tickets(batch_id)');
        self::pdo()->exec('PRAGMA user_version = ' . self::SCHEMA_VERSION);
    }

    /** @return array<string,mixed>|null */
    public static function one(string $sql, array $params = []): ?array
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($params);
        $row = $st->fetch();
        return $row === false ? null : $row;
    }

    /** @return list<array<string,mixed>> */
    public static function all(string $sql, array $params = []): array
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($params);
        return $st->fetchAll();
    }

    /** @return int lignes modifiées */
    public static function run(string $sql, array $params = []): int
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($params);
        return $st->rowCount();
    }

    public static function value(string $sql, array $params = []): mixed
    {
        $st = self::pdo()->prepare($sql);
        $st->execute($params);
        return $st->fetchColumn();
    }

    /** Transaction exclusive (verrou d'écriture immédiat). */
    public static function tx(callable $fn): mixed
    {
        $pdo = self::pdo();
        $pdo->exec('BEGIN IMMEDIATE');
        try {
            $r = $fn();
            $pdo->exec('COMMIT');
            return $r;
        } catch (Throwable $e) {
            $pdo->exec('ROLLBACK');
            throw $e;
        }
    }

    /** @return array<string,string> */
    public static function settings(): array
    {
        $out = [];
        foreach (self::all('SELECT key, value FROM settings') as $r) {
            $out[$r['key']] = $r['value'];
        }
        return $out;
    }
}
