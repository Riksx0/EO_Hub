# Handoff — migración a app local con SQLite

Documento para arrancar el trabajo en una sesión nueva. Leelo junto con
[`plan-local-sqlite.md`](./plan-local-sqlite.md) y [`DECISIONES.md`](./DECISIONES.md).

Última actualización: 2026-10-26 (libro de órdenes de venta + PLEX en el mercado global, verificado en device; falta el
hardening de mercado de la Fase 3 y la Fase 5).

---

## 0. Próximo paso (leer solo esto si tenés prisa)

1. **Rediseño visual «Neon Console»: ✅ hecho y verificado en el RMX5090 (2026-10-25).** Tokens, tipografía bundleada,
   dark-only, 4 tabs, Piloto/Mercado/Analyzer/Cuentas rediseñados, bottom sheet en Mercado, menú de cuenta en el header,
   icono y splash propios. Detalle en «Cambios ya aplicados» y en `DECISIONES.md`.
2. **Libro de órdenes de venta + PLEX global: ✅ hecho y verificado en el RMX5090 (2026-10-26).** El detalle de
   Mercado lista las 60 órdenes de venta más baratas con estación y vencimiento, las acciones (favorito/analyzer)
   están arriba de la tabla y PLEX usa la región global `19000001` para precio, libro e historial. Detalle abajo.
3. **Hardening de mercado (Fase 3), lo que sigue**: reintentos con backoff, respetar `Expires` /
   `X-ESI-Error-Limit-Remain`, `User-Agent` propio vía `CapacitorHttp` y (opcional) caché de iconos/render en
   `filesystem` (hoy no está: sin red los íconos no cargan, los precios sí).
4. **Lint**: `npm run lint` falla con **119 errores preexistentes** (reglas nuevas de angular-eslint 22:
   `prefer-inject`, `prefer-control-flow`, `no-explicit-any` y a11y en templates). No bloquea build ni tests.
5. **Probar favoritos/analyzer desde la UI** (agregar, matar la app, reabrir): la capa de datos ya está verificada
   a nivel SQL y el catálogo resuelve los nombres; falta la pasada visual completa.
6. **Idea futura, no implementada**: reemplazar las 4 tabs por un menú desplegable «hamburguesa». Se dejó anotada en
   deuda técnica; no se tocó en esta tanda.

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
   El secret viejo se eliminó del historial de git (2026-11-30) y además está revocado: no hay que reutilizarlo.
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

- **Mercado — libro de órdenes de venta y PLEX en el mercado global (2026-10-26)**: al tocar un ítem, el sheet
  muestra primero las acciones (favorito, analyzer, «Analizar tendencia») y debajo la tabla con las **60 órdenes de
  venta más baratas** de la región: precio y unidades, estación y «vence en X» (aviso ámbar si caduca en <24 h), más
  el contador «60 de N» y el total regional. Las órdenes se guardan en SQLite (`market_orders`, `market_book_meta`,
  `market_locations`; esquema **v4**, rearmado en **v5** porque un build no publicado guardaba el vencimiento en
  horas) y se cachean 5 min en memoria y en DB con fallback `stale` sin red. Los nombres de estación salen de
  `POST /universe/names/` (lote, con reintento de a uno si una structure inaccesible tumba el lote) y quedan
  cacheados. **PLEX** se comercia en la región global `19000001` (no en The Forge): precio, libro e historial diario
  salen de ahí y la UI dice «Mercado global de PLEX»; el Analyzer ya dibuja su serie real. `duration` de ESI se
  interpreta en **días** (helper `orderExpiry()`; antes se multiplicaba por horas y todo figuraba «vencida») y los
  volúmenes de «Venta mínima»/«Compra máxima» suman solo las órdenes **al mejor precio** (en PLEX, con órdenes troll
  a 0,08 ISK, el total del libro daba 1.005.202.312 u.). **Verificado en el RMX5090**: Tritanium «60 de 65 · The
  Forge» con estaciones/vencimientos reales; PLEX «60 de 89 · Mercado global de PLEX», venta mín. 4,99 M ISK y compra
  máx. 4,79 M ISK, con la gráfica del Analyzer en 4,76 M ISK promedio 30 d (+2,06 %). `ng build` limpio y **72 tests**
  en verde.

