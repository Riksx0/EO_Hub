# Plan: migrar la app a 100% local con SQLite (Android / Play Store)

> Estado: propuesta para revisar. No se implementó nada de esto todavía.
> Rama/worktree actual: `C:\Users\<user>\.local\share\opencode\worktree\ad18e6\happy-planet`

---

## 1. Objetivo

- **Sin backend propio**: eliminar la dependencia de XAMPP + MySQL + PHP (`api-backend/`).
- **Persistencia en SQLite** embebido en el dispositivo.
- **Solo Android**, empaquetada como app nativa (Capacitor) y publicable en Play Store.
- Internet se usa **solo** para datos de EVE (ESI/imágenes), nunca contra un servidor nuestro.

Aclaración importante: "local" no significa "offline total". El mercado de EVE cambia todo el tiempo; la app va a
consultar ESI cuando haya red y va a **cachear en SQLite** para funcionar (degradada) sin conexión.

---

## 2. Qué hay hoy y qué se va

| Hoy | Dónde vive | Destino |
|---|---|---|
| Usuarios (registro/login) | MySQL `app_db.users` vía `register.php` / `login.php` | SQLite `users` (sin contraseña; la identidad es el personaje de EVE) |
| Personajes EVE + tokens | MySQL `eve_characters` vía `eve-characters.php` | SQLite `characters` + tokens en SecureStorage |
| Intercambio de código OAuth | `eve-callback.php` (¡con **client secret** hardcodeado!) | PKCE dentro de la app, **sin secret** |
| Favoritos | `localStorage["eve_favorites_<user>"]` | SQLite `favorites` |
| Analyzer | `localStorage["eve_analyzer_<user>"]` | SQLite `analyzer_items` |
| Sesión activa | `sessionStorage` | SQLite/SecureStorage + estado en memoria |
| IP del servidor | `localStorage["server_ip"]` + input en login | **se elimina** (ya no hay servidor) |
| Precios / historial | ESI en memoria (Map) + fallback **inventado con `Math.random()`** | SQLite `market_orders_cache` / `price_history_cache` (último dato real) |
| Catálogo de ítems | constante TS curada (~70 ítems) | **SDE completo de EVE en SQLite** (~50k tipos, buscador real) |
| `PhotoService` + cámara/filesystem | código muerto del template de Ionic | **se elimina** |

El catálogo curado (`MARKET_CATALOG`) se retira: se reemplaza por el **SDE** (Static Data Export) de CCP volcado a
SQLite en tiempo de build. Ver §5.1.

---

## 3. Arquitectura propuesta

```
┌────────────────────────── App Android (Capacitor) ──────────────────────────┐
│  Angular 22 (standalone)                                                    │
│    pages ── services ── repositories ── SqliteService (schema + migrations) │
│                                    │                                        │
│                                    ├── SQLite  (datos de negocio + caché)   │
│                                    └── SecureStorage (refresh tokens EVE)   │
│                                                                             │
│  @capacitor/browser ──► login.eveonline.com  (PKCE, deep link de vuelta)    │
│  CapacitorHttp ──────► esi.evetech.net / images.evetech.net                 │
└─────────────────────────────────────────────────────────────────────────────┘
        (no hay servidor propio en ningún punto del flujo)
```

### Plugins a agregar

| Plugin | Versión | Para qué |
|---|---|---|
| `@capacitor-community/sqlite` | `^8.1.1` (compatible Cap 8) | Base de datos |
| `@capacitor/browser` | `^8.0.5` | Abrir el login de EVE en Custom Tab |
| `@aparajita/capacitor-secure-storage` | `^8.0.1` | Refresh tokens en Keystore/EncryptedSharedPrefs |

Ya están: `@capacitor/app` (deep links), `@capacitor/preferences`, `@capacitor/keyboard`, `@capacitor/status-bar`,
`@capacitor/splash-screen`, `@capacitor/haptics`.

Se pueden **desinstalar**: `@capacitor/camera`, `@capacitor/filesystem`, `@ionic/pwa-elements` (eran del template de
galería de fotos). Ojo: si más adelante querés cachear iconos/render en disco, `filesystem` vuelve.

Nota: `@capacitor-community/sqlite` en **web** requiere `jeep-sqlite` + `sql.js`. Como es Android-only y el desarrollo
se hace en el dispositivo (live reload), no lo necesitamos. Consecuencia práctica: **la app deja de funcionar en el
navegador**; hay que probar siempre en el celular.

---

## 4. Decisión de autenticación (la más importante)

