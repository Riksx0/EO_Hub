import { Injectable } from '@angular/core';
import { SqliteService } from '../sqlite.service';

/**
 * Pares clave/valor de la app (región por defecto, estación, tema, personaje activo…).
 * Para secretos usar SecureStorage, nunca esta tabla.
 */
@Injectable({
  providedIn: 'root',
})
export class SettingsRepository {
  constructor(private readonly db: SqliteService) {}

  async get(key: string): Promise<string | null> {
    const rows = await this.db.query<{ value: string }>(`SELECT value FROM settings WHERE key = ?`, [key]);
    return rows[0]?.value ?? null;
  }

  async getAll(): Promise<Record<string, string>> {
    const rows = await this.db.query<{ key: string; value: string }>(`SELECT key, value FROM settings`);
    return Object.fromEntries(rows.map((row) => [row.key, row.value]));
  }

  async set(key: string, value: string): Promise<void> {
    await this.db.run(`INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)`, [key, value]);
  }

  async remove(key: string): Promise<void> {
    await this.db.run(`DELETE FROM settings WHERE key = ?`, [key]);
  }
}
