import { Injectable } from '@angular/core';
import { SqliteService } from '../sqlite.service';

export interface MarketOrderRecord {
  order_id: number;
  type_id: number;
  region_id: number;
  price: number;
  volume_remain: number;
  volume_total: number | null;
  location_id: number;
  location_name: string;
  issued: string | null;
  expires_at: string | null;
  fetched_at: string;
}

export interface MarketBookMetaRecord {
  type_id: number;
  region_id: number;
  total_count: number;
  total_volume: number;
  fetched_at: string;
  expires_at: string;
}

export interface MarketLocationRecord {
  location_id: number;
  name: string;
  fetched_at: string;
}

/**
 * Libro de órdenes de venta (Fase 3, detalle de Mercado).
 *
 * Solo se guardan las órdenes más baratas de la región (el resto se resume en
 * `market_book_meta.total_count/total_volume`). Los nombres de estación salen de
 * `/universe/names/` y se cachean para no volver a pedirlos.
 */
@Injectable({
  providedIn: 'root',
})
export class MarketOrderRepository {
  constructor(private readonly db: SqliteService) {}

  async getBookMeta(typeId: number, regionId: number): Promise<MarketBookMetaRecord | null> {
    const rows = await this.db.query<MarketBookMetaRecord>(
      `SELECT * FROM market_book_meta WHERE type_id = ? AND region_id = ?`,
      [typeId, regionId],
    );
    return rows[0] ?? null;
  }

  /** Igual que `getBookMeta`, pero devuelve `null` si el libro ya venció. */
  async getFreshBookMeta(
    typeId: number,
    regionId: number,
    now = new Date(),
  ): Promise<MarketBookMetaRecord | null> {
    const meta = await this.getBookMeta(typeId, regionId);
    if (!meta) {
      return null;
    }
    return meta.expires_at > now.toISOString() ? meta : null;
  }

  /** Órdenes guardadas, de más barata a más cara. */
  async listOrders(typeId: number, regionId: number, limit: number): Promise<MarketOrderRecord[]> {
    return this.db.query<MarketOrderRecord>(
      `SELECT * FROM market_orders
        WHERE type_id = ? AND region_id = ?
        ORDER BY price ASC, volume_remain DESC
        LIMIT ?`,
      [typeId, regionId, limit],
    );
  }

  /** Reemplaza el libro completo de un tipo en una sola transacción. */
  async replaceBook(
    meta: MarketBookMetaRecord,
    orders: MarketOrderRecord[],
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run(`DELETE FROM market_orders WHERE type_id = ? AND region_id = ?`, [
        meta.type_id,
        meta.region_id,
      ]);

      for (const order of orders) {
        await tx.run(
          `INSERT OR REPLACE INTO market_orders
             (order_id, type_id, region_id, price, volume_remain, volume_total,
              location_id, location_name, issued, expires_at, fetched_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            order.order_id,
            order.type_id,
            order.region_id,
            order.price,
            order.volume_remain,
            order.volume_total,
            order.location_id,
            order.location_name,
            order.issued,
            order.expires_at,
            order.fetched_at,
          ],
        );
      }

      await tx.run(
        `INSERT OR REPLACE INTO market_book_meta
           (type_id, region_id, total_count, total_volume, fetched_at, expires_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          meta.type_id,
          meta.region_id,
          meta.total_count,
          meta.total_volume,
          meta.fetched_at,
          meta.expires_at,
        ],
      );
    });
  }

  /** Nombres ya guardados para esos ids (se ignoran los que falten). */
  async listLocations(ids: number[]): Promise<MarketLocationRecord[]> {
    if (ids.length === 0) {
      return [];
    }
    const placeholders = ids.map(() => '?').join(', ');
    return this.db.query<MarketLocationRecord>(
      `SELECT * FROM market_locations WHERE location_id IN (${placeholders})`,
      ids,
    );
  }

  /** Guarda/actualiza nombres de estación en una transacción. */
  async putLocations(records: MarketLocationRecord[]): Promise<void> {
    if (records.length === 0) {
      return;
    }
    await this.db.transaction(async (tx) => {
      for (const record of records) {
        await tx.run(
          `INSERT OR REPLACE INTO market_locations (location_id, name, fetched_at)
           VALUES (?, ?, ?)`,
          [record.location_id, record.name, record.fetched_at],
        );
      }
    });
  }
}
