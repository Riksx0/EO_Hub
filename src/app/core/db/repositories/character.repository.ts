import { Injectable } from '@angular/core';
import { SqliteService } from '../sqlite.service';

export interface CharacterRecord {
  character_id: number;
  user_id: number;
  character_name: string;
  account_label: string;
  scopes: string;
  token_expires_at: string;
  is_main: number;
  created_at: string;
  updated_at: string;
}

export interface CharacterInput {
  characterId: number;
  userId: number;
  characterName: string;
  accountLabel?: string;
  scopes?: string;
  tokenExpiresAt: string;
}

/**
 * Personajes vinculados por SSO. El refresh token NO vive acá:
 * va en SecureStorage (ver `TokenStoreService`).
 */
@Injectable({
  providedIn: 'root',
})
export class CharacterRepository {
  constructor(private readonly db: SqliteService) {}

  async listByUser(userId: number): Promise<CharacterRecord[]> {
    return this.db.query<CharacterRecord>(
      `SELECT * FROM characters WHERE user_id = ? ORDER BY is_main DESC, created_at ASC`,
      [userId],
    );
  }

  async findById(characterId: number): Promise<CharacterRecord | null> {
    const rows = await this.db.query<CharacterRecord>(`SELECT * FROM characters WHERE character_id = ?`, [
      characterId,
    ]);
    return rows[0] ?? null;
  }

  /** Alta o actualización (sin tocar `is_main`, que se maneja con `setMain`). */
  async save(input: CharacterInput): Promise<void> {
    const existing = await this.findById(input.characterId);
    const label = input.accountLabel ?? 'Alt';
    const scopes = input.scopes ?? '';

    if (existing) {
      await this.db.run(
        `UPDATE characters
            SET user_id = ?, character_name = ?, account_label = ?, scopes = ?,
                token_expires_at = ?, updated_at = datetime('now')
          WHERE character_id = ?`,
        [input.userId, input.characterName, label, scopes, input.tokenExpiresAt, input.characterId],
      );
      return;
    }

    await this.db.run(
      `INSERT INTO characters
         (character_id, user_id, character_name, account_label, scopes, token_expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [input.characterId, input.userId, input.characterName, label, scopes, input.tokenExpiresAt],
    );
  }

  async updateLabel(characterId: number, label: string): Promise<void> {
    await this.db.run(
      `UPDATE characters SET account_label = ?, updated_at = datetime('now') WHERE character_id = ?`,
      [label, characterId],
    );
  }

  async updateTokenExpiry(characterId: number, tokenExpiresAt: string): Promise<void> {
    await this.db.run(
      `UPDATE characters SET token_expires_at = ?, updated_at = datetime('now') WHERE character_id = ?`,
      [tokenExpiresAt, characterId],
    );
  }

  /** Marca un personaje como principal y desmarca el resto del mismo usuario. */
  async setMain(userId: number, characterId: number): Promise<void> {
    await this.db.transaction(async (db) => {
      await db.run(`UPDATE characters SET is_main = 0, updated_at = datetime('now') WHERE user_id = ?`, [userId]);
      await db.run(
        `UPDATE characters SET is_main = 1, updated_at = datetime('now') WHERE user_id = ? AND character_id = ?`,
        [userId, characterId],
      );
    });
  }

  async remove(characterId: number): Promise<void> {
    await this.db.run(`DELETE FROM characters WHERE character_id = ?`, [characterId]);
  }
}
