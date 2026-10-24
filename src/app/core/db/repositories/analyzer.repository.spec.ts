import { AnalyzerRepository } from './analyzer.repository';
import { SqliteStub } from './testing/sqlite-service.stub';

describe('AnalyzerRepository', () => {
  let sql: SqliteStub;
  let repository: AnalyzerRepository;

  beforeEach(() => {
    sql = new SqliteStub();
    repository = new AnalyzerRepository(sql.asService());
  });

  it('lista los type_id del usuario en orden', async () => {
    sql.willReturnRows([{ type_id: 44992 }]);

    await expectAsync(repository.listTypeIds(3)).toBeResolvedTo([44992]);
    expect(sql.queries[0].values).toEqual([3]);
    expect(sql.queries[0].statement).toContain('FROM analyzer_items');
  });

  it('has refleja si el ítem está en el analyzer', async () => {
    sql.willReturnRows([{ one: 1 }]);
    await expectAsync(repository.has(3, 44992)).toBeResolvedTo(true);

    sql.willReturnRows([]);
    await expectAsync(repository.has(3, 34)).toBeResolvedTo(false);
  });

  it('replaceAll reemplaza la lista en una transacción', async () => {
    await repository.replaceAll(3, [44992, 34]);

    expect(sql.txRuns[0].statement).toContain('DELETE FROM analyzer_items');
    expect(sql.txRuns[1].values).toEqual([3, 44992, 0]);
    expect(sql.txRuns[2].values).toEqual([3, 34, 1]);
  });

  it('propaga el error de la transacción sin seguir insertando', async () => {
    const error = new Error('disk full');
    sql.failTransaction(error);

    await expectAsync(repository.replaceAll(3, [34])).toBeRejectedWith(error);
    expect(sql.txRuns.length).toBe(0);
  });
});
