/**
 * Esquema SQLite local (ver docs/plan-local-sqlite.md §5).
 *
 * Reglas:
 * - No cambiar `SCHEMA_V1` una vez publicado: agregar `SCHEMA_V2`, `SCHEMA_V3`… y
 *   aplicarlas en `SqliteService.migrate()`.
 * - `meta.schema_version` es la fuente de verdad de la versión aplicada.
 * - El `refresh_token` NO va en SQLite: va en SecureStorage (key `eve_refresh_<character_id>`).
 */

export const DB_NAME = 'eohub';
export const SCHEMA_VERSION = 1;

export const SCHEMA_V1 = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS characters (
  character_id     INTEGER PRIMARY KEY,
  user_id          INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  character_name   TEXT NOT NULL,
  account_label    TEXT NOT NULL DEFAULT 'Alt',
  scopes           TEXT NOT NULL DEFAULT '',
  token_expires_at TEXT NOT NULL,
  is_main          INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS favorites (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type_id    INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, type_id)
);

CREATE TABLE IF NOT EXISTS analyzer_items (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type_id    INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, type_id)
);

CREATE TABLE IF NOT EXISTS market_cache (
  type_id     INTEGER NOT NULL,
  region_id   INTEGER NOT NULL,
  sell_min    REAL,
  buy_max     REAL,
  sell_volume INTEGER,
  buy_volume  INTEGER,
  fetched_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  PRIMARY KEY (type_id, region_id)
);

CREATE TABLE IF NOT EXISTS price_history (
  type_id     INTEGER NOT NULL,
  region_id   INTEGER NOT NULL,
  date        TEXT NOT NULL,
  average     REAL,
  highest     REAL,
  lowest      REAL,
  volume      INTEGER,
  order_count INTEGER,
  fetched_at  TEXT NOT NULL,
  PRIMARY KEY (type_id, region_id, date)
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_favorites_user        ON favorites (user_id);
CREATE INDEX IF NOT EXISTS idx_characters_user       ON characters (user_id);
CREATE INDEX IF NOT EXISTS idx_price_history_type_date ON price_history (type_id, date);

INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', '${SCHEMA_VERSION}');
`;
