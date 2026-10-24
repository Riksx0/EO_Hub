# EO Hub

App Android para EVE Online: perfil de piloto, mercado de Jita con historial, favoritos, analyzer y vinculación de
personajes por EVE SSO. **100 % local**: no hay backend propio; el catálogo del SDE, los precios y los datos del
usuario viven en SQLite en el dispositivo, y los refresh tokens en SecureStorage.

Ionic/Angular 22 + Capacitor 8. Solo Android (`io.github.riksx.eomanager`).

## Estado

Fases 0–4 cerradas y verificadas en un Realme RMX5090: login SSO con PKCE, capa de datos SQLite, catálogo del SDE
(19.720 tipos), mercado offline-first con precios reales de ESI y hardening/limpieza. Falta el hardening de red del
mercado y la preparación para Play Store. Ver [`docs/HANDOFF.md`](docs/HANDOFF.md).

## Desarrollo

Requisitos: Node 22/24/26, JDK **21** para Gradle y el Android SDK.

```powershell
npm ci
npm run build
npx cap sync android
cd android
.\gradlew assembleDebug
```

La app no corre en el navegador (SQLite es nativo): se prueba en el celular.

Tests unitarios (Karma; usar Edge si no hay Chrome):

```powershell
$env:CHROME_BIN='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
npm run test:ci
```

La versión sale de `package.json` (`npm version patch|minor|major`); Gradle deriva `versionName` y `versionCode`.

## Documentación

- [`AGENTS.md`](AGENTS.md) — entorno, comandos y reglas de trabajo.
- [`docs/HANDOFF.md`](docs/HANDOFF.md) — estado actual y próximos pasos.
- [`docs/DECISIONES.md`](docs/DECISIONES.md) — decisiones con fecha y motivo.
- [`docs/plan-local-sqlite.md`](docs/plan-local-sqlite.md) — plan técnico (esquema, fases, SDE, riesgos).
