# Handoff — migración a app local con SQLite

Documento para arrancar el trabajo en una sesión nueva. Leelo junto con
[`plan-local-sqlite.md`](./plan-local-sqlite.md) y [`DECISIONES.md`](./DECISIONES.md).

Última actualización: 2026-10-24 (Fases 0–2 cerradas y verificadas; Fase 3 a mitad: catálogo SDE listo, falta mercado offline-first).

---

## 0. Próximo paso (leer solo esto si tenés prisa)

1. **Fase 3 — catálogo SDE: ✅ hecho y verificado en el celular** (19.720 tipos, buscador real, árbol
   categoría → grupo → tipos, import de ~2 s en el primer arranque). Detalle en «Cambios ya aplicados».
2. **Fase 3 — mercado offline-first (siguiente)**: cachear órdenes e historial en SQLite con TTL, eliminar
   `getFallbackPrice()` / `generateSimulatedHistory()`, mostrar «actualizado hace X» y estado vacío sin red.
3. **Probar favoritos/analyzer desde la UI** (agregar, matar la app, reabrir): la capa de datos ya está verificada
   a nivel SQL y el catálogo resuelve los nombres; falta la pasada visual completa.

### Protocolo de contexto (para no re-explicar nada)

- `AGENTS.md` (raíz del repo) se carga solo en cada sesión: identidad, entorno, reglas y comandos.
- **Decisión importante → `docs/DECISIONES.md`**, arriba, con fecha y motivo.
- **Cambio de estado o pendiente → este archivo.** El plan solo cambia si cambia el diseño.
- Los docs se leen por sección (`grep` + offset), no enteros.

---

## 1. Contexto en 5 líneas

App Ionic/Angular 22 + Capacitor 8 (solo Android) para EVE Online: perfil de piloto, mercado de Jita con
historial/gráficas, favoritos y analyzer, y vinculación de personajes por EVE SSO.
**Ya no hay backend**: `api-backend/` (PHP + MySQL/XAMPP) se borró el 2026-10-23; todo vive en **SQLite** en el
dispositivo (los tokens, en SecureStorage). El objetivo es publicar en **Play Store**.

## 2. Lo primero (no técnico, no lo olvides)

1. ~~Rotar el client secret de EVE.~~ ✅ **Hecho (2026-10-23):** el usuario eliminó la aplicación desde el portal de
   desarrolladores, así que el `client_id` / secret viejo (`REDACTED...`) quedó revocado (el login con el backend viejo
   dejó de funcionar, que era lo esperado).
   **App nueva del portal**: callback `eveauth-riksx-eohub://callback` y `client_id` público
   (`0732006…b675`) en `src/environments/`. El portal de EVE **rechaza schemes arbitrarios** (probado con
   `io.github.riksx.eomanager://`): solo acepta `https`, `http://localhost` o un scheme que empiece con `eveauth`.
   Por eso el definitivo es `eveauth-riksx-eohub://callback` y ya no hace falta el redirector estático (ver plan §4).
   El secret viejo sigue en el historial de git: no es explotable (revocado), pero no hay que reutilizarlo.
2. ~~Confirmar el **applicationId** definitivo.~~ ✅ **Definido (2026-10-23):**

   | | Valor |
   |---|---|
   | Nombre visible | **EO Hub** |
   | applicationId / package | **`io.github.riksx.eomanager`** |
   | Scheme de deep link (callback EVE) | `eveauth-riksx-eohub://callback` |
   | Nombre de archivo de keystore | `eohub-upload.jks` (alias `eohub`) |

   **Ya aplicado en el código (2026-10-23)**: ver §6.3 y «Cambios ya aplicados».

## 3. Decisiones del usuario

- [x] **applicationId**: `io.github.riksx.eomanager` · **nombre**: `EO Hub` (definido 2026-10-23)
- [x] **Auth**: **SSO-only** (definido 2026-10-23). Login únicamente con cuenta de EVE; sin cuentas locales y sin
      modo invitado. Consecuencia: la sesión debe quedar persistida (SQLite + SecureStorage) para que reabrir la app
      sin red siga funcionando; solo un logout explícito vuelve a pedir SSO.
- [x] **Mercado**: **universo completo de EVE** (definido 2026-10-23). Se retira `MARKET_CATALOG` y se usa el **SDE**
      de CCP volcado a SQLite en build + buscador real (plan §5.1).
- [x] **`api-backend/` se borró** (2026-10-23, adelantando parte de la Fase 4). Motivo: el usuario confirmó que el
      backend viejo no se usa más y el login ya es PKCE contra EVE directo. Queda en el historial de git si alguna vez
      hace falta consultarlo.

**No quedan decisiones de producto abiertas.**

## 4. Estado del entorno en esta máquina (Windows 11)

