// Entorno de desarrollo. `ng build` (producción) lo reemplaza por environment.prod.ts.
// El client_id de EVE es público: el flujo PKCE no usa client secret.
export const environment = {
  production: false,
  eve: {
    clientId: '07320061045249509f7b4a681ab5b675',
    callbackUrl: 'eveauth-riksx-eohub://callback',
    scopes: [] as string[],
  },
};
