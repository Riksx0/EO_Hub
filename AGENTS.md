# AGENTS.md — EO Hub

Instrucciones para agentes (OpenCode). Este archivo se carga en **cada** sesión: no hace falta repetir nada de acá en
el chat. Si algo de acá queda viejo, corregilo en el archivo, no en el chat.

## Qué es el proyecto

App **Ionic/Angular 22 + Capacitor 8**, **solo Android**, 100% local, para EVE Online (perfil de piloto, mercado,
favoritos, analyzer). Sin backend propio: PHP+MySQL ya se eliminó y todo persiste en **SQLite** en el dispositivo.

| Dato | Valor |
|---|---|
| Nombre visible | **EO Hub** |
| applicationId | `io.github.riksx.eomanager` |
| Callback SSO | `eveauth-riksx-eohub://callback` |
| Repo real | `D:\ProyectoFued` (master) |
| Estado | Fases 0–4 verificadas en device; falta el hardening de mercado (Fase 3) y la Fase 5 (Play Store) |

## Fuente de verdad — leer por sección, nunca entero

| Archivo | Qué contiene | Cómo leerlo |
|---|---|---|
| `docs/HANDOFF.md` | Estado actual, pendientes, entorno, próximos pasos | Entero (≈130 líneas), es corto a propósito |
| `docs/DECISIONES.md` | Registro append-only de decisiones con fecha y motivo | Solo las primeras 20 líneas (lo nuevo va arriba) |
| `docs/plan-local-sqlite.md` | Plan técnico: esquema SQLite, fases, SDE, riesgos | **Por sección** con grep/offset. §4 OAuth, §5 esquema, §5.1 SDE, §6 fases, §7 riesgos |

Antes de leer un archivo grande: `grep` por la palabra clave y leer el rango. No releer lo que ya está en el historial
de la sesión.

## Reglas de trabajo

- **Toda decisión importante → `docs/DECISIONES.md`**, arriba, con fecha y motivo, en el momento en que se toma.
- **Todo cambio de estado/pendiente → `docs/HANDOFF.md`.** El plan solo se toca si cambia el diseño; no duplicar
  estado en los tres archivos.
- **No live reload salvo pedido explícito.** El celular no se toca por defecto; los servidores de dev quedan apagados.
- **Probar en el dispositivo**, no en `ng serve` (`@capacitor-community/sqlite` es nativo).
- **PowerShell 5.1**: `Set-Content -Encoding utf8` agrega BOM y rompe los acentos. Usar la herramienta de edición, o
  `[System.IO.File]::WriteAllText($p, $t, (New-Object System.Text.UTF8Encoding($false)))`.
- **No hay secretos en el repo.** El `client_id` de EVE es público y va en `src/environments/`; el keystore nunca.
- En la ficha de Play Store: **no usar arte ni logo de EVE** (riesgo de impersonación).

## Entorno (no redescubrir en cada sesión)

- **JDK 21 obligatorio para Gradle**: `C:\Users\<user>\AppData\Local\Programs\jdk-21.0.12.1+1`.
  El JBR de Android Studio es JDK 25 y rompe Gradle 8.14.3 (`Unsupported class file major version 69`).
- **Android SDK**: `C:\Users\<user>\AppData\Local\Android\Sdk`
- **Celular de pruebas**: Realme RMX5090 (Android 17), `adb` id `<adb-serial>`.
- El puerto 4200 debe quedar libre antes de levantar un dev server:
  `Get-NetTCPConnection -LocalPort 4200 -State Listen | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`

### Comandos base

```powershell
# build + instalar en el celular (sin dev server)
$env:JAVA_HOME='C:\Users\<user>\AppData\Local\Programs\jdk-21.0.12.1+1'
$env:ANDROID_HOME='C:\Users\<user>\AppData\Local\Android\Sdk'
$env:ANDROID_SDK_ROOT=$env:ANDROID_HOME
npx ng build && npx cap sync android
cd android; .\gradlew assembleDebug; .\gradlew installDebug

# live reload (solo si el usuario lo pide) — 2 terminales
npx ng serve --host 0.0.0.0 --port 4200
npx cap run android --live-reload --host <LAN-IP> --port 4200

# tests unitarios (Karma; no hay Chrome: usar Edge como CHROME_BIN)
$env:CHROME_BIN='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
npm run test:ci

# publicar versión nueva (Gradle lee package.json y calcula versionCode)
npm version patch   # o minor / major; después: npx cap sync android + assembleRelease

# catálogo del SDE (solo cuando CCP publica una build nueva)
powershell -ExecutionPolicy Bypass -File scripts/extract-sde.ps1
node scripts/build-catalog.mjs --build <build> --release <fecha>
```

## Higiene de contexto

- No pegar logs completos: filtrar (`| Select-Object -Last 15`) o buscar el error con grep.
- Referenciar archivos por ruta en vez de pegar su contenido.
- Para exploraciones grandes del código, delegar en un subagente `explore` para no llenar el contexto principal.
- Al cerrar una tanda de trabajo: actualizar `HANDOFF.md` (estado + "Próximo paso" en 3 bullets) y `DECISIONES.md`.
