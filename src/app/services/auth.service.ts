import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { firstValueFrom, forkJoin, Observable, of } from 'rxjs';
import { catchError, map, switchMap } from 'rxjs/operators';
import { Browser } from '@capacitor/browser';
import { UserProfile } from '../models/eve-market.model';
import { environment } from '../../environments/environment';
import { UserRepository } from '../core/db/repositories/user.repository';
import { CharacterRepository, CharacterRecord } from '../core/db/repositories/character.repository';
import { SettingsRepository } from '../core/db/repositories/settings.repository';
import { TokenStoreService } from '../core/auth/token-store.service';
import { EveSsoError, EveSsoService, EveTokenSet } from '../core/auth/eve-sso.service';
import { createPkcePair } from '../core/auth/pkce';
import { SqliteService } from '../core/db/sqlite.service';
import { EveMarketService } from './eve-market.service';

const ACTIVE_CHARACTER_KEY = 'active_character_id';
const PROFILE_CACHE_KEY = 'active_profile';
const LOGIN_TIMEOUT_MS = 5 * 60 * 1000;
const TOKEN_MARGIN_MS = 60 * 1000;

export interface LoginResult {
  success: boolean;
  user?: UserProfile;
  /** `true` cuando se vinculó un personaje extra a la sesión ya abierta. */
  linkedCharacter?: boolean;
  message?: string;
}

interface PendingLogin {
  state: string;
  verifier: string;
  resolve: (result: LoginResult) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Autenticación SSO-only con EVE (PKCE). No hay cuentas locales ni contraseñas.
 *
 * - La sesión se restaura desde SQLite (`active_character_id` + refresh token en SecureStorage).
 * - `loginWithEve()` sirve tanto para entrar como para vincular un alt.
 * - El access token vive solo en memoria; el refresh token, en SecureStorage.
 */
@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private user: UserProfile | null = null;
  private userId: number | null = null;
  private activeCharacterId: number | null = null;
  private pendingLogin: PendingLogin | null = null;
  private restorePromise: Promise<boolean> | null = null;
  private readonly accessTokens = new Map<number, { token: string; expiresAt: number }>();

  constructor(
    private http: HttpClient,
    private router: Router,
    private marketService: EveMarketService,
    private users: UserRepository,
    private characters: CharacterRepository,
    private settings: SettingsRepository,
    private tokens: TokenStoreService,
    private sso: EveSsoService,
    private db: SqliteService,
  ) {}

  // ─────────────────────────────────────────────────────────────────────────────
  // SESIÓN
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Recupera la sesión guardada (sin red). Si no hay refresh token, devuelve `false`.
   * El refresh real se hace en segundo plano para no bloquear el arranque.
   */
  restoreSession(): Promise<boolean> {
    if (this.user) {
      return Promise.resolve(true);
    }
    if (!this.restorePromise) {
      this.restorePromise = this.doRestoreSession().finally(() => {
        this.restorePromise = null;
      });
    }
    return this.restorePromise;
  }

  private async doRestoreSession(): Promise<boolean> {
    const rawId = await this.settings.get(ACTIVE_CHARACTER_KEY);
    const characterId = rawId ? Number(rawId) : Number.NaN;
    if (!Number.isFinite(characterId)) {
      return false;
    }

    const character = await this.characters.findById(characterId);
    if (!character) {
      return false;
    }

    const refreshToken = await this.tokens.getRefreshToken(characterId);
    if (!refreshToken) {
      return false;
    }

    const userRow = await this.users.findById(character.user_id);
    if (!userRow) {
      return false;
    }

    const cachedProfile = await this.settings.get(PROFILE_CACHE_KEY);
    this.user = cachedProfile ? (JSON.parse(cachedProfile) as UserProfile) : this.buildProfile(character);
    this.userId = userRow.id;
    this.activeCharacterId = characterId;

    await this.marketService.loadUserData(userRow.username);
    void this.refreshActiveToken();
    return true;
  }

  isLoggedIn(): boolean {
    return this.user !== null;
  }

  getUser(): UserProfile | null {
    return this.user;
  }

