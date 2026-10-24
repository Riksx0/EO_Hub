import type { SQLiteDBConnection } from '@capacitor-community/sqlite';
import { SqliteService } from './sqlite.service';

/**
 * `SqliteService` contra un `SQLiteDBConnection` falso: cubre el contrato de
 * `run`/`query`/`transaction` sin tocar el plugin nativo.
 */
describe('SqliteService', () => {
  let service: SqliteService;
  let db: jasmine.SpyObj<SQLiteDBConnection>;

  beforeEach(() => {
    service = new SqliteService();
    db = jasmine.createSpyObj<SQLiteDBConnection>('SQLiteDBConnection', [
      'run',
      'query',
      'execute',
      'beginTransaction',
      'commitTransaction',
      'rollbackTransaction',
    ]);
    db.run.and.resolveTo({ changes: { changes: 1, lastId: 9 } });
    db.query.and.resolveTo({ values: [{ value: 3 }] });
    db.beginTransaction.and.resolveTo();
    db.commitTransaction.and.resolveTo();
    db.rollbackTransaction.and.resolveTo();

    // Evita abrir la conexión nativa (openDatabase/migrate).
    (service as unknown as { opening: Promise<SQLiteDBConnection> }).opening = Promise.resolve(db);
  });

  it('query devuelve las filas', async () => {
    await expectAsync(service.query('SELECT value FROM settings')).toBeResolvedTo([{ value: 3 }]);
    expect(db.query).toHaveBeenCalledWith('SELECT value FROM settings', []);
  });

  it('query devuelve [] cuando el plugin no trae values', async () => {
    db.query.and.resolveTo({});

    await expectAsync(service.query('SELECT 1')).toBeResolvedTo([]);
  });

  it('run desactiva la transacción implícita del plugin', async () => {
    const result = await service.run('UPDATE settings SET value = ? WHERE key = ?', ['x', 'k']);

    expect(db.run).toHaveBeenCalledWith('UPDATE settings SET value = ? WHERE key = ?', ['x', 'k'], false);
    expect(result.changes?.lastId).toBe(9);
  });

  it('transaction hace commit cuando el trabajo termina', async () => {
    const work = jasmine.createSpy('work').and.resolveTo();

    await service.transaction(work);

    expect(db.beginTransaction).toHaveBeenCalledTimes(1);
    expect(db.commitTransaction).toHaveBeenCalledTimes(1);
    expect(db.rollbackTransaction).not.toHaveBeenCalled();
  });

  it('transaction hace rollback y propaga el error', async () => {
    const error = new Error('boom');
    const work = jasmine.createSpy('work').and.rejectWith(error);

    await expectAsync(service.transaction(work)).toBeRejectedWith(error);

    expect(db.commitTransaction).not.toHaveBeenCalled();
    expect(db.rollbackTransaction).toHaveBeenCalledTimes(1);
  });

  it('la transacción entrega una conexión que no abre otra transacción por sentencia', async () => {
    await service.transaction(async (tx) => {
      await tx.run('INSERT INTO settings (key, value) VALUES (?, ?)', ['k', 'v']);
      const rows = await tx.query('SELECT value FROM settings WHERE key = ?', ['k']);
      expect(rows).toEqual([{ value: 3 }]);
    });

    expect(db.run).toHaveBeenCalledWith('INSERT INTO settings (key, value) VALUES (?, ?)', ['k', 'v'], false);
    expect(db.query).toHaveBeenCalledWith('SELECT value FROM settings WHERE key = ?', ['k']);
  });
});
