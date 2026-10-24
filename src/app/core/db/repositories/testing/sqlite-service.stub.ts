import type { capSQLiteChanges } from '@capacitor-community/sqlite';
import type { SqliteService, SqliteTransaction } from '../../sqlite.service';

export interface SqlCall {
  statement: string;
  values: unknown[];
}

/**
 * Stub de `SqliteService` para tests unitarios: no toca el plugin nativo.
 * Registra cada sentencia y devuelve las filas que el test encola.
 *
 * Uso:
 *   const stub = new SqliteStub().willReturnRows([{ type_id: 34 }]);
 *   const repo = new FavoriteRepository(stub.asService());
 */
export class SqliteStub {
  readonly queries: SqlCall[] = [];
  readonly runs: SqlCall[] = [];
  readonly txQueries: SqlCall[] = [];
  readonly txRuns: SqlCall[] = [];

  private rowsQueue: unknown[][] = [];
  private lastId = 1;
  private changes = 1;
  private txError: unknown = null;

  /** Encola la respuesta del próximo `query`. */
  willReturnRows(rows: unknown[]): this {
    this.rowsQueue.push(rows);
    return this;
  }

  /** `lastId` que devolverá el próximo `run` (para INSERTs). */
  willReturnLastId(id: number): this {
    this.lastId = id;
    return this;
  }

  /** Cantidad de filas afectadas que devolverá el próximo `run`. */
  willAffect(rows: number): this {
    this.changes = rows;
    return this;
  }

  /** Hace que la próxima transacción falle con `error` (sin ejecutar el trabajo). */
  failTransaction(error: unknown = new Error('transaction failed')): this {
    this.txError = error;
    return this;
  }

  query<T>(statement: string, values: unknown[] = []): Promise<T[]> {
    this.queries.push({ statement, values });
    return Promise.resolve((this.rowsQueue.shift() ?? []) as T[]);
  }

  run(statement: string, values: unknown[] = []): Promise<capSQLiteChanges> {
    this.runs.push({ statement, values });
    return Promise.resolve(this.result());
  }

  async transaction(work: (tx: SqliteTransaction) => Promise<void>): Promise<void> {
    if (this.txError) {
      throw this.txError;
    }

    const tx: SqliteTransaction = {
      run: (statement, values = []) => {
        this.txRuns.push({ statement, values });
        return Promise.resolve(this.result());
      },
      query: <T>(statement: string, values: unknown[] = []) => {
        this.txQueries.push({ statement, values });
        return Promise.resolve((this.rowsQueue.shift() ?? []) as T[]);
      },
    };

    await work(tx);
  }

  asService(): SqliteService {
    return this as unknown as SqliteService;
  }

  private result(): capSQLiteChanges {
    return { changes: { changes: this.changes, lastId: this.lastId } };
  }
}
