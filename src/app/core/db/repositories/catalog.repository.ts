import { Injectable } from '@angular/core';
import { SqliteService } from '../sqlite.service';

/** Fila de `types` con los nombres de grupo/categoría resueltos por JOIN. */
export interface CatalogTypeRow {
  type_id: number;
  name: string;
  group_id: number | null;
  category_id: number | null;
  group_name: string | null;
  category_name: string | null;
}

export interface CatalogCategoryRow {
  category_id: number;
  name: string;
}

export interface CatalogGroupRow {
  group_id: number;
  category_id: number | null;
  name: string;
}

/** Consultas del catálogo del SDE (solo lectura, salvo `recent_searches`). */
@Injectable({
  providedIn: 'root',
})
export class CatalogRepository {
  constructor(private db: SqliteService) {}

  getMeta(key: string): Promise<string | null> {
    return this.db
      .query<{ value: string }>(`SELECT value FROM sde_meta WHERE key = ?`, [key])
      .then((rows) => rows[0]?.value ?? null);
  }

  async setMeta(key: string, value: string): Promise<void> {
    await this.db.run(`INSERT OR REPLACE INTO sde_meta (key, value) VALUES (?, ?)`, [key, value]);
  }

  async countTypes(): Promise<number> {
    const rows = await this.db.query<{ total: number }>(`SELECT COUNT(*) AS total FROM types`);
    return Number(rows[0]?.total ?? 0);
  }

  /**
   * Búsqueda por nombre. `LIKE '%q%'` sobre 20k filas es barato y evita el caso
   * "prefijo sin resultados"; el orden prioriza exacto > prefijo > contiene.
   */
  search(query: string, limit = 50): Promise<CatalogTypeRow[]> {
    const q = query.trim().toLowerCase();
    if (!q) {
      return Promise.resolve([]);
    }

    return this.db.query<CatalogTypeRow>(
      `SELECT t.type_id, t.name, t.group_id, t.category_id,
              g.name AS group_name, c.name AS category_name
         FROM types t
         LEFT JOIN groups g     ON g.group_id = t.group_id
         LEFT JOIN categories c ON c.category_id = t.category_id
        WHERE t.name_lower LIKE ?
        ORDER BY CASE WHEN t.name_lower = ?  THEN 0
                      WHEN t.name_lower LIKE ? THEN 1
                      ELSE 2 END,
                 length(t.name), t.name
        LIMIT ?`,
      [`%${q}%`, q, `${q}%`, limit],
    );
  }

  async findById(typeId: number): Promise<CatalogTypeRow | null> {
    const rows = await this.findByIds([typeId]);
    return rows[0] ?? null;
  }

  /** Trae los tipos pedidos en bloques (el límite de parámetros de SQLite es 999 en Android viejos). */
  async findByIds(typeIds: number[]): Promise<CatalogTypeRow[]> {
    if (typeIds.length === 0) {
      return [];
    }

    const rows: CatalogTypeRow[] = [];
    for (let i = 0; i < typeIds.length; i += 400) {
      const chunk = typeIds.slice(i, i + 400);
      const placeholders = chunk.map(() => '?').join(',');
      const part = await this.db.query<CatalogTypeRow>(
        `SELECT t.type_id, t.name, t.group_id, t.category_id,
                g.name AS group_name, c.name AS category_name
           FROM types t
           LEFT JOIN groups g     ON g.group_id = t.group_id
           LEFT JOIN categories c ON c.category_id = t.category_id
          WHERE t.type_id IN (${placeholders})`,
        chunk,
      );
      rows.push(...part);
    }
    return rows;
  }

  listCategories(): Promise<CatalogCategoryRow[]> {
    return this.db.query<CatalogCategoryRow>(
      `SELECT category_id, name FROM categories ORDER BY name`,
    );
  }

  listGroups(): Promise<CatalogGroupRow[]> {
    return this.db.query<CatalogGroupRow>(
      `SELECT group_id, category_id, name FROM groups ORDER BY name`,
    );
  }

  listTypesByGroup(groupId: number, limit = 200): Promise<CatalogTypeRow[]> {
    return this.db.query<CatalogTypeRow>(
      `SELECT t.type_id, t.name, t.group_id, t.category_id,
              g.name AS group_name, c.name AS category_name
         FROM types t
         LEFT JOIN groups g     ON g.group_id = t.group_id
         LEFT JOIN categories c ON c.category_id = t.category_id
        WHERE t.group_id = ?
        ORDER BY t.name
        LIMIT ?`,
      [groupId, limit],
    );
  }

  async addRecentSearch(query: string): Promise<void> {
    const q = query.trim();
    if (q.length < 2) {
      return;
    }
    await this.db.run(
      `INSERT OR REPLACE INTO recent_searches (query, searched_at) VALUES (?, datetime('now'))`,
      [q],
    );
    await this.db.run(
      `DELETE FROM recent_searches
        WHERE query NOT IN (SELECT query FROM recent_searches ORDER BY searched_at DESC LIMIT 20)`,
    );
  }

  listRecentSearches(limit = 8): Promise<string[]> {
    return this.db
      .query<{ query: string }>(
        `SELECT query FROM recent_searches ORDER BY searched_at DESC LIMIT ?`,
        [limit],
      )
      .then((rows) => rows.map((row) => row.query));
  }
}
