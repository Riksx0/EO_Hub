# Registro de decisiones — EO Hub

Registro **append-only**: la entrada más nueva va **arriba**, justo debajo de esta línea.
Formato: `AAAA-MM-DD — decisión — motivo` en 1–3 líneas.
No se borran entradas: si algo se revierte, se agrega una entrada nueva que lo diga.
Para una sesión nueva alcanza con leer las primeras 20 líneas.

---

## 2026-11-30 — Limpieza del historial para publicar el repositorio

- Se reescribió todo el historial con `git filter-repo`: se reemplazaron el `client_id`/secret viejo de EVE (ya revocado)
  y los datos de entorno (IPs de LAN, serial adb, rutas con el usuario de Windows), y se normalizaron los emails de autor
  a `@users.noreply.github.com`. Motivo: el repo pasa a ser público y el historial no debe exponer secretos ni datos
  personales. El contenido del árbol actual solo cambia en esta documentación.

## 2026-10-26 — Libro de órdenes de venta, PLEX global y vencimientos en días

- **Detalle de Mercado con libro completo**: al tocar un ítem se muestran las **60 órdenes de venta más baratas** de la
  región (precio, unidades, estación resuelta por `/universe/names/` y tiempo hasta caducar), con el total real en
  `market_book_meta` («60 de N»). Antes solo se veía el precio mínimo de Jita 4-4. Motivo: el usuario necesita saber
  dónde y a qué precio comprar, no un único número. Se guardan en SQLite (esquema **v4**) con TTL 5 min y fallback
  `stale` sin red; **v5** borra y rearma el libro porque un build no publicado guardaba el vencimiento en horas.
- **Las acciones van arriba de la tabla** (favorito, analyzer, «Analizar tendencia»). Motivo: son lo primero que se
  toca al abrir el sheet y abajo quedaban fuera de vista en libros largos.
- **PLEX usa la región `19000001`** para precio, libro e historial (`regionFor()`), y la UI la rotula «Mercado global de
  PLEX». Motivo: ESI no publica órdenes de PLEX en The Forge (se comercia por contratos), pero en esa región global hay
  ~90 ventas, ~900 compras y ~770 días de historial diario. `getPriceHistory()` devuelve `PriceHistoryResult`
  (`points` + `seriesMissing`) para distinguir «ESI no publica serie» de «no hay datos guardados».
- **`duration` de ESI son días**, no horas (`orderExpiry()` en `core/util/time.ts`). Motivo: al multiplicar por 24 todas
  las órdenes aparecían vencidas.
- **«Venta mínima»/«Compra máxima» suman solo las órdenes al mejor precio**, no todo el libro. Motivo: la región de PLEX
  tiene órdenes troll de compra a 0,08 ISK con 1e9 unidades y el total daba 1.005.202.312 u.

## 2026-10-25 — Rediseño visual «Neon Console»

- **Dark-only, un solo acento y tokens propios** (`src/theme/tokens.scss`): fondo `#05070c`, superficie `#0a0f16`,
  acento cian `#33d6e8`, semánticos verde/ámbar/rojo; `variables.scss` mapea todos los `--ion-color-*`. Se elimina
  el toggle de tema (`initDarkMode`) y se usa `dark.always.css`. Motivo: la app se usa de noche en el celular y el
  toggle nunca se persistía; una sola fuente de verdad evita hex sueltos por pantalla.
- **Tipografía bundleada**: Chakra Petch (display) + JetBrains Mono (números tabulares) vía `@fontsource`. Motivo:
  la app es 100% local, no puede depender de un CDN.
- **Chrome compartido en `global.scss`** (`.eve-toolbar`/`.eve-content`) y headers sin `[translucent]`. Motivo: el
  translúcido dejaba el header transparente sobre el contenido y el CSS estaba duplicado en tres tabs.
