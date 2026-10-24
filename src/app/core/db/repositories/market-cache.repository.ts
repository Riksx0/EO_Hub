import { Injectable } from '@angular/core';
import { SqliteService } from '../sqlite.service';

export interface MarketCacheRecord {
  type_id: number;
  region_id: number;
  sell_min: number | null;
  buy_max: number | null;
  sell_volume: number | null;
  buy_volume: number | null;
  fetched_at: string;
  expires_at: string;
}

export interface PriceHistoryRecord {
  type_id: number;
  region_id: number;
  date: string;
  average: number | null;
  highest: number | null;
  lowest: number | null;
  volume: number | null;
  order_count: number | null;
  fetched_at: string;
}

/**
 * Caché de mercado e historial. Las fechas son ISO 8601 UTC, así que se pueden
 * comparar como texto. La capa de mercado (Fase 3) decide los TTL.
 */
@Injectable({
  providedIn: 'root',
})
export class MarketCacheRepository {
  constructor(private readonly db: SqliteService) {}

  async get(typeId: number, regionId: number): Promise<MarketCacheRecord | null> {
    const rows = await this.db.query<MarketCacheRecord>(
      `SELECT * FROM market_cache WHERE type_id = ? AND region_id = ?`,
      [typeId, regionId],
    );
    return rows[0] ?? null;
  }

  /** Igual que `get`, pero devuelve `null` si el registro ya venció. */
  async getFresh(typeId: number, regionId: number, now = new Date()): Promise<MarketCacheRecord | null> {
    const row = await this.get(typeId, regionId);
    if (!row) {
      return null;
    }
    return row.expires_at > now.toISOString() ? row : null;
  }

  async put(record: MarketCacheRecord): Promise<void> {
    await this.db.run(
      `INSERT OR REPLACE INTO market_cache
         (type_id, region_id, sell_min, buy_max, sell_volume, buy_volume, fetched_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        record.type_id,
        record.region_id,
        record.sell_min,
        record.buy_max,
        record.sell_volume,
        record.buy_volume,
        record.fetched_at,
        record.expires_at,
      ],
    );
  }

  async deleteExpired(now = new Date()): Promise<void> {
    await this.db.run(`DELETE FROM market_cache WHERE expires_at <= ?`, [now.toISOString()]);
  }

  /** Inserta/actualiza un lote de historial en una transacción. */
  async putHistory(records: PriceHistoryRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    await this.db.transaction(async (db) => {
      for (const record of records) {
        await db.run(
          `INSERT OR REPLACE INTO price_history
             (type_id, region_id, date, average, highest, lowest, volume, order_count, fetched_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            record.type_id,
            record.region_id,
            record.date,
            record.average,
            record.highest,
            record.lowest,
            record.volume,
            record.order_count,
            record.fetched_at,
          ],
        );
      }
    });
  }

  /** Últimos `days` puntos, en orden cronológico ascendente (listo para graficar). */
  async listHistory(typeId: number, regionId: number, days = 30): Promise<PriceHistoryRecord[]> {
    const rows = await this.db.query<PriceHistoryRecord>(
      `SELECT * FROM price_history
        WHERE type_id = ? AND region_id = ?
        ORDER BY date DESC
        LIMIT ?`,
      [typeId, regionId, days],
    );
    return rows.reverse();
  }
}
