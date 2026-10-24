import { FavoriteRepository } from './favorite.repository';
import { SqliteStub } from './testing/sqlite-service.stub';

describe('FavoriteRepository', () => {
  let sql: SqliteStub;
  let repository: FavoriteRepository;

  beforeEach(() => {
    sql = new SqliteStub();
    repository = new FavoriteRepository(sql.asService());
  });

  it('lista los type_id del usuario en orden', async () => {
    sql.willReturnRows([{ type_id: 34 }, { type_id: 35 }]);

    await expectAsync(repository.listTypeIds(7)).toBeResolvedTo([34, 35]);

    expect(sql.queries.length).toBe(1);
    expect(sql.queries[0].values).toEqual([7]);
    expect(sql.queries[0].statement).toContain('ORDER BY sort_order ASC');
  });

  it('has devuelve true si encontró la fila', async () => {
    sql.willReturnRows([{ one: 1 }]);

    await expectAsync(repository.has(7, 34)).toBeResolvedTo(true);
    expect(sql.queries[0].values).toEqual([7, 34]);
  });

  it('has devuelve false sin filas', async () => {
    sql.willReturnRows([]);

    await expectAsync(repository.has(7, 34)).toBeResolvedTo(false);
  });

  it('replaceAll borra y reinserta todo dentro de una transacción, conservando el orden', async () => {
    await repository.replaceAll(7, [34, 35, 36]);

    expect(sql.queries).toEqual([]);
    expect(sql.txRuns[0].statement).toContain('DELETE FROM favorites');
    expect(sql.txRuns[0].values).toEqual([7]);
    expect(sql.txRuns[1]).toEqual({
      statement: jasmine.stringContaining('INSERT INTO favorites'),
      values: [7, 34, 0],
    });
    expect(sql.txRuns[2].values).toEqual([7, 35, 1]);
    expect(sql.txRuns[3].values).toEqual([7, 36, 2]);
    expect(sql.txRuns.length).toBe(4);
  });

  it('replaceAll con lista vacía solo borra', async () => {
    await repository.replaceAll(7, []);

    expect(sql.txRuns.length).toBe(1);
    expect(sql.txRuns[0].values).toEqual([7]);
  });
});