Hoy hay dos identidades superpuestas: usuario/contraseña propio + personaje EVE por OAuth. Con la app local eso se
simplifica y hay dos caminos:

### Opción A — SSO-only (✅ **elegida**)
El login es "Entrar con EVE". No hay contraseñas propias ni modo invitado: sin cuenta de EVE no se entra.
- Se obtiene el personaje real, corp, alianza y sec status **directo de ESI** (hoy se adivina el `character_id`
  buscando el username en `/universe/ids/`, que es frágil y a veces muestra datos incorrectos).
- Menos superficie de ataque y menos obligaciones en Play Store (no guardás credenciales).
- Google exige igual un flujo de "eliminar cuenta/datos" → se resuelve con "Borrar todos mis datos" local.
- **Importante**: la sesión se persiste en el dispositivo. Si el usuario ya se logueó una vez, reabrir la app sin red
  tiene que funcionar; el SSO solo se vuelve a pedir tras un logout explícito o si el refresh token quedó inválido.

### Opción B — Cuentas locales + EVE opcional
- `users` en SQLite con **PBKDF2-SHA256 (≥ 310.000 iteraciones, salt por usuario)** vía Web Crypto.
  Nunca SHA-256 pelado como ahora en `hashPassword()` (no se usa, pero está en el código).
- Permite usar la app sin cuenta EVE.
- Más trabajo: recuperación de contraseña imposible (no hay servidor) → si la olvidás, perdés los datos.

**Elegido: A**, sin modo invitado. La pantalla de login queda como única puerta de entrada.

### Flujo PKCE (sin secret, todo en el dispositivo)

1. Generar `code_verifier` (32 bytes random, base64url) y `code_challenge = base64url(SHA-256(verifier))`.
2. Abrir con `Browser.open()`:
   `https://login.eveonline.com/v2/oauth/authorize?response_type=code&redirect_uri=<CALLBACK>&client_id=<ID>&scope=<...>&code_challenge=...&code_challenge_method=S256&state=<random>`
3. EVE redirige a `<CALLBACK>?code=...&state=...`.
4. Android abre nuestra app por **deep link** (`appUrlOpen` de `@capacitor/app`); validar `state`.
5. `POST https://login.eveonline.com/v2/oauth/token` con `grant_type=authorization_code&code=...&client_id=<ID>&code_verifier=...`
   (sin `Authorization: Basic`, sin secret).
6. Guardar `refresh_token` en SecureStorage y los datos del personaje en SQLite.
7. Refrescos posteriores: `grant_type=refresh_token` desde la app (el refresh token es volátil: guardar el nuevo).

`CALLBACK` **definitivo**: `eveauth-riksx-eohub://callback`

El portal de EVE **no acepta schemes arbitrarios**: solo `https`, `http://localhost` o un scheme que empiece con
`eveauth`. Por eso el scheme es `eveauth-riksx-eohub` (minúsculas + guiones, termina en letra) y no
`io.github.riksx.eomanager`. El intent-filter de Android tiene que usar exactamente
`android:scheme="eveauth-riksx-eohub"` + `android:host="callback"`.

**Riesgo ya resuelto**: no hace falta el redirector estático de GitHub Pages.

**Scopes**: revisar. Hoy pide `esi-wallet.read_character_wallet.v1` + `esi-characters.read_notifications.v1`, que
hoy no se usan en ninguna pantalla. Para el alcance actual (perfil + mercado + favoritos) alcanza con **cero scopes**
(solo identidad). Pedir menos scopes mejora la conversión en el login y la revisión de Play Store.

---

## 5. Esquema SQLite (v1)

```sql
PRAGMA foreign_keys = ON;

CREATE TABLE meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);  -- schema_version, install_id, etc.

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  last_login_at TEXT
);  -- Opción A: username = nombre del personaje principal

CREATE TABLE characters (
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
-- refresh_token NO va acá: SecureStorage con key "eve_refresh_<character_id>"

CREATE TABLE favorites (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type_id    INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, type_id)
);

CREATE TABLE analyzer_items (
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type_id    INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, type_id)
);

CREATE TABLE market_cache (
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

CREATE TABLE price_history (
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

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);  -- region por defecto, estación, tema, personaje activo
```

Índices: `favorites(user_id)`, `price_history(type_id, date)`, `characters(user_id)`.

Migraciones: `@capacitor-community/sqlite` tiene `addUpgradeStatement()`; se versiona con
`schema_version` en `meta` y se aplican upgrades incrementales (v1 → v2 → …) sin perder datos.