  getActiveCharacterId(): number | null {
    return this.activeCharacterId;
  }

  /** Guarda en SQLite los datos de perfil que la UI haya completado. */
  updateProfile(patch: Partial<UserProfile>): void {
    if (!this.user) {
      return;
    }
    this.user = { ...this.user, ...patch };
    void this.settings.set(PROFILE_CACHE_KEY, JSON.stringify(this.user));
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // LOGIN / VINCULACIÓN (PKCE)
  // ─────────────────────────────────────────────────────────────────────────────

  /**
   * Abre el login oficial de EVE. Resuelve cuando vuelve el deep link
   * (`eveauth-riksx-eohub://callback`), lo procesa `handleCallbackUrl()`.
   * Si ya hay sesión, vincula el personaje a la cuenta actual.
   */
  async loginWithEve(): Promise<LoginResult> {
    if (this.pendingLogin) {
      return { success: false, message: 'Ya hay un login en curso. Termina ese flujo primero.' };
    }

    const pkce = await createPkcePair();
    const url = this.sso.buildAuthorizeUrl(
      pkce,
      environment.eve.clientId,
      environment.eve.callbackUrl,
      environment.eve.scopes,
    );

    const result = new Promise<LoginResult>((resolve) => {
      const timer = setTimeout(() => {
        this.finishPendingLogin({ success: false, message: 'El login con EVE tardó demasiado. Probá de nuevo.' });
      }, LOGIN_TIMEOUT_MS);
      this.pendingLogin = { state: pkce.state, verifier: pkce.verifier, resolve, timer };
    });

    try {
      await Browser.open({ url });
    } catch (error) {
      this.finishPendingLogin({
        success: false,
        message: `No se pudo abrir el navegador: ${error instanceof Error ? error.message : String(error)}`,
      });
    }

    return result;
  }

  /** Lo llama `AppComponent` desde `appUrlOpen` / `getLaunchUrl`. */
  async handleCallbackUrl(url: string): Promise<void> {
    if (!this.pendingLogin) {
      // La app se reinició en medio del flujo: sin el verifier en memoria no se puede canjear.
      return;
    }

    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      return;
    }
    if (parsed.protocol !== 'eveauth-riksx-eohub:') {
      return;
    }

    const error = parsed.searchParams.get('error');
    if (error) {
      this.finishPendingLogin({ success: false, message: parsed.searchParams.get('error_description') ?? error });
      return;
    }

    const code = parsed.searchParams.get('code');
    const state = parsed.searchParams.get('state');
    const pending = this.pendingLogin;
    if (!code || !state || state !== pending.state) {
      this.finishPendingLogin({ success: false, message: 'Respuesta de EVE inválida (state no coincide).' });
      return;
    }

    try {
      const tokenSet = await this.sso.exchangeCode(code, pending.verifier, environment.eve.clientId);
      const identity = this.sso.decodeIdentity(tokenSet.accessToken);
      const result = await this.persistLogin(identity.characterId, identity.characterName, tokenSet);
      this.finishPendingLogin(result);
    } catch (error) {
      const message = error instanceof EveSsoError ? error.message : 'No se pudo completar el login con EVE.';
      this.finishPendingLogin({ success: false, message });
    }
  }

  private finishPendingLogin(result: LoginResult): void {
    const pending = this.pendingLogin;
    if (!pending) {
      return;
    }
    clearTimeout(pending.timer);
    this.pendingLogin = null;
    void Browser.close().catch(() => undefined);
    pending.resolve(result);
  }

