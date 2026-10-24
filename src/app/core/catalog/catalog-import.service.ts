import { Injectable } from '@angular/core';
import { SqliteService, SqliteTransaction } from '../db/sqlite.service';
import { CatalogRepository } from '../db/repositories/catalog.repository';

const MANIFEST_URL = 'assets/catalog/manifest.json';
const DATA_URL = 'assets/catalog/catalog.jsonl';

/** Filas por sentencia INSERT. 300 × 8 columnas = 2400 parámetros (bajo el límite de SQLite). */
const CHUNK = 300;

export interface CatalogManifest {
  build: number;
  release: string;
  generatedAt: string;
  counts: {
    types: number;
    groups: number;
    categories: number;
    marketGroups: number;
  };
}

export type CatalogProgress = (percent: number, label: string) => void;

type CatalogRecord =
  | { k: 'c'; i: number; n: string }
  | { k: 'g'; i: number; c: number | null; n: string }
  | { k: 'm'; i: number; p: number | null; n: string; ic: number | null; h: number }
  | {
      k: 't';
      i: number;
      n: string;
      g: number | null;
      c: number | null;
      mg: number | null;
      v: number | null;
      pv: number | null;
    };

/**
 * Copia el catálogo del SDE (asset JSONL generado por `scripts/build-catalog.mjs`)
 * a las tablas `categories/groups/market_groups/types`.
 *
 * - Idempotente: si `sde_meta.build` y la cantidad de tipos coinciden, no hace nada.
 * - Atómico: borra e inserta todo dentro de una transacción; si falla, queda el catálogo viejo.
 * - Solo corre en el dispositivo/navegador con la DB abierta (no en `ng serve` sin SQLite).
 */
@Injectable({
  providedIn: 'root',
})
export class CatalogImportService {
  private ready = false;
  private importing: Promise<void> | null = null;

  constructor(
    private db: SqliteService,
    private repo: CatalogRepository,
  ) {}

  /** Garantiza que el catálogo esté importado. Varias llamadas comparten la misma promesa. */
  ensure(onProgress?: CatalogProgress): Promise<void> {
    if (this.ready) {
      return Promise.resolve();
    }
    if (!this.importing) {
      this.importing = this.doEnsure(onProgress).finally(() => {
        this.importing = null;
      });
    }
    return this.importing;
  }

  private async doEnsure(onProgress?: CatalogProgress): Promise<void> {
    const manifest = await this.loadManifest();

    const currentBuild = await this.repo.getMeta('sde_build');
    const currentTypes = await this.repo.countTypes();
    if (currentBuild === String(manifest.build) && currentTypes === manifest.counts.types) {
      this.ready = true;
      return;
    }

    onProgress?.(0, 'Leyendo catálogo…');
    const text = await this.fetchText(DATA_URL);
    const records = this.parse(text);

    await this.importRecords(records, manifest, onProgress);
    this.ready = true;
  }

  private async loadManifest(): Promise<CatalogManifest> {
    const raw = await this.fetchText(MANIFEST_URL);
    return JSON.parse(raw) as CatalogManifest;
  }

  private async fetchText(url: string): Promise<string> {
    const response = await fetch(url, { cache: 'no-cache' });
    if (!response.ok) {
      throw new Error(`No se pudo leer ${url} (HTTP ${response.status})`);
    }
    return response.text();
  }

  private parse(text: string): CatalogRecord[] {
    const records: CatalogRecord[] = [];
    for (const line of text.split('\n')) {
      if (line.trim()) {
        records.push(JSON.parse(line) as CatalogRecord);
      }
    }
    return records;
  }

  private async importRecords(
    records: CatalogRecord[],
    manifest: CatalogManifest,
    onProgress?: CatalogProgress,
  ): Promise<void> {
    const categories: unknown[][] = [];
    const groups: unknown[][] = [];
    const marketGroups: unknown[][] = [];
    const types: unknown[][] = [];

    for (const record of records) {
      switch (record.k) {
        case 'c':
          categories.push([record.i, record.n]);
          break;
        case 'g':
          groups.push([record.i, record.c, record.n]);
          break;
        case 'm':
          marketGroups.push([record.i, record.p, record.n, record.ic, record.h]);
          break;
        case 't':
          types.push([
            record.i,
            record.n,
            record.n.toLowerCase(),
            record.g,
            record.c,
            record.mg,
            record.v,
            record.pv,
          ]);
          break;
      }
    }

    const total = categories.length + groups.length + marketGroups.length + types.length || 1;
    let done = 0;
    const progress = (count: number, label: string) => {
      done += count;
      onProgress?.(Math.min(99, Math.round((done / total) * 100)), label);
    };

    await this.db.transaction(async (tx) => {
      await tx.run(`DELETE FROM types`);
      await tx.run(`DELETE FROM market_groups`);
      await tx.run(`DELETE FROM groups`);
      await tx.run(`DELETE FROM categories`);

      await this.insert(tx, 'categories', ['category_id', 'name'], categories);
      progress(categories.length, 'Categorías…');

      await this.insert(tx, 'groups', ['group_id', 'category_id', 'name'], groups);
      progress(groups.length, 'Grupos…');

      await this.insert(
        tx,
        'market_groups',
        ['market_group_id', 'parent_id', 'name', 'icon_id', 'has_types'],
        marketGroups,
      );
      progress(marketGroups.length, 'Árbol de mercado…');

      await this.insert(
        tx,
        'types',
        [
          'type_id',
          'name',
          'name_lower',
          'group_id',
          'category_id',
          'market_group_id',
          'volume',
          'packaged_volume',
        ],
        types,
      );
      progress(types.length, 'Tipos…');

      await tx.run(`INSERT OR REPLACE INTO sde_meta (key, value) VALUES (?, ?)`, [
        'sde_build',
        String(manifest.build),
      ]);
      await tx.run(`INSERT OR REPLACE INTO sde_meta (key, value) VALUES (?, ?)`, [
        'sde_release',
        manifest.release,
      ]);
      await tx.run(`INSERT OR REPLACE INTO sde_meta (key, value) VALUES (?, ?)`, [
        'imported_at',
        new Date().toISOString(),
      ]);
      await tx.run(`INSERT OR REPLACE INTO sde_meta (key, value) VALUES (?, ?)`, [
        'types_count',
        String(manifest.counts.types),
      ]);
    });

    onProgress?.(100, 'Catálogo listo');
  }

  private async insert(
    tx: SqliteTransaction,
    table: string,
    columns: string[],
    rows: unknown[][],
  ): Promise<void> {
    for (let i = 0; i < rows.length; i += CHUNK) {
      const chunk = rows.slice(i, i + CHUNK);
      const values: unknown[] = [];
      const tuples: string[] = [];
      for (const row of chunk) {
        values.push(...row);
        tuples.push(`(${row.map(() => '?').join(',')})`);
      }
      await tx.run(
        `INSERT OR REPLACE INTO ${table} (${columns.join(',')}) VALUES ${tuples.join(',')}`,
        values,
      );
    }
  }
}
