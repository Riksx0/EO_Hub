import { Injectable } from '@angular/core';
import {
  CapacitorSQLite,
  SQLiteConnection,
  SQLiteDBConnection,
  capSQLiteChanges,
} from '@capacitor-community/sqlite';
import { DB_NAME, SCHEMA_VERSION, SCHEMA_V1, SCHEMA_V2, SCHEMA_V3, SCHEMA_V4, SCHEMA_V5 } from './schema';

/**
 * Conexión de trabajo dentro de una transacción. `run`/`query` van con
 * `transaction = false`: el plugin, por defecto, abre una transacción por
 * sentencia y eso falla con "Already in transaction".
 */
export interface SqliteTransaction {
  run(statement: string, values?: unknown[]): Promise<capSQLiteChanges>;
  query<T>(statement: string, values?: unknown[]): Promise<T[]>;
}

/**
 * Acceso a la base SQLite local del dispositivo.
 *
 * - `init()` es idempotente: abre la conexión y aplica el esquema solo si falta.
 * - Mientras la app corre hay una única conexión compartida (`getDb()`).
 * - La app es solo Android: en el navegador este plugin no existe.
 */
@Injectable({
  providedIn: 'root',
})
export class SqliteService {
  private readonly sqlite = new SQLiteConnection(CapacitorSQLite);
  private opening: Promise<SQLiteDBConnection> | null = null;

  /** Abre la DB y aplica las migraciones pendientes. Seguro de llamar más de una vez. */
  async init(): Promise<void> {
    const db = await this.getDb();
    const version = await this.readVersion(db);
    console.info(`[db] ${DB_NAME} lista (schema v${version})`);
  }

  /** Conexión abierta; la primera llamada la crea. */
  getDb(): Promise<SQLiteDBConnection> {
    if (!this.opening) {
      this.opening = this.openDatabase().catch((error) => {
        // Permitir reintentar: si la apertura falló, no cachear el fallo.
        this.opening = null;
        throw error;
      });
    }
    return this.opening;
  }

  /** SELECT tipado. Devuelve `[]` si no hay filas. */
  async query<T>(statement: string, values: unknown[] = []): Promise<T[]> {
    const db = await this.getDb();
    const result = await db.query(statement, values as any[]);
    return (result.values ?? []) as T[];
  }

  /** INSERT/UPDATE/DELETE; devuelve los cambios (incluye `lastId`). */
  async run(statement: string, values: unknown[] = []): Promise<capSQLiteChanges> {
    const db = await this.getDb();
    // `transaction = false`: el plugin, por defecto, abre una transacción por
    // sentencia y eso rompe dentro de `transaction()` ("Already in transaction").
    return db.run(statement, values as any[], false);
  }

  /** Varias sentencias DDL/DML en una sola transacción. */
  async execute(statements: string): Promise<void> {
    const db = await this.getDb();
    await db.execute(statements);
  }

  /** Agrupa trabajo en una transacción: si `work` falla, hace rollback. */
  async transaction(work: (tx: SqliteTransaction) => Promise<void>): Promise<void> {
    const db = await this.getDb();
    const tx: SqliteTransaction = {
      run: (statement, values = []) => db.run(statement, values as any[], false),
      query: async <T>(statement: string, values: unknown[] = []) =>
        ((await db.query(statement, values as any[])).values ?? []) as T[],
    };

    await db.beginTransaction();
    try {
      await work(tx);
      await db.commitTransaction();
    } catch (error) {
      await db.rollbackTransaction();
      throw error;
    }
  }

  private async openDatabase(): Promise<SQLiteDBConnection> {
    const consistency = await this.sqlite.checkConnectionsConsistency();
    const existing = await this.sqlite.isConnection(DB_NAME, false);

    const db =
      consistency.result && existing.result
        ? await this.sqlite.retrieveConnection(DB_NAME, false)
        : await this.sqlite.createConnection(DB_NAME, false, 'no-encryption', SCHEMA_VERSION, false);

    const isOpen = await db.isDBOpen();
    if (!isOpen.result) {
      await db.open();
    }

    await db.execute('PRAGMA foreign_keys = ON;');
    await this.migrate(db);
    return db;
  }

  /** Aplica, en orden, las migraciones que falten. */
  private async migrate(db: SQLiteDBConnection): Promise<void> {
    const current = await this.readVersion(db);
    if (current >= SCHEMA_VERSION) {
      return;
    }

    if (current < 1) {
      await db.execute(SCHEMA_V1);
    }
    if (current < 2) {
      await db.execute(SCHEMA_V2);
    }
    if (current < 3) {
      await db.execute(SCHEMA_V3);
    }
    if (current < 4) {
      await db.execute(SCHEMA_V4);
    }
    if (current < 5) {
      await db.execute(SCHEMA_V5);
    }

    const applied = await this.readVersion(db);
    if (applied !== SCHEMA_VERSION) {
      throw new Error(`[db] migración incompleta: schema v${applied}, esperado v${SCHEMA_VERSION}`);
    }
  }

  /** 0 si la DB es nueva (no existe la tabla `meta`). */
  private async readVersion(db: SQLiteDBConnection): Promise<number> {
    const table = await db.query(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'meta'`,
    );
    if (!table.values?.length) {
      return 0;
    }

    const row = await db.query(`SELECT value FROM meta WHERE key = 'schema_version'`);
    return Number(row.values?.[0]?.value ?? 0);
  }
}