- **Detalle de Mercado como bottom sheet** (`ion-modal`, breakpoints 0.7/0.95) y no como card que empuja la lista;
  la preselección de PLEX no lo abre. **Logout y «Borrar todos mis datos»** pasan a un `ion-popover` del header y se
  elimina la tab «Salir» (quedan 4). Motivo: el detalle no debe romper el contexto de la lista y una acción
  destructiva no merece una pestaña.
- **Icono y splash propios con monograma «EO»** (sin arte ni logo de EVE), splash oscuro y system bars claras.
  Motivo: riesgo de impersonación en Play Store y coherencia con el tema.

## 2026-10-24 — Fase 4 (limpieza y hardening)

- **Se eliminan los plugins muertos del template** (`camera`, `filesystem`, `preferences`, `haptics`, `keyboard`,
  `status-bar`, `splash-screen`, `@ionic/pwa-elements`) junto con `PhotoService`, `explore-container`, `app.zip` y
  `axios`. Motivo: nada los usaba; quedan 5 plugins (sqlite, secure-storage, app, browser, network) y el APK pierde
  los permisos de cámara.
- **`versionName`/`versionCode` salen de `package.json`** (`npm version`), con
  `versionCode = major*1000000 + minor*1000 + patch` (1.0.0 → 1000000). Motivo: una sola fuente de verdad y
  versionCode siempre creciente para Play.
- **`network_security_config` por build type**: `main` prohíbe cleartext y `debug` lo permite (reemplazo de
  recurso), en vez de `usesCleartextTraffic` global. Además `allowBackup=false` y se borra el `FileProvider` de la
  cámara. Motivo: release solo habla HTTPS con ESI/SSO y ya no hay cámara que justifique el provider.
- **`webContentsDebuggingEnabled` queda sin fijar**: Capacitor usa `FLAG_DEBUGGABLE`, así que CDP sigue disponible
  en debug y se apaga solo en release (fijarlo en `false` rompía la inspección del WebView en debug).
  `allowMixedContent=false` y `androidScheme=https` quedan explícitos.
- **Tests de repositorios con un stub de `SqliteService`** (sin plugin nativo) y specs de páginas con los servicios
  que tocan la DB mockeados. Motivo: que Karma corra en Edge/ChromeHeadless aunque la app sea Android-only.

## 2026-10-24 — Fase 3 (mercado offline-first)

- **Precio real = órdenes de Jita 4-4**: sell mínimo y buy máximo de la estación `60003760`, recorriendo todas las
  páginas de `X-Pages`. Si el ítem **no tiene órdenes regionales** (PLEX), se usa el `average_price` de
  `/markets/prices/`. Motivo: el precio anterior no coincidía con otras apps porque `getFallbackPrice()` inventaba
  valores y el `timeout(1000)` casi siempre caía en ese fallback.
- **Se eliminan los precios simulados**: sin red se muestra el último dato real guardado, marcado como
  «Dato guardado hace X»; si nunca hubo red, estado vacío («Sin precio guardado»). Motivo: un precio inventado es peor
  que no mostrar precio.
- **Caché en SQLite con TTL**: `market_cache` 5 min y `price_history` 24 h (hasta 400 días por tipo). Las filas
  vencidas **no se borran**: son la fuente del modo offline. Motivo: cumplir «usar el último precio de cuando hubo
  internet» sin depender de memoria en RAM.
- **Esquema v3: `market_cache.source`** (`orders` | `average`). Motivo: al leer la caché offline hay que saber si
  corresponde mostrar sell/buy o un único precio promedio (PLEX).
- **Detección de offline con `@capacitor/network`**, no `navigator.onLine`. Motivo: en el WebView de Android
  `navigator.onLine` seguía en `true` con modo avión activo; el plugin usa `ConnectivityManager`.
- **Banner en `tab1`** («Aplicación en modo Offline — los precios son de la última vez que tuviste internet») con la
  antigüedad del último `market_cache.fetched_at`. Motivo: pedido explícito del usuario; el aviso va en la página
  principal y no en cada tarjeta.

## 2026-10-24 — Fase 3 (catálogo)