  private async persistLogin(characterId: number, characterName: string, tokenSet: EveTokenSet): Promise<LoginResult> {
    const linking = this.user !== null;
    const name = characterName || `Character ${characterId}`;
    const existing = await this.characters.findById(characterId);

    const userId = linking && this.userId !== null ? this.userId : await this.users.ensure(name);
    const hasOtherCharacters = (await this.characters.listByUser(userId)).length > 0;

    await this.characters.save({
      characterId,
      userId,
      characterName: name,
      accountLabel: existing?.account_label ?? (hasOtherCharacters ? 'Alt' : 'Main'),
      scopes: tokenSet.scopes.join(' '),
      tokenExpiresAt: tokenSet.expiresAt,
    });

    if (tokenSet.refreshToken) {
      await this.tokens.saveRefreshToken(characterId, tokenSet.refreshToken);
    }
    this.cacheAccessToken(characterId, tokenSet);

    if (linking) {
      return { success: true, user: this.user ?? undefined, linkedCharacter: true, message: `${name} vinculado.` };
    }

    await this.characters.setMain(userId, characterId);
    const profile = await this.buildProfileFromEsi(characterId, name);
    this.user = profile;
    this.userId = userId;
    this.activeCharacterId = characterId;
    await this.settings.set(ACTIVE_CHARACTER_KEY, String(characterId));
    await this.settings.set(PROFILE_CACHE_KEY, JSON.stringify(profile));
    await this.marketService.loadUserData(profile.username);

    return { success: true, user: profile, message: `Bienvenido, ${name}.` };
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // TOKENS
  // ─────────────────────────────────────────────────────────────────────────────

  /** Access token vigente del personaje (refresca si hace falta). */
  async getAccessToken(characterId = this.activeCharacterId): Promise<string | null> {
    if (characterId === null) {
      return null;
    }

    const cached = this.accessTokens.get(characterId);
    if (cached && cached.expiresAt - TOKEN_MARGIN_MS > Date.now()) {
      return cached.token;
    }

    const tokenSet = await this.refreshCharacterToken(characterId);
    return tokenSet?.accessToken ?? null;
  }

  private async refreshActiveToken(): Promise<void> {
    if (this.activeCharacterId !== null) {
      await this.refreshCharacterToken(this.activeCharacterId);
    }
  }

  private async refreshCharacterToken(characterId: number): Promise<EveTokenSet | null> {
    const refreshToken = await this.tokens.getRefreshToken(characterId);
    if (!refreshToken) {
      return null;
    }

    try {
      const tokenSet = await this.sso.refresh(refreshToken, environment.eve.clientId);
      if (tokenSet.refreshToken) {
        await this.tokens.saveRefreshToken(characterId, tokenSet.refreshToken);
      }
      await this.characters.updateTokenExpiry(characterId, tokenSet.expiresAt);
      this.cacheAccessToken(characterId, tokenSet);
      return tokenSet;
    } catch (error) {
      if (error instanceof EveSsoError && error.status >= 400 && error.status < 500) {
        // Refresh token revocado/vencido: hay que volver a pasar por SSO.
        await this.tokens.deleteRefreshToken(characterId);
      }
      return null;
    }
  }

  private cacheAccessToken(characterId: number, tokenSet: EveTokenSet): void {
    this.accessTokens.set(characterId, {
      token: tokenSet.accessToken,
      expiresAt: new Date(tokenSet.expiresAt).getTime(),
    });
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // PERSONAJES
  // ─────────────────────────────────────────────────────────────────────────────

  listCharacters(): Promise<CharacterRecord[]> {
    return this.userId === null ? Promise.resolve([]) : this.characters.listByUser(this.userId);
  }

  async removeCharacter(characterId: number): Promise<void> {
    await this.tokens.deleteRefreshToken(characterId);
    await this.characters.remove(characterId);
    this.accessTokens.delete(characterId);

    if (this.activeCharacterId === characterId) {
      this.activeCharacterId = null;
      await this.settings.remove(ACTIVE_CHARACTER_KEY);
      await this.logout();
    }
  }

  async updateCharacterLabel(characterId: number, label: string): Promise<void> {
    await this.characters.updateLabel(characterId, label);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // LOGOUT / BORRADO TOTAL
  // ─────────────────────────────────────────────────────────────────────────────

  /** Logout explícito: borra los refresh tokens para que la próxima entrada pida SSO. */
  async logout(): Promise<void> {
    if (this.userId !== null) {
      const characters = await this.characters.listByUser(this.userId);
      for (const character of characters) {
        await this.tokens.deleteRefreshToken(character.character_id);
      }
    }

    this.accessTokens.clear();
    this.user = null;
    this.userId = null;
    this.activeCharacterId = null;
    await this.settings.remove(ACTIVE_CHARACTER_KEY);
    await this.settings.remove(PROFILE_CACHE_KEY);
    this.marketService.clearUserData();
    await this.router.navigate(['/login']);
  }

  /** Requisito de Play Store: borra DB local + SecureStorage. */
  async deleteAllData(): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const table of [
        'favorites',
        'analyzer_items',
        'characters',
        'users',
        'market_cache',
        'price_history',
        'settings',
      ]) {
        await tx.run(`DELETE FROM ${table}`);
      }
    });

