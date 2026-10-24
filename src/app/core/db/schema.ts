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
export const SCHEMA_VERSION = 3;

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

INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', '1');
`;

/**
 * v2 — catálogo del SDE (ver plan §5.1). Se importa desde
 * `src/assets/catalog/catalog.jsonl` en el primer arranque (o cuando cambia el build).
 *
 * - Sin `FOREIGN KEY`: el asset es generado y se inserta en bloque; las FKs solo
 *   agregarían un orden de inserción frágil (market groups tiene padres).
 * - `description` y `icon_url` no se guardan: la descripción es el 80 % del peso y el
 *   icono se arma en runtime con el type id.
 * - Solo se importan tipos `published` con `marketGroupID` (universo del mercado).
 */
export const SCHEMA_V2 = `
CREATE TABLE IF NOT EXISTS sde_meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS categories (
  category_id INTEGER PRIMARY KEY,
  name        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS groups (
  group_id    INTEGER PRIMARY KEY,
  category_id INTEGER,
  name        TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS market_groups (
  market_group_id INTEGER PRIMARY KEY,
  parent_id       INTEGER,
  name            TEXT NOT NULL,
  icon_id         INTEGER,
  has_types       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS types (
  type_id         INTEGER PRIMARY KEY,
  name            TEXT NOT NULL,
  name_lower      TEXT NOT NULL,
  group_id        INTEGER,
  category_id     INTEGER,
  market_group_id INTEGER,
  volume          REAL,
  packaged_volume REAL
);

CREATE TABLE IF NOT EXISTS recent_searches (
  query       TEXT PRIMARY KEY,
  searched_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_types_name_lower  ON types (name_lower);
CREATE INDEX IF NOT EXISTS idx_types_group       ON types (group_id);
CREATE INDEX IF NOT EXISTS idx_types_market      ON types (market_group_id);
CREATE INDEX IF NOT EXISTS idx_groups_category   ON groups (category_id);
CREATE INDEX IF NOT EXISTS idx_market_groups_parent ON market_groups (parent_id);

INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', '2');
`;

/**
 * v3 — origen del precio cacheado (Fase 3, mercado offline-first).
 *
 * `market_cache` guarda si el dato salió de las órdenes de Jita 4-4 o del
 * promedio regional de 24 h (ítems como PLEX, que no tienen órdenes en The Forge).
 * Sin esta columna, al leer la caché offline no se puede saber si corresponde
 * mostrar «sell/buy» o un único «precio promedio».
 */
export const SCHEMA_V3 = `
ALTER TABLE market_cache ADD COLUMN source TEXT NOT NULL DEFAULT 'orders';

INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', '3');
`;