- **El SDE se importa a la misma DB (`eohub`), desde un asset JSONL, no como `.db` aparte.** Motivo: en Android el
  plugin SQLite siempre usa `databases/` y no hay forma limpia de copiar un binario desde assets sin escribir un
  plugin nativo; importar 19.720 filas en una transacción tarda **~2 s** y el APK comprime el JSONL (~2,1 MB).
- **Solo se importan tipos `published` con `marketGroupID`** (19.720 de 53.289) y **sin descripciones**. Motivo: es el
  universo que se puede comprar/vender; las descripciones son ~80 % del peso y la UI todavía no las muestra.
- **Import idempotente y atómico**: se compara `sde_meta.sde_build` + cantidad de tipos y, si cambió, se borra e
  inserta todo en una transacción (si falla, queda el catálogo anterior). Motivo: los updates de SDE no deben dejar la
  DB a medias.
- **Búsqueda con `LIKE '%q%'` y ranking exacto > prefijo > contiene**, sin FTS5. Motivo: 20k filas se escanean en
  milisegundos y FTS5 no está garantizado en todos los Android (ya decidido en Fase 1).
- **El árbol de la UI es categoría → grupo → tipos bajo demanda** (no market groups). Motivo: reusa la forma de la
  pantalla actual y evita cargar 19.720 ítems de una; `market_groups` queda importado para una vista tipo cliente
  in-game más adelante.

## 2026-10-23 — Fase 2

- **SSO con PKCE contra EVE directo, sin backend.** `code_verifier`/`challenge` en `src/app/core/auth/pkce.ts`,
  canje del `code` y refresh con `CapacitorHttp`. Motivo: el endpoint de token de EVE no manda CORS, y sin backend no
  hay dónde esconder un secret (ni hace falta con PKCE).
- **El access token vive solo en memoria; el refresh token en SecureStorage** (`eve_refresh_<character_id>`).
  Motivo: el access token dura ~20 min y no vale la pena persistirlo; el refresh token sí, para reabrir sin red.
- **`loginWithEve()` sirve para entrar y para vincular alts**, y la sesión se restaura con `active_character_id` en
  `settings` + el refresh token. Motivo: una sola pantalla de login para ambos casos y persistencia sin cuentas locales.
- **El guard es async** y espera `restoreSession()`. Motivo: decidir si hay sesión requiere leer SQLite/SecureStorage;
  un guard síncrono mandaría a `/login` en cada arranque en frío.
- **Se borró `eve-esi.service.ts` y el login usuario/contraseña** (incluido `hashPassword`). Motivo: eran el cliente del
  backend PHP y un esquema de hash sin salt que no debe sobrevivir a la migración.
- **`api-backend/` se borró ahora** (no en Fase 4). Motivo: el usuario confirmó que el backend viejo no se usa más;
  queda en el historial de git si hay que consultarlo.

## 2026-10-23 — Fase 1

- **Favoritos y analyzer guardan solo `type_id`** (como dice el esquema). El nombre/ícono se resuelve contra el
  catálogo en memoria; los type ids que no estén en el catálogo se muestran como `Type <id>`. Motivo: no duplicar
  metadatos que el SDE va a proveer en Fase 3.
- **Escrituras de favoritos/analyzer serializadas** (`loadChain` + cadena de escrituras) y `replaceAll` por
  transacción. Motivo: los toggles son síncronos para la UI pero la DB es async; sin cola, dos toggles seguidos podían
  terminar en orden invertido o pisarse.
- **`client_id` de EVE en `src/environments/` (público); el `client secret` se descarta.** Motivo: el flujo es PKCE y
  el secret no debe existir en el repo ni en el APK.

## 2026-10-23 — Fase 0

- **Fase 0 cerrada y verificada en el dispositivo.** La DB se llama `eohubSQLite.db` (el plugin le agrega el sufijo
  `SQLite.db` al nombre lógico `eohub`). Motivo del registro: evita buscar el archivo equivocado con `adb`.