### 5.1 Catálogo completo de EVE (SDE) — buscador real

No conviene poblar 50k tipos pegándole a ESI en runtime (son ~50k requests, rate limit, y la app arrancaría vacía).
Se usa el **SDE** que publica CCP: <https://developers.eveonline.com/static-data> (`types.jsonl`, `groups.jsonl`,
`categories.jsonl`, `marketGroups.jsonl`).

Tablas nuevas (en la **misma** DB, cargadas desde un asset pre-generado):

```sql
CREATE TABLE sde_meta (key TEXT PRIMARY KEY, value TEXT);  -- sde_version, build_date

CREATE TABLE categories (
  category_id INTEGER PRIMARY KEY,
  name        TEXT NOT NULL
);

CREATE TABLE groups (
  group_id    INTEGER PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES categories(category_id),
  name        TEXT NOT NULL
);

CREATE TABLE market_groups (
  market_group_id INTEGER PRIMARY KEY,
  parent_id       INTEGER REFERENCES market_groups(market_group_id),
  name            TEXT NOT NULL,
  icon_id         INTEGER,
  has_types       INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE types (
  type_id         INTEGER PRIMARY KEY,
  name            TEXT NOT NULL,
  name_lower      TEXT NOT NULL,          -- para búsqueda case-insensitive
  group_id        INTEGER REFERENCES groups(group_id),
  category_id     INTEGER REFERENCES categories(category_id),
  market_group_id INTEGER REFERENCES market_groups(market_group_id),
  description     TEXT,
  volume          REAL,
  packaged_volume REAL,
  published       INTEGER NOT NULL DEFAULT 1,
  icon_url        TEXT                    -- se arma en runtime, no hace falta guardarla
);

CREATE INDEX idx_types_name_lower ON types(name_lower);
CREATE INDEX idx_types_group      ON types(group_id);
CREATE INDEX idx_types_market     ON types(market_group_id);

CREATE TABLE recent_searches (
  query      TEXT PRIMARY KEY,
  searched_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

> **Implementado (2026-10-24)**: ver `schema.ts` v2. No se guardan `description`, `published` ni `icon_url`
> (el asset ya viene filtrado y el icono se arma con el type id); `sde_meta` usa la clave `sde_build`.

Pipeline de build (script Node, **no** en runtime):

1. `scripts/extract-sde.ps1` descarga el zip del SDE a `tools/sde/` (ignorado por git) y extrae `types/groups/
   categories/marketGroups.jsonl`.
2. `scripts/build-catalog.mjs` filtra `published` + `marketGroupID` y arma `src/assets/catalog/catalog.jsonl`
   (~2 MB) + `manifest.json` (build, release, counts).
3. El asset se empaqueta en la app (el APK/AAB lo comprime) y `CatalogImportService` lo importa en el primer arranque
   (una transacción, lotes de 300 filas) escribiendo `sde_meta.sde_build`. No se copia ningún `.db` aparte.
4. En cada release con SDE nuevo: se regenera el asset y, si cambió el build, se borra y reinserta el catálogo
   (no toca datos del usuario).

Búsqueda:
- `WHERE name_lower LIKE ?` con `? = 'q%'` para prefijo (usa el índice) y fallback `%q%` si hay pocos resultados.
- Ranking: coincidencia exacta > prefijo > contiene; desempate por `published` y categoría.
- **FTS5 no es confiable**: depende de la versión de SQLite del Android del usuario. Si está disponible se puede usar
  como acelerador opcional, pero la app no debe depender de eso.
- UI: resultados paginados (LIMIT/OFFSET o cursor por `name_lower`), filtros por categoría/market group, y
  `recent_searches` para el historial del buscador.
- `EveMarketService.getAllItems()` / `searchItems()` hoy son **síncronos** y devuelven el catálogo curado: pasan a ser
  consultas async contra SQLite (afecta `tab2` y `tab3`).

---

## 6. Fases

### Fase 0 — Preparación (≈ 1 sesión)
- [x] ~~Rotar/eliminar el **client secret** de EVE~~ → el usuario eliminó la app del portal (2026-10-23); el
      `client_id` viejo quedó revocado y el login actual ya no funciona (esperado).
- [x] ~~Definir **applicationId** y nombre visible~~ → **`io.github.riksx.eomanager`** / **`EO Hub`**.
      Falta aplicarlo en el código (ver checklist de renombre en `HANDOFF.md` §6.3).
- [ ] Registrar la **app nueva** de EVE para PKCE con callback `eveauth-riksx-eohub://callback`;
      guardar `client_id` en `src/environments/` (el `client_id` es público, no es secreto).
