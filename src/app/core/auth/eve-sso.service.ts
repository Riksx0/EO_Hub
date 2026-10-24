import { Injectable } from '@angular/core';
import { CapacitorHttp } from '@capacitor/core';
import { PkcePair } from './pkce';

const AUTHORIZE_URL = 'https://login.eveonline.com/v2/oauth/authorize';
const TOKEN_URL = 'https://login.eveonline.com/v2/oauth/token';

export interface EveTokenSet {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: string;
  scopes: string[];
}

export interface EveIdentity {
  characterId: number;
  characterName: string;
  scopes: string[];
}

export class EveSsoError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'EveSsoError';
  }
}

/** Cliente PKCE de EVE SSO: arma la URL, canjea el code y refresca tokens. */
@Injectable({
  providedIn: 'root',
})
export class EveSsoService {
  buildAuthorizeUrl(pkce: PkcePair, clientId: string, callbackUrl: string, scopes: string[]): string {
    const params = new URLSearchParams({
      response_type: 'code',
      redirect_uri: callbackUrl,
      client_id: clientId,
      state: pkce.state,
      code_challenge: pkce.challenge,
      code_challenge_method: 'S256',
    });
    if (scopes.length > 0) {
      params.set('scope', scopes.join(' '));
    }
    return `${AUTHORIZE_URL}?${params.toString()}`;
  }

  async exchangeCode(code: string, verifier: string, clientId: string): Promise<EveTokenSet> {
    return this.postToken({
      grant_type: 'authorization_code',
      code,
      client_id: clientId,
      code_verifier: verifier,
    });
  }

  async refresh(refreshToken: string, clientId: string): Promise<EveTokenSet> {
    return this.postToken({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
    });
  }

  /** El access token de EVE es un JWT con `sub` = CHARACTER:EVE:<id> y `name`. */
  decodeIdentity(accessToken: string): EveIdentity {
    const payload = decodeJwtPayload(accessToken);
    const match = /^CHARACTER:EVE:(\d+)$/.exec(String(payload.sub ?? ''));
    if (!match) {
      throw new EveSsoError('El token de EVE no trae un personaje válido.', 0, 'invalid_subject');
    }

    const rawScopes = payload.scp;
    const scopes = Array.isArray(rawScopes)
      ? rawScopes.map(String)
      : typeof rawScopes === 'string'
        ? rawScopes.split(' ').filter(Boolean)
        : [];

    return {
      characterId: Number(match[1]),
      characterName: String(payload.name ?? ''),
      scopes,
    };
  }

  /**
   * El endpoint de token no manda CORS para WebViews, así que se usa
   * CapacitorHttp (HTTP nativo). `data` va como objeto: el plugin lo codifica
   * como application/x-www-form-urlencoded.
   */
  private async postToken(params: Record<string, string>): Promise<EveTokenSet> {
    let response;
    try {
      response = await CapacitorHttp.post({
        url: TOKEN_URL,
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        data: params,
      });
    } catch (error) {
      throw new EveSsoError(
        `No se pudo contactar a EVE SSO: ${error instanceof Error ? error.message : String(error)}`,
        0,
        'network_error',
      );
    }

    const data = typeof response.data === 'string' ? safeJson(response.data) : response.data;
    if (response.status < 200 || response.status >= 300 || !data?.access_token) {
      throw new EveSsoError(
        String(data?.error_description ?? data?.error ?? `EVE SSO respondió HTTP ${response.status}`),
        response.status,
        data?.error,
      );
    }

    const expiresIn = Number(data.expires_in ?? 0);
    return {
      accessToken: String(data.access_token),
      refreshToken: data.refresh_token ? String(data.refresh_token) : null,
      expiresAt: new Date(Date.now() + expiresIn * 1000).toISOString(),
      scopes: this.decodeIdentity(String(data.access_token)).scopes,
    };
  }
}

function safeJson(raw: string): any {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function decodeJwtPayload(token: string): any {
  const segment = token.split('.')[1];
  if (!segment) {
    throw new EveSsoError('Access token de EVE con formato inválido.', 0, 'invalid_token');
  }

  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return JSON.parse(atob(padded));
}
