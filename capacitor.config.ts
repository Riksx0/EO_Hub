import { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.riksx.eomanager',
  appName: 'EO Hub',
  npmClient: 'npm',
  webDir: 'www',
  server: {
    // Origen fijo de los assets locales. En release la WebView nunca navega
    // a un dev server (el live reload lo inyecta `cap run -l` aparte).
    androidScheme: 'https',
  },
  android: {
    // La app solo carga assets propios y habla con ESI por HTTPS.
    allowMixedContent: false,
    // `webContentsDebuggingEnabled` NO se fija a propósito: Capacitor usa por
    // defecto el flag DEBUGGABLE del APK, así que queda habilitado en debug
    // (necesario para inspeccionar el WebView por CDP) y apagado en release.
  },
};

export default config;