| Cosa | Valor |
|---|---|
| Proyecto principal (master) | `D:\ProyectoFued` — **acá se trabaja**, no hay worktrees en uso |
| Android SDK | `C:\Users\<user>\AppData\Local\Android\Sdk` (platform 36 se descargó solo; platform-tools OK) |
| JDK para Gradle | `C:\Users\<user>\AppData\Local\Programs\jdk-21.0.12.1+1` |
| JBR de Android Studio | `D:\AndroidStudio\jbr` → **JDK 25, NO sirve** (Gradle 8.14.3 falla con `Unsupported class file major version 69`) |
| Celular de pruebas | Realme RMX5090, Android 17, `adb` id `<adb-serial>`, IP `<LAN-IP>` |
| PC en LAN | `<LAN-IP>` (Wi-Fi mismo /24 que el celular) |
| XAMPP | `D:\xampp` (Apache **no** corre por defecto; `/api` está en `D:\xampp\htdocs\api`) |

### Cambios ya aplicados

- **Fase 3 — catálogo del SDE (2026-10-24, primera mitad)**: `scripts/extract-sde.ps1` descarga el SDE (build
  **3646012**, 2026-10-23) y `scripts/build-catalog.mjs` genera `src/assets/catalog/catalog.jsonl` (2,1 MB) +
  `manifest.json`: **19.720 tipos** publicados con market group, 815 grupos, 32 categorías y 2.055 market groups.
  Esquema **v2** (`sde_meta`, `categories`, `groups`, `market_groups`, `types`, `recent_searches` + índices).
  `CatalogImportService` importa el asset en una transacción (DELETE + INSERT por lotes de 300; **~2 s** medidos en
  el RMX5090) y es idempotente por `sde_meta.sde_build` + cantidad de tipos. `CatalogRepository` / `CatalogService`
  dan búsqueda (`LIKE` con ranking exacto > prefijo > contiene), `getItem/getItems`, árbol de categorías y tipos por
  grupo. `tab2` ahora busca de verdad (60 resultados, búsquedas recientes) y navega categoría → grupo → tipos bajo
  demanda; `tab3` resuelve el `typeId` del query param contra el catálogo. `MARKET_CATALOG` y `getAllItems()`
  eliminados. **Verificado en el celular**: import de 1.945 ms, 19.720 filas, búsquedas «tritan»/«raven» con el
  exacto primero, persistencia tras `force-stop` (no reimporta) y favoritos existentes resueltos por nombre.
- **Fase 2 — login EVE SSO (PKCE) (2026-10-23)**: `src/app/core/auth/pkce.ts` (verifier/challenge/state) y
  `eve-sso.service.ts` (arma la URL de autorización, canjea el `code` y refresca contra `login.eveonline.com` usando
  **CapacitorHttp**, porque el endpoint de token no manda CORS a la WebView). `AuthService` se reescribió: `loginWithEve()`
  (sirve para entrar y para vincular un alt), `handleCallbackUrl()` (lo llama `AppComponent` desde `appUrlOpen` y
  `getLaunchUrl`), `restoreSession()` (lee `active_character_id` + refresh token y arranca sin red), `getAccessToken()`
  con refresh perezoso, `logout()` y `deleteAllData()`. El access token vive solo en memoria; el refresh token, en
  SecureStorage (`eve_refresh_<character_id>`). El guard es **async** y espera `restoreSession()`.
  Se borró el login usuario/contraseña (y `hashPassword`), se borró `eve-esi.service.ts` (cliente del backend PHP),
  `CharactersPage` ahora lista los personajes desde SQLite y `tab1` tiene «Borrar todos mis datos».
  `AndroidManifest.xml` registra el intent-filter del callback (`eveauth-riksx-eohub://callback`).
  **Verificado en el celular**: el deep link resuelve a `.MainActivity`; la URL de autorización devuelve HTTP 200
  («Log In»); un deep link con `state` correcto llega al token endpoint (EVE contesta HTTP 500 con un `code` falso y el
  error se muestra bien); con `state` inválido sale «Respuesta de EVE inválida (state no coincide)»; sin sesión la app
  abre en `/login`. **Probado con una cuenta real (2026-10-23)**: el login completa y la sesión persiste al reabrir,
  incluso en modo avión.