- **Migraciones a mano leyendo `meta.schema_version`, sin `addUpgradeStatement` (por ahora).** Motivo: el criterio de
  aceptación de Fase 0 es justamente que exista `meta.schema_version = 1`; chequearlo explícitamente hace el arranque
  predecible y testeable fuera del dispositivo. Si el esquema crece, se evalúa sumar `addUpgradeStatement`.
- **Plugins en v8**: `@capacitor-community/sqlite@8.1.1`, `@capacitor/browser@8.0.5`,
  `@aparajita/capacitor-secure-storage@8.0.1`. Motivo: alineados con Capacitor 8; mezclar majors rompe el sync.
- **Renombre aplicado con cirugía fina, sin regenerar `android/`.** Se movió `MainActivity.java` a
  `io/github/riksx/eomanager/` y se editaron `appId`/`appName`, `namespace`/`applicationId` y `strings.xml`. Motivo:
  `npx cap add android` habría borrado el manifest de debug (cleartext para live reload) y `variables.gradle`.
- **`custom_url_scheme` = `eveauth-riksx-eohub`** (antes era el package del template). El `intent-filter` de Android
  que registra el deep link va en Fase 2, junto con el `appUrlOpen` de `@capacitor/app`.
- **`ios/` y `package.json.name` no se tocan.** La app es solo Android y el nombre interno del paquete npm no afecta
  el APK ni la ficha de Play Store.

## 2026-10-23

- **Callback OAuth = `eveauth-riksx-eohub://callback`.** El portal de EVE rechaza schemes arbitrarios: solo acepta
  `https`, `http://localhost` o schemes que empiecen con `eveauth`. Probado y rechazado con
  `io.github.riksx.eomanager://eve-callback`. Consecuencia: **no hace falta** el redirector estático de GitHub Pages.
- **Mercado = universo completo de EVE (SDE), no catálogo curado.** Se retira `MARKET_CATALOG` (~70 ítems) y se usa el
  Static Data Export de CCP volcado a SQLite en build. Motivo: el usuario quiere buscador real. Detalle en plan §5.1.
- **Auth = SSO-only.** Sin cuentas locales ni modo invitado. Motivo: el usuario quiere que todos entren con su cuenta
  de EVE. Consecuencia: la sesión debe persistir (SQLite + SecureStorage) para que reabrir sin red funcione.
- **Identidad: nombre `EO Hub`, applicationId `io.github.riksx.eomanager`,** keystore `eohub-upload.jks` (alias
  `eohub`). Motivo: se fija antes de la primera subida a Play Store porque después no se puede cambiar.
- **Secret de EVE revocado, no rotado.** El usuario eliminó la app del portal; el `client_id`/secret viejo
  (`REDACTED...` / `REDACTED...`) quedó inservible. Motivo: estaba commiteado en `api-backend/`.
- **`api-backend/` se borra** (por defecto, en Fase 4), salvo que el usuario pida archivarlo en `legacy/php-backend`.
- **FTS5 descartado como dependencia.** La búsqueda va con `name_lower LIKE` + índice. Motivo: FTS5 no está
  garantizado en el SQLite de todos los Android; solo puede usarse como acelerador opcional.
- **Probar siempre en el celular, no en navegador.** `@capacitor-community/sqlite` es nativo: la app deja de correr en
  `ng serve`. Motivo: evitar horas de depurar un entorno que no existe.
- **Sin live reload por defecto.** El usuario lo ve por partes; los servidores de desarrollo quedan apagados hasta que
  los pida explícitamente.

## 2026-10-23 — proceso

- **Un solo checkout: `D:\ProyectoFued`.** `AGENTS.md` y `docs/` están commiteados en `master` (commit `b2dcf2b`) y se
  leen de ahí. Se abandonó el worktree de opencode y no se mantienen copias duplicadas. Motivo: sincronizar dos copias
  era el mayor costo de contexto por sesión.
- **Los docs son la memoria del proyecto.** Toda decisión o hallazgo importante se escribe acá o en `HANDOFF.md`
  en el momento, no al final de la sesión. Motivo: ahorrar contexto y poder arrancar en un chat nuevo sin re-explicar.