- [ ] Instalar plugins, `cap sync`, verificar que el proyecto sigue compilando en el celular.
- [ ] Crear `src/app/core/db/` con `sqlite.service.ts` (apertura, `CREATE TABLE`, upgrade statements) y un
      `repositories/` por entidad.
- **Criterio de aceptación**: al abrir la app en el celular se crea la DB y `meta.schema_version = 1`; se puede
  inspeccionar con `adb shell` o el plugin.

### Fase 1 — Capa de datos (≈ 1–2 sesiones)
- [ ] `SqliteService` con API tipada (`run`, `query`, `transaction`) y manejo de errores.
- [ ] Repositorios: `UserRepository`, `CharacterRepository`, `FavoriteRepository`, `AnalyzerRepository`,
      `MarketCacheRepository`.
- [ ] Reemplazar `localStorage` en `EveMarketService` (favoritos/analyzer) por repositorios, manteniendo los
      `BehaviorSubject` para no tocar las páginas.
- [ ] `SecureStorage` para refresh tokens.
- **Criterio de aceptación**: favoritos y analyzer persisten después de matar la app; no queda ninguna referencia a
  `eve_favorites_*` / `eve_analyzer_*`.

### Fase 2 — Login con EVE (PKCE) (≈ 1–2 sesiones)
- [ ] `AuthService` nuevo: `loginWithEve()`, `refreshToken()`, `logout()`, `deleteAllData()`.
- [ ] Deep link (`appUrlOpen`) + validación de `state` + timeout del flow.
- [ ] `CharactersPage`: alta/baja/etiqueta contra SQLite; estado de token vencido real.
- [ ] Sesión persistente: reabrir la app (incluso sin red) no debe pedir login de nuevo; refresh silencioso.
- [ ] `deleteAllData()` (borra DB + SecureStorage) para el requisito de Play Store.
- [ ] Eliminar el input de "IP del servidor" y `getServerIp/setServerIp`.
- **Criterio de aceptación**: vincular un personaje en el celular, cerrar la app, reabrir y seguir logueado con el
  token refrescado automáticamente. Sin XAMPP corriendo.

### Fase 3 — Catálogo completo + mercado offline-first (≈ 2–3 sesiones)
- [x] Script `scripts/build-catalog.mjs` + asset `catalog.jsonl` desde el SDE (§5.1). Incluye el `sde_meta`.
      (Se usa un JSONL en `src/assets/catalog/`, no un `.db` aparte: ver DECISIONES 2026-10-24.)
- [x] Copia/import del catálogo en el primer arranque y reemplazo cuando cambie `sde_version`.
- [x] Buscador real: `GET /universe/ids` ya no se usa para el catálogo; query async con ranking + `recent_searches`.
- [x] Migrar `getAllItems()` / `searchItems()` (hoy síncronos sobre `MARKET_CATALOG`) a consultas SQLite; adaptar
      `tab2` y `tab3`.
- [x] Cachear órdenes e historial en SQLite con TTL (5 min para precios, 24 h para historial; hasta 400 días por tipo).
      Implementado con `market_cache` / `price_history` y el esquema v3 (`source`).
- [x] **Eliminar los precios simulados** (`getFallbackPrice` + `generateSimulatedHistory`): se muestra el último dato
      real con su antigüedad («Dato guardado hace 2 h») y un estado vacío claro si nunca hubo red. El banner de
      `tab1` avisa del modo offline con la fecha de la última descarga real.
- [ ] Reintentos con backoff + respeto de `Expires`/`X-ESI-Error-Limit-Remain`.
- [ ] `User-Agent` propio vía `CapacitorHttp` (ESI lo pide explícitamente).
- [ ] (Opcional) caché de iconos/render en `filesystem` para que el catálogo se vea sin red.
- **Criterio de aceptación**: modo avión → la app abre, muestra favoritos y último precio conocido; al volver la red
  se actualiza solo.

### Fase 4 — Limpieza y hardening (≈ 1 sesión)
- [x] ~~Borrar `api-backend/`~~ (adelantado y hecho el 2026-10-23).
- [x] Borrar `PhotoService`, plugins de cámara/filesystem, `explore-container` si no se usa.
      (Se fueron también preferences/haptics/keyboard/status-bar/splash-screen, `pwa-elements` y `axios`.)
