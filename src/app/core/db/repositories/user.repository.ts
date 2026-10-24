import { Injectable } from '@angular/core';
import { SqliteService } from '../sqlite.service';

export interface UserRecord {
  id: number;
  username: string;
  created_at: string;
  last_login_at: string | null;
}

/**
 * Usuarios locales. Con SSO-only el username es el nombre del personaje principal.
 * Los favoritos y el analyzer cuelgan de `users.id`.
 */
@Injectable({
  providedIn: 'root',
})
export class UserRepository {
  constructor(private readonly db: SqliteService) {}

  /** Devuelve el id del usuario; lo crea la primera vez y actualiza `last_login_at`. */
  async ensure(username: string): Promise<number> {
    const name = username.trim();
    const existing = await this.db.query<{ id: number }>(
      `SELECT id FROM users WHERE username = ? COLLATE NOCASE`,
      [name],
    );

    if (existing.length > 0) {
      await this.db.run(`UPDATE users SET last_login_at = datetime('now') WHERE id = ?`, [existing[0].id]);
      return existing[0].id;
    }

    const inserted = await this.db.run(`INSERT INTO users (username, last_login_at) VALUES (?, datetime('now'))`, [
      name,
    ]);
    const id = inserted.changes?.lastId;
    if (!id) {
      throw new Error(`[db] no se pudo crear el usuario "${name}"`);
    }
    return id;
  }

  async findById(id: number): Promise<UserRecord | null> {
    const rows = await this.db.query<UserRecord>(`SELECT * FROM users WHERE id = ?`, [id]);
    return rows[0] ?? null;
  }

  async findByUsername(username: string): Promise<UserRecord | null> {
    const rows = await this.db.query<UserRecord>(`SELECT * FROM users WHERE username = ? COLLATE NOCASE`, [username]);
    return rows[0] ?? null;
  }
}
