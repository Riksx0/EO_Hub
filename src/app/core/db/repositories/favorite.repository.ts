import { Injectable } from '@angular/core';
import { SqliteService } from '../sqlite.service';

/**
 * Favoritos por usuario. Solo se guarda `type_id`; el nombre/ícono se resuelve
 * contra el catálogo (hasta la Fase 3, hasta que el SDE viva en SQLite).
 */
@Injectable({
  providedIn: 'root',
})
export class FavoriteRepository {
  constructor(private readonly db: SqliteService) {}

  /** Type ids en el orden en que el usuario los agregó (el orden se puede reordenar luego). */
  async listTypeIds(userId: number): Promise<number[]> {
    const rows = await this.db.query<{ type_id: number }>(
      `SELECT type_id FROM favorites WHERE user_id = ? ORDER BY sort_order ASC, created_at ASC`,
      [userId],
    );
    return rows.map((row) => row.type_id);
  }

  async has(userId: number, typeId: number): Promise<boolean> {
    const rows = await this.db.query<{ one: number }>(
      `SELECT 1 AS one FROM favorites WHERE user_id = ? AND type_id = ? LIMIT 1`,
      [userId, typeId],
    );
    return rows.length > 0;
  }

  /** Deja la lista exactamente como `typeIds`, en una sola transacción. */
  async replaceAll(userId: number, typeIds: number[]): Promise<void> {
    await this.db.transaction(async (db) => {
      await db.run(`DELETE FROM favorites WHERE user_id = ?`, [userId]);
      for (let index = 0; index < typeIds.length; index++) {
        await db.run(`INSERT INTO favorites (user_id, type_id, sort_order) VALUES (?, ?, ?)`, [
          userId,
          typeIds[index],
          index,
        ]);
      }
    });
  }
}