- **Rediseño visual «Neon Console» (2026-10-25)**: `src/theme/tokens.scss` + `mixins.scss` son la fuente única de
  color/tipografía/radios; `variables.scss` mapea todos los `--ion-color-*`. Dark-only (se eliminó `initDarkMode()`),
  fondo `#05070c`, superficie `#0a0f16`, acento cian `#33d6e8`; Chakra Petch + JetBrains Mono bundleadas con
  `@fontsource` (la app no pide fuentes por red). `.eve-toolbar`/`.eve-content` viven en `global.scss` y los headers
  ya no usan `[translucent]`. Las 4 tabs (Piloto, Mercado, Analyzer, Cuentas), login y personajes se reescribieron
  con control flow nuevo (`@if`/`@for`), skeletons y estados vacíos. **Mercado**: el detalle pasó de card a
  **bottom sheet** (`ion-modal`, breakpoints 0.7/0.95, no abre en la preselección de PLEX). **Piloto**: logout y
  «Borrar todos mis datos» se movieron a un `ion-popover` del header; se eliminó la tab «Salir» (quedan 4). El
  Analyzer toma los colores de la gráfica de los tokens CSS. **Android**: icono adaptativo/legacy/round y splash
  propios con monograma «EO» (sin arte de EVE), `splash_background` oscuro, splash PNG viejos borrados y system bars
  en modo oscuro. El splash nativo muestra el monograma «EO» centrado (631,1390 vs 632,1390) en `#33d6e8` pleno a
  los ~200 ms de arranque; los frames de 350/600 ms ya son el fade de salida, no un problema de estilo.
  Verificado en el RMX5090 por CDP: toolbar `rgb(10,15,22)`, safe areas 40/16 px, tab bar 76.9 px,
  popover 230×104 con radio 12, sheet con precios reales (Tritanium 3.92/3.76 ISK), gráfica del Analyzer con 400 días
  de historial (+3.43 %, canvas 972×708) y sin overflow horizontal.
  `ng build` limpio y **55 tests** en verde.

- **Fase 4 — limpieza y hardening (2026-10-24)**: se borraron `PhotoService` (+ spec), `explore-container`,
  `src/app/app.zip` y los plugins que solo existían por el template: `@capacitor/camera`, `filesystem`,
  `preferences`, `haptics`, `keyboard`, `status-bar`, `splash-screen`, `@ionic/pwa-elements` y `axios`. Quedan
  **5 plugins** (sqlite, secure-storage, app, browser, network) y el APK ya no pide permisos de cámara.
  `AndroidManifest` usa `network_security_config` por build type (`main` prohíbe cleartext, `debug` lo permite con
  reemplazo de recurso), `allowBackup=false` y se borró el `FileProvider`/`file_paths.xml` de la cámara.
  `capacitor.config.ts` fija `androidScheme=https` y `allowMixedContent=false`; **no** fija
  `webContentsDebuggingEnabled` porque el default de Capacitor ya es «true solo si el APK es debug» (fijarlo en
  `false` rompía CDP en debug). La versión de la app sale de `package.json`
  (`versionCode = major*1000000 + minor*1000 + patch`): `1.0.0` → `1000000`. Se agregaron **49 tests unitarios** de
  los 7 repositorios + `SqliteService` y se arreglaron los 6 specs de páginas (55 en total, `npm run test:ci`).
  `README.md` se reescribió para EO Hub. **Verificado en el RMX5090**: `assembleDebug` y `assembleRelease` OK;
  `aapt2` muestra `versionCode=1000000`/`versionName=1.0.0`; el debug permite cleartext y el release lo prohíbe;
  `install -r` conservó la sesión, la app abrió sin crash y refrescó el token solo.
- **Fase 3 — mercado offline-first (2026-10-24, segunda mitad)**: `EveMarketService` ya no inventa precios. Pide las
  órdenes de **The Forge** paginando por `X-Pages` y usa el **sell mínimo / buy máximo de Jita 4-4** (estación
  `60003760`); si el ítem no tiene órdenes regionales (PLEX), usa el **promedio de 24 h** de `/markets/prices/`.
  Todo se guarda en `market_cache` (TTL **5 min**) y `price_history` (TTL **24 h**, hasta 400 días por tipo); el
  historial se cachea en SQLite y la gráfica se arma con esos puntos. Sin red, `getMarketPrice()` devuelve el último
  dato real con `stale: true`; si nunca hubo red, **no muestra nada** (estado vacío explícito). Se eliminaron
  `getFallbackPrice()` y `generateSimulatedHistory()`.
  El estado de red se lee con **`@capacitor/network`** (`navigator.onLine` seguía diciendo `true` en modo avión) y
  `tab1` muestra el banner «Aplicación en modo Offline — los precios son de la última vez que tuviste internet:
  hace X». `tab2`/`tab3` muestran «Actualizado / Dato guardado hace X» y un estado vacío si no hay caché.
  Esquema **v3**: `market_cache.source` (`orders` | `average`) para distinguir órdenes de promedio al leer offline.
  **Verificado en el celular**: PLEX 4,71 M ISK (promedio ESI, antes mostraba 5,25 M inventados), Tritanium
  3,91 / 3,86 ISK (órdenes reales), historial de 400 días cacheado; en modo avión la app arranca, muestra el banner,
  reusa los precios guardados y la gráfica; al volver la red el banner desaparece y los precios se refrescan.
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