- **Fase 1 — capa de datos (2026-10-23)**: `src/app/core/db/repositories/` con `UserRepository`,
  `CharacterRepository`, `FavoriteRepository`, `AnalyzerRepository`, `MarketCacheRepository` (precios + historial) y
  `SettingsRepository`; `src/app/core/auth/token-store.service.ts` envuelve SecureStorage
  (`eve_refresh_<character_id>`). `EveMarketService` ya no usa `localStorage`: favoritos/analyzer se guardan como
  `type_id` en SQLite (el nombre/ícono se resuelve contra el catálogo, hasta que el SDE esté en la DB en Fase 3) y las
  escrituras se serializan para que dos toggles seguidos no se pisen. `environment.ts` y `environment.prod.ts` tienen
  `eve.clientId` = `0732006…b675` y `eve.callbackUrl` = `eveauth-riksx-eohub://callback` (el secret no se usa: PKCE).
  **Verificado en el celular** con el WebView en modo debug: `INSERT` de usuario, `replaceAll` de favoritos dentro de
  una transacción y lectura en orden; tras `am force-stop` + reabrir, los favoritos seguían ahí. Datos de prueba
  borrados al terminar. La prueba por pantalla queda para después del login (Fase 2).
- **SQLite v1 + plugins (2026-10-23)**: instalados `@capacitor-community/sqlite@8.1.1`, `@capacitor/browser@8.0.5` y
  `@aparajita/capacitor-secure-storage@8.0.1` (todos v8, compatibles con Capacitor 8); `cap sync` + `assembleDebug`
  OK con los 11 plugins registrados. Creado `src/app/core/db/`:
  - `schema.ts` → `DB_NAME='eohub'`, `SCHEMA_VERSION=1` y `SCHEMA_V1` (las 8 tablas del plan §5 + índices;
    idempotente, siembra `meta.schema_version`).
  - `sqlite.service.ts` → `init()` idempotente, conexión única, `query/run/execute/transaction` y migración por
    `meta.schema_version`.
  `AppComponent` llama a `db.init()` al arrancar.
  **Verificado en el celular (RMX5090)**: se instaló `io.github.riksx.eomanager` (la vieja `io.ionic.demo.pg.cap.ng`
  ya no estaba) y se creó `/data/user/0/io.github.riksx.eomanager/databases/eohubSQLite.db` con las 8 tablas, los 3
  índices y `meta.schema_version = 1` (DB copiada con `adb exec-out` y leída con `node:sqlite`).
  Ojo: el plugin nombra el archivo `<database>SQLite.db`, por eso es `eohubSQLite.db` y no `eohub.db`.
- **Renombre a `EO Hub` / `io.github.riksx.eomanager` (2026-10-23)**: `capacitor.config.ts`, `namespace` +
  `applicationId` de `android/app/build.gradle`, `strings.xml` (`app_name`, `title_activity_main`, `package_name`,
  `custom_url_scheme` = `eveauth-riksx-eohub`) y `MainActivity.java` movido a `io/github/riksx/eomanager/` con su
  `package` corregido. Se hizo cirugía fina (no se regeneró `android/`), así que se conservan el
  `AndroidManifest` de debug con cleartext y `variables.gradle`.
  Verificado: `ng build` + `cap sync` + `gradlew clean assembleDebug` OK; el APK declara el package nuevo
  (`aapt2 dump badging`).
  No se tocaron `ios/` ni el `name` de `package.json`: el proyecto es solo Android.
- `AGENTS.md` + `docs/` commiteados en `master` (commit `b2dcf2b`). **Ya no hay copias duplicadas**: un solo lugar.
- `android/app/src/debug/AndroidManifest.xml` → `usesCleartextTraffic="true"` **solo en debug**, para que la WebView
  pueda cargar el dev server por HTTP durante el live reload. Release no lo incluye.
- `docs/plan-local-sqlite.md` → el plan.

### Cómo levantar el live reload (2 terminales)

```powershell
cd D:\ProyectoFued
npx ng serve --host 0.0.0.0 --port 4200
```

```powershell
cd D:\ProyectoFued
$env:JAVA_HOME='C:\Users\<user>\AppData\Local\Programs\jdk-21.0.12.1+1'
$env:ANDROID_HOME='C:\Users\<user>\AppData\Local\Android\Sdk'
$env:ANDROID_SDK_ROOT=$env:ANDROID_HOME
npx cap run android --live-reload --host <LAN-IP> --port 4200
```

Si el puerto 4200 ya está tomado por un server viejo:

```powershell
Get-NetTCPConnection -LocalPort 4200 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

### Gotchas ya sufridos (no repetirlos)

- **`@capacitor-community/sqlite`: `run()` y `execute()` abren una transacción por sentencia por defecto.**
  Dentro de una transacción propia falla con `Already in transaction`. `SqliteService.run()` pasa `transaction=false` y
  `SqliteService.transaction()` entrega un `SqliteTransaction` que ya lo hace; no usar la conexión cruda adentro.
- **Depurar el WebView por CDP** (solo builds debug): `adb forward tcp:9222 localabstract:webview_devtools_remote_<pid>`,
  `http://127.0.0.1:9222/json/list` y evaluar JS con `ng.getComponent(document.querySelector('app-root'))`. El `ng`
  global **no existe en build de producción**: para probar hay que compilar con
  `npx ng build --configuration development` y después volver a la build normal.