    await this.tokens.clearAll();
    this.accessTokens.clear();
    this.user = null;
    this.userId = null;
    this.activeCharacterId = null;
    this.marketService.clearUserData();
    await this.router.navigate(['/login']);
  }

  // ─────────────────────────────────────────────────────────────────────────────
  // ESI PÚBLICO (perfil)
  // ─────────────────────────────────────────────────────────────────────────────

  /** Obtiene datos de Corporación, Alianza y Security Status desde la API de ESI */
  fetchCharacterDetails(characterId: number): Observable<{
    corporation?: string;
    corporationId?: number;
    corporationLogoUrl?: string;
    alliance?: string;
    allianceId?: number;
    allianceLogoUrl?: string;
    securityStatus?: number;
  }> {
    return this.http.get<any>(`https://esi.evetech.net/latest/characters/${characterId}/?datasource=tranquility`).pipe(
      switchMap((charInfo) => {
        const secStatus =
          charInfo.security_status !== undefined ? Number(charInfo.security_status.toFixed(1)) : undefined;
        const corpId = charInfo.corporation_id;
        const allianceId = charInfo.alliance_id;

        const corp$ = corpId
          ? this.http
              .get<any>(`https://esi.evetech.net/latest/corporations/${corpId}/?datasource=tranquility`)
              .pipe(
                map((c) => ({ name: c.name as string, id: corpId })),
                catchError(() => of(undefined)),
              )
          : of(undefined);

        const alliance$ = allianceId
          ? this.http
              .get<any>(`https://esi.evetech.net/latest/alliances/${allianceId}/?datasource=tranquility`)
              .pipe(
                map((a) => ({ name: a.name as string, id: allianceId })),
                catchError(() => of(undefined)),
              )
          : of(undefined);

        return forkJoin([corp$, alliance$]).pipe(
          map(([corp, alliance]) => ({
            securityStatus: secStatus,
            corporation: corp?.name,
            corporationId: corp?.id,
            corporationLogoUrl: corp?.id
              ? `https://wsrv.nl/?url=images.evetech.net/corporations/${corp.id}/logo&w=64&h=64`
              : undefined,
            alliance: alliance?.name,
            allianceId: alliance?.id,
            allianceLogoUrl: alliance?.id
              ? `https://wsrv.nl/?url=images.evetech.net/alliances/${alliance.id}/logo&w=64&h=64`
              : undefined,
          })),
        );
      }),
      catchError(() => of({})),
    );
  }

  private async buildProfileFromEsi(characterId: number, characterName: string): Promise<UserProfile> {
    const details = await firstValueFrom(this.fetchCharacterDetails(characterId));
    return {
      username: characterName,
      characterId,
      portraitUrl: this.buildPortraitUrl(characterId, characterName),
      ...details,
    };
  }

  private buildProfile(character: CharacterRecord): UserProfile {
    return {
      username: character.character_name,
      characterId: character.character_id,
      portraitUrl: this.buildPortraitUrl(character.character_id, character.character_name),
    };
  }

  /** Construye la URL del portrait usando el proxy Cloudflare (wsrv.nl) */
  private buildPortraitUrl(characterId?: number, username?: string): string {
    if (characterId && characterId > 10000) {
      return `https://wsrv.nl/?url=images.evetech.net/characters/${characterId}/portrait&w=256&h=256`;
    }
    return `https://ui-avatars.com/api/?name=${encodeURIComponent(username || 'Pilot')}&background=0284c7&color=ffffff&size=256&bold=true`;
  }
}