- [x] `network_security_config` solo para dev (el `usesCleartextTraffic` que agregué queda **solo en debug**).
      (Ahora es reemplazo de recurso: `main` prohíbe cleartext y `debug` lo permite.)
- [x] Revisar `capacitor.config.ts`: `androidScheme`, `allowMixedContent: false`, `webContentsDebuggingEnabled: false`
      en release. (`webContentsDebuggingEnabled` se deja en el default: ya es true solo en debug / false en release.)
- [x] Versión semántica + `versionCode` automático. (`package.json` es la fuente; `npm version` + Gradle.)
- [x] Tests: unitarios de repositorios (con mocks) y un smoke test manual en device.
      (49 tests de datos + 6 de páginas; smoke test en el RMX5090 con `install -r`.)

### Fase 5 — Play Store (≈ 1 sesión + esperas)
- [ ] Icono adaptativo, splash, nombre, screenshots, descripción (ES/EN).
- [ ] Keystore de subida **fuera del repo** + Play App Signing. `AAB`, no APK.
- [ ] `targetSdk 36` (ya está), `minSdk 24` (ya está), 64-bit (por defecto).
- [ ] Política de privacidad (página estática), **Data safety** (declarar tokens en el dispositivo, nada enviado al
      desarrollador), clasificación de contenido, "eliminar cuenta/datos" in-app.
- [ ] Registro en el programa de desarrolladores de CCP/EVE (licencia de terceros) y revisar uso de marca.
- [ ] **Prueba cerrada**: las cuentas personales nuevas necesitan ~12 testers durante 14 días antes de producción.
      Planificar el calendario con esto.
- **Criterio de aceptación**: build firmado subido a *internal testing*, instalado desde Play, funcionando sin XAMPP.

### Fase 6 — Post-release
- [ ] Crash reporting (opcional, ej. Sentry) — implica declararlo en Data safety.
- [ ] Telemetría mínima o ninguna.
- [ ] Estrategia de migraciones para futuras versiones del esquema.

---

## 7. Riesgos y bloqueantes

1. ~~**Secret de EVE commiteado**~~ ✅ Resuelto: se eliminó la app en el portal, el `client_id`/secret viejo quedó
   revocado. Se eliminó del historial de git (2026-11-30): ya no sirve para nada.
2. ~~**applicationId de demo**~~ ✅ Definido: `io.github.riksx.eomanager` / `EO Hub`. Falta aplicarlo en el código.
3. ~~**Callback PKCE**~~ ✅ Resuelto: `eveauth-riksx-eohub://callback` (el portal solo acepta `eveauth*`, `https` o
   `http://localhost`).
4. **14 días de prueba cerrada** con 12 testers para cuentas nuevas de Play.
5. **Pérdida de datos al migrar**: hoy los datos están en `localStorage` y en MySQL. Al no haber usuarios reales,
   no migramos; si querés conservar algo de tus pruebas, hacemos un import único.
6. **La app deja de correr en navegador** (SQLite nativo). Todo el ciclo de desarrollo pasa por el celular.
7. **Rate limits de ESI** y refresh tokens volátiles: hay que manejar 429/`Retry-After` y rotación.
8. **SSO-only = dependencia total de CCP para entrar**: si el SSO falla, un usuario nuevo no puede usar la app.
   Mitigación: sesión persistida (los usuarios existentes siguen entrando offline) y mensaje de error claro.
9. **Tamaño del APK por el SDE**: el catálogo completo agrega ~10–20 MB. Aceptable en AAB, pero hay que medirlo y
   no duplicarlo (una sola copia empaquetada; la de `Databases/` se genera al primer arranque).
10. **El SDE cambia con cada parche de EVE**: sin regenerar el asset, el buscador muestra ítems viejos o inexistentes.

---

## 8. Decisiones

- [x] **applicationId**: `io.github.riksx.eomanager` · **nombre visible**: `EO Hub`.
- [x] **Autenticación**: **SSO-only**, sin cuentas locales ni modo invitado.
- [x] **Alcance del mercado**: **universo completo de EVE** (SDE en SQLite + buscador real, ver §5.1).
- [x] **`api-backend/`**: borrado el 2026-10-23 (queda en el historial de git; no se archivó en `legacy/`).

---

## 9. Próximo paso propuesto

Hardening de la Fase 3 (reintentos con backoff, `Expires`/`X-ESI-Error-Limit-Remain`, `User-Agent` propio y caché
opcional de iconos) y después la Fase 5 (Play Store). Antes, la pasada visual de favoritos/analyzer (ver
`docs/HANDOFF.md` §0).