### Tests unitarios

```powershell
# Karma necesita un Chromium; en esta máquina solo hay Edge (no Chrome)
$env:CHROME_BIN='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
npm run test:ci
```

72 tests: 60 de la capa de datos (8 repositorios + `SqliteService` + helpers de tiempo, con un stub de SQLite, sin
celular) y 12 de páginas/servicios. No necesitan el dispositivo ni el plugin nativo.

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
- **`navigator.onLine` miente en el WebView de Android**: con modo avión activo puede seguir diciendo `true`. El
  estado real se lee con **`@capacitor/network`** (`Network.getStatus()` + `networkStatusChange`), con
  `navigator.onLine` solo como fallback.
- **Precio de ESI**: las órdenes regionales se piden con `order_type=all` y hay que recorrer todas las páginas de
  `X-Pages` (la 1 sola no alcanza para ítems líquidos). **PLEX (44992) no tiene órdenes en The Forge**: su precio
  sale de `/markets/prices/` (`average_price`, ~4,71 M); ese endpoint devuelve ~16k filas y se cachea en memoria 10 min.
  No usar `/markets/prices/` como precio principal de ítems que sí tienen órdenes: no es el sell/buy de Jita.
- La caché de mercado **no se purga por vencimiento**: `expires_at` solo decide si hay que revalidar; las filas viejas
  son justamente las que se muestran sin red. No llamar a `deleteExpired()` desde el arranque.
- **Karma no tiene Chrome en esta máquina**: hay que apuntar `CHROME_BIN` a
  `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe` (funciona igual, es Chromium).
- **Los specs de páginas tienen que stubear lo que toca SQLite** (`SqliteService`, `EveMarketService`,
  `CatalogService`): en el navegador el plugin no existe y aparece
  «The jeep-sqlite element is not present in the DOM». El stub compartido está en
  `src/app/core/db/repositories/testing/sqlite-service.stub.ts`.
- **`npm version patch|minor|major`** actualiza `package.json` + lock; Gradle lee ese archivo en cada build. No
  editar `versionCode`/`versionName` a mano en `android/app/build.gradle`.
- **Overlays de Ionic Angular (`ion-popover`, `ion-modal`) van con `<ng-template>`**: sin eso el wrapper no encuentra
  el `TemplateRef` y monta el overlay vacío; en el popover además queda un backdrop de pantalla completa que se come
  todos los taps de la página. Si un popover «no abre» o abre en blanco, revisar primero esto.
- **No reescribir archivos con acentos con `Get-Content`/`Set-Content`**: en PowerShell 5.1 `Get-Content` los lee como
  CP1252 y duplica la codificación (aparece `sesiÃ³n`). Usar la herramienta de edición o
  `[System.IO.File]::WriteAllText($p, $t, (New-Object System.Text.UTF8Encoding($false)))`; si ya se rompió, se
  recupera leyendo UTF-8 → reencodeando CP1252 → UTF-8.
- **Tampoco usar `>` para capturar binarios**: `adb exec-out screencap -p > shot.png` en PowerShell 5.1 escribe UTF‑16
  y el PNG queda corrupto (firma `255,254,235,0`). Usar
  `Start-Process $adb -ArgumentList 'exec-out','screencap','-p' -RedirectStandardOutput $out -Wait`, o
  `[System.IO.File]::WriteAllBytes`.

## 5. Deuda técnica conocida (a resolver en el plan)

- **Hardening de mercado (Fase 3)**: faltan reintentos con backoff, respetar `Expires` /
  `X-ESI-Error-Limit-Remain` y mandar un `User-Agent` propio con `CapacitorHttp` (ESI lo pide).
- **Lint**: 119 errores preexistentes de angular-eslint 22 (`prefer-inject`, `prefer-control-flow`,
  `no-explicit-any`, a11y en templates). `npm run build` y `npm run test:ci` pasan igual.
- **Idea futura (no implementada)**: reemplazar las 4 tabs por un menú desplegable tipo «hamburguesa». El usuario la
  dejó planteada el 2026-10-25; no se tocó en el rediseño.
- **Play Store**: falta el icono de 512×512 para la ficha y revisar el contraste real del toolbar/tab bar en pantalla
  (por CDP los colores son los esperados, pero falta la pasada visual final).
- **`ios/` es el template viejo** (`io.ionic.demo.pg.cap.ng`) y `@capacitor/ios` sigue instalado. El proyecto es
  Android-only: se puede borrar en una limpieza futura (no se tocó en Fase 4).
- La caché de iconos/render (opcional en la Fase 3) no está: sin red, los iconos no cargan (los precios sí).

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
