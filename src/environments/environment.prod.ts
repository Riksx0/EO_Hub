// Entorno de producción (el que va al APK). Ver environment.ts.
// El client_id de EVE es público: el flujo PKCE no usa client secret.
export const environment = {
  production: true,
  eve: {
    clientId: '07320061045249509f7b4a681ab5b675',
    callbackUrl: 'eveauth-riksx-eohub://callback',
    scopes: [] as string[],
  },
};
