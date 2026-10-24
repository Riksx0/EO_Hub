import { Injectable } from '@angular/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';

/**
 * Refresh tokens de EVE en el almacenamiento seguro del dispositivo
 * (Keystore/Keychain). Nunca tocan SQLite ni el repo.
 *
 * Key por personaje: `eve_refresh_<character_id>`.
 */
@Injectable({
  providedIn: 'root',
})
export class TokenStoreService {
  private readonly prefix = 'eve_refresh_';

  async saveRefreshToken(characterId: number, refreshToken: string): Promise<void> {
    await SecureStorage.set(this.key(characterId), refreshToken, false);
  }

  async getRefreshToken(characterId: number): Promise<string | null> {
    const value = await SecureStorage.get(this.key(characterId), false);
    return typeof value === 'string' && value.length > 0 ? value : null;
  }

  /** Devuelve `true` si había un token guardado. */
  async deleteRefreshToken(characterId: number): Promise<boolean> {
    return SecureStorage.remove(this.key(characterId));
  }

  /** Borra todos los secretos de la app (logout total / "borrar mis datos"). */
  async clearAll(): Promise<void> {
    await SecureStorage.clear();
  }

  private key(characterId: number): string {
    return `${this.prefix}${characterId}`;
  }
}