- `--allowed-hosts all` **no** funciona como flag suelto (Angular lo toma como nombre de proyecto). No hace falta:
  Vite permite IPs por defecto.
- El firewall de Windows bloquea ICMP (ping desde el celular falla) pero **no** el TCP a 4200. Para probar conectividad
  usá `adb shell 'curl -s -o /dev/null -w "%{http_code}" http://<LAN-IP>:4200/'`.
- `npx cap run -l` **no** levanta el dev server: apunta la app a la URL y espera. El `ng serve` va aparte.
- `cap run -l` reescribe `android/app/src/main/assets/capacitor.config.json` con `server.url` y lo revierte con Ctrl+C.
  Si lo matás a la fuerza, el APK queda apuntando al dev server (revertir con `npx cap sync android`).
- **El endpoint de token de EVE no manda CORS**: `HttpClient` falla ahí. Usar `CapacitorHttp.post` con
  `Content-Type: application/x-www-form-urlencoded` y `data` como **objeto** (el plugin lo serializa solo).
  El de autorización sí es una navegación normal (`@capacitor/browser`), no una llamada XHR.
- **EVE contesta HTTP 500 (no 400) ante un `code` inválido** en el token endpoint. No confundirlo con un error propio
  del plugin.
- **El callback del SSO solo funciona si el `intent-filter` está en el manifest** (`eveauth-riksx-eohub://callback`) y
  el scheme coincide con el registrado en el portal de EVE. Verificar con
  `adb shell cmd package resolve-activity --brief -a android.intent.action.VIEW -d "eveauth-riksx-eohub://callback"`.
- **`CapacitorHttp` y SecureStorage son nativos**: el login no se puede probar en `ng serve` ni en el navegador.
- **SDE: usar la URL corta sin `/tranquility/`** (`https://developers.eveonline.com/static-data/eve-online-static-data-latest-jsonl.zip`).
  Con el prefijo `/tranquility/eve-online-static-data-latest-...zip` responde **403**; el path versionado
  (`/static-data/tranquility/eve-online-static-data-<build>-jsonl.zip`) sí sirve, pero un **HEAD da 404** aunque el GET
  funcione (para ver el tamaño, GET con `Range: bytes=0-0` y leer `Content-Range`).
- El zip del SDE pesa **~99 MB** y `types.jsonl` ~147 MB: van a `tools/sde/` (ignorado por git). El asset final
  (`src/assets/catalog/`) pesa ~2 MB y sí se commitea; el APK lo comprime.
- El primer arranque importa el catálogo **antes** de mostrar las pestañas (restoreSession → loadUserData → ensureReady):
  son ~2 s en el RMX5090. Si se agranda, mover la importación a un worker o diferirla.

## 5. Deuda técnica conocida (a resolver en el plan)

- `getFallbackPrice()` y `generateSimulatedHistory()` inventan precios con `Math.random()` cuando ESI tarda >1s.
  Hay que reemplazarlos por caché real en SQLite (Fase 3).
- `PhotoService` (+ camera/filesystem/pwa-elements) es código muerto del template: se elimina en Fase 4.
- Falta el `<queries>` / `network_security_config` de release y revisar `capacitor.config.ts` antes de publicar
  (Fase 4).
- El login real con una cuenta de EVE todavía no se probó en el celular (ver §0).

## 6. Detalle de la Fase 0

La secuencia está resumida en §0. Acá va solo el detalle que no cabe arriba.

### 6.3 Checklist del renombre a `EO Hub` / `io.github.riksx.eomanager`

- [x] `capacitor.config.ts`: `appId` y `appName`.
- [x] `android/app/build.gradle`: `namespace` **y** `applicationId` (son dos líneas distintas).
- [x] `android/app/src/main/res/values/strings.xml`: `app_name`, `title_activity_main`, `package_name`
      (+ `custom_url_scheme` = `eveauth-riksx-eohub`).
- [x] Mover `android/app/src/main/java/io/ionic/demo/pg/cap/ng/` → `android/app/src/main/java/io/github/riksx/eomanager/`
      y corregir la línea `package ...` de `MainActivity.java`.
      Se hizo a mano (cirugía fina), sin borrar `android/`: se conservan el manifest de debug y `variables.gradle`.
- [x] `npx cap sync android` + `./gradlew clean` + reinstalar. **El package nuevo instala una app aparte**: desinstalar
      la vieja (`io.ionic.demo.pg.cap.ng`) del celular para no tener dos.
      Hecho ✅ (la vieja ya no estaba instalada; `installDebug` OK en RMX5090).
- [x] `adb shell pm list packages | findstr eomanager` para confirmar.

> Nota: con `@capacitor-community/sqlite` la app **deja de funcionar en el navegador**. Todo se prueba en el celular.
