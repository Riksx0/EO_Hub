import { CatalogRepository } from './catalog.repository';
import { SqliteStub } from './testing/sqlite-service.stub';

describe('CatalogRepository', () => {
  let sql: SqliteStub;
  let repository: CatalogRepository;

  beforeEach(() => {
    sql = new SqliteStub();
    repository = new CatalogRepository(sql.asService());
  });

  it('getMeta devuelve el valor o null', async () => {
    sql.willReturnRows([{ value: '3646012' }]);
    await expectAsync(repository.getMeta('sde_build')).toBeResolvedTo('3646012');
    expect(sql.queries[0].values).toEqual(['sde_build']);

    sql.willReturnRows([]);
    await expectAsync(repository.getMeta('otro')).toBeResolvedTo(null);
  });

  it('search normaliza la consulta y prioriza exacto > prefijo > contiene', async () => {
    const row = {
      type_id: 34,
      name: 'Raven',
      group_id: 25,
      category_id: 6,
      group_name: 'Battleship',
      category_name: 'Ship',
    };
    sql.willReturnRows([row]);

    const rows = await repository.search('  RaVen ', 25);

    expect(rows).toEqual([row]);
    expect(sql.queries[0].values).toEqual(['%raven%', 'raven', 'raven%', 25]);
    expect(sql.queries[0].statement).toContain('CASE WHEN t.name_lower = ?');
  });

  it('search con texto vacío no consulta la base', async () => {
    await expectAsync(repository.search('   ')).toBeResolvedTo([]);
    expect(sql.queries.length).toBe(0);
  });

  it('findById delega en findByIds', async () => {
    const row = {
      type_id: 34,
      name: 'Tritanium',
      group_id: 18,
      category_id: 4,
      group_name: 'Mineral',
      category_name: 'Material',
    };
    sql.willReturnRows([row]);

    await expectAsync(repository.findById(34)).toBeResolvedTo(row);

    expect(sql.queries[0].values).toEqual([34]);
    expect(sql.queries[0].statement).toContain('t.type_id IN (?)');
  });

  it('findByIds no consulta si la lista está vacía', async () => {
    await expectAsync(repository.findByIds([])).toBeResolvedTo([]);
    expect(sql.queries.length).toBe(0);
  });

  it('findByIds parte la consulta en bloques de 400 (límite de parámetros)', async () => {
    const ids = Array.from({ length: 401 }, (_, index) => index + 1);
    sql.willReturnRows([]).willReturnRows([]);

    await repository.findByIds(ids);

    expect(sql.queries.length).toBe(2);
    expect(sql.queries[0].values.length).toBe(400);
    expect(sql.queries[1].values.length).toBe(1);
    expect(sql.queries[0].statement.match(/\?/g)!.length).toBe(400);
    expect(sql.queries[1].statement.match(/\?/g)!.length).toBe(1);
  });

  it('listTypesByGroup aplica el límite', async () => {
    await repository.listTypesByGroup(25, 10);

    expect(sql.queries[0].values).toEqual([25, 10]);
    expect(sql.queries[0].statement).toContain('WHERE t.group_id = ?');
  });

  it('addRecentSearch ignora consultas de menos de 2 caracteres', async () => {
    await repository.addRecentSearch(' a ');

    expect(sql.runs.length).toBe(0);
  });

  it('addRecentSearch hace upsert y recorta a las 20 últimas', async () => {
    await repository.addRecentSearch(' raven ');

    expect(sql.runs.length).toBe(2);
    expect(sql.runs[0].values).toEqual(['raven']);
    expect(sql.runs[0].statement).toContain('INSERT OR REPLACE INTO recent_searches');
    expect(sql.runs[1].statement).toContain('DELETE FROM recent_searches');
  });

  it('listRecentSearches devuelve solo los textos', async () => {
    sql.willReturnRows([{ query: 'raven' }, { query: 'tritan' }]);

    await expectAsync(repository.listRecentSearches(8)).toBeResolvedTo(['raven', 'tritan']);
    expect(sql.queries[0].values).toEqual([8]);
  });
});
