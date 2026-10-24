# Handoff — migración a app local con SQLite

Documento para arrancar el trabajo en una sesión nueva. Leelo junto con
[`plan-local-sqlite.md`](./plan-local-sqlite.md) y [`DECISIONES.md`](./DECISIONES.md).

Última actualización: 2026-10-23 (renombre a EO Hub aplicado; falta el resto de Fase 0).

---

## 0. Próximo paso (leer solo esto si tenés prisa)

1. **Fase 0 (resto)**: instalar `@capacitor-community/sqlite @capacitor/browser @aparajita/capacitor-secure-storage`,
   `npx cap sync android`, crear `src/app/core/db/` con el esquema v1 y **verlo crearse en el celular**.
2. **Verificar el renombre en el celular** (el APK ya compila con el package nuevo, pero no se pudo instalar porque el
   teléfono no estaba conectado): desinstalar `io.ionic.demo.pg.cap.ng`, `installDebug` y
   `adb shell pm list packages | findstr eomanager`.
3. En paralelo, sin bloquear: crear la app de EVE con callback `eveauth-riksx-eohub://callback` (bloquea la Fase 2).

### Protocolo de contexto (para no re-explicar nada)

- `AGENTS.md` (raíz del repo) se carga solo en cada sesión: identidad, entorno, reglas y comandos.
- **Decisión importante → `docs/DECISIONES.md`**, arriba, con fecha y motivo.
- **Cambio de estado o pendiente → este archivo.** El plan solo cambia si cambia el diseño.
- Los docs se leen por sección (`grep` + offset), no enteros.

---

## 1. Contexto en 5 líneas

App Ionic/Angular 22 + Capacitor 8 (solo Android) para EVE Online: perfil de piloto, mercado de Jita con
historial/gráficas, favoritos y analyzer, y vinculación de personajes por EVE SSO.
Hoy depende de un backend PHP + MySQL (XAMPP) que vive en `api-backend/`.
Decisión tomada: **eliminar el backend**, persistir en **SQLite** en el dispositivo, publicar en **Play Store**.

## 2. Lo primero (no técnico, no lo olvides)

1. ~~Rotar el client secret de EVE.~~ ✅ **Hecho (2026-10-23):** el usuario eliminó la aplicación desde el portal de
   desarrolladores, así que el `client_id` / secret viejo (`REDACTED...`) quedó revocado. El login actual ya no
   funciona (esperado).
   **Falta**: crear la **app nueva** para el flujo PKCE, con callback
   `eveauth-riksx-eohub://callback`, y guardar el nuevo `client_id` en `src/environments/`.
   El portal de EVE **rechaza schemes arbitrarios** (probado con `io.github.riksx.eomanager://`): solo acepta
   `https`, `http://localhost` o un scheme que empiece con `eveauth`. Por eso el definitivo es
   `eveauth-riksx-eohub://callback` y ya no hace falta el redirector estático (ver plan §4).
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
- [ ] `api-backend/`: **por defecto se borra** en Fase 4 (su lógica ya no se usa y el secret está revocado). Confirmar
      si prefiere archivar en una rama `legacy/php-backend`.

**No quedan decisiones de producto.** Lo único abierto es si `api-backend/` se borra o se archiva, y eso no bloquea
nada hasta la Fase 4.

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

- **Renombre a `EO Hub` / `io.github.riksx.eomanager` (2026-10-23)**: `capacitor.config.ts`, `namespace` +
  `applicationId` de `android/app/build.gradle`, `strings.xml` (`app_name`, `title_activity_main`, `package_name`,
  `custom_url_scheme` = `eveauth-riksx-eohub`) y `MainActivity.java` movido a `io/github/riksx/eomanager/` con su
  `package` corregido. Se hizo cirugía fina (no se regeneró `android/`), así que se conservan el
  `AndroidManifest` de debug con cleartext y `variables.gradle`.
  Verificado: `ng build` + `cap sync` + `gradlew clean assembleDebug` OK; el APK declara el package nuevo
  (`aapt2 dump badging`). **Falta instalarlo en el celular** (no estaba conectado).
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

- `--allowed-hosts all` **no** funciona como flag suelto (Angular lo toma como nombre de proyecto). No hace falta:
  Vite permite IPs por defecto.
- El firewall de Windows bloquea ICMP (ping desde el celular falla) pero **no** el TCP a 4200. Para probar conectividad
  usá `adb shell 'curl -s -o /dev/null -w "%{http_code}" http://<LAN-IP>:4200/'`.
- `npx cap run -l` **no** levanta el dev server: apunta la app a la URL y espera. El `ng serve` va aparte.
- `cap run -l` reescribe `android/app/src/main/assets/capacitor.config.json` con `server.url` y lo revierte con Ctrl+C.
  Si lo matás a la fuerza, el APK queda apuntando al dev server (revertir con `npx cap sync android`).
- La app Android **no** usa el `server_ip` del login para nada más que las llamadas al backend PHP; cuando se migre a
  SQLite ese input desaparece.

## 5. Deuda técnica conocida (a resolver en el plan)

- `AuthService.login()` adivina el `character_id` buscando el username en `/universe/ids/` → datos de corp/sec status
  incorrectos cuando el nombre no matchea. Se resuelve con SSO.
- `getFallbackPrice()` y `generateSimulatedHistory()` inventan precios con `Math.random()` cuando ESI tarda >1s.
  Hay que reemplazarlos por caché real en SQLite (Fase 3).
- `PhotoService` (+ camera/filesystem/pwa-elements) es código muerto del template: se elimina.
- `hashPassword()` (SHA-256 sin salt) no se usa, pero no debe sobrevivir a la migración.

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
- [ ] `npx cap sync android` + `./gradlew clean` + reinstalar. **El package nuevo instala una app aparte**: desinstalar
      la vieja (`io.ionic.demo.pg.cap.ng`) del celular para no tener dos.
      Hecho `sync` + `clean assembleDebug` ✅; **falta instalar**: el celular no estaba conectado (2026-10-23).
- [ ] `adb shell pm list packages | findstr eomanager` para confirmar.

> Nota: con `@capacitor-community/sqlite` la app **deja de funcionar en el navegador**. Todo se prueba en el celular.
