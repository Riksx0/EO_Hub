import {
  MarketCacheRecord,
  MarketCacheRepository,
  PriceHistoryRecord,
} from './market-cache.repository';
import { SqliteStub } from './testing/sqlite-service.stub';

const NOW = new Date('2026-10-24T12:00:00.000Z');

function cacheRecord(overrides: Partial<MarketCacheRecord> = {}): MarketCacheRecord {
  return {
    type_id: 34,
    region_id: 10000002,
    sell_min: 3.91,
    buy_max: 3.86,
    sell_volume: 1000,
    buy_volume: 900,
    source: 'orders',
    fetched_at: '2026-10-24T11:55:00.000Z',
    expires_at: '2026-10-24T12:00:00.000Z',
    ...overrides,
  };
}

function historyRecord(date: string): PriceHistoryRecord {
  return {
    type_id: 34,
    region_id: 10000002,
    date,
    average: 4,
    highest: 5,
    lowest: 3,
    volume: 10,
    order_count: 2,
    fetched_at: '2026-10-24T11:00:00.000Z',
  };
}

describe('MarketCacheRepository', () => {
  let sql: SqliteStub;
  let repository: MarketCacheRepository;

  beforeEach(() => {
    sql = new SqliteStub();
    repository = new MarketCacheRepository(sql.asService());
  });

  it('get devuelve la fila o null', async () => {
    sql.willReturnRows([cacheRecord()]);
    await expectAsync(repository.get(34, 10000002)).toBeResolvedTo(cacheRecord());
    expect(sql.queries[0].values).toEqual([34, 10000002]);

    sql.willReturnRows([]);
    await expectAsync(repository.get(35, 10000002)).toBeResolvedTo(null);
  });

  it('getFresh devuelve la fila mientras no venció', async () => {
    sql.willReturnRows([cacheRecord({ expires_at: '2026-10-24T12:05:00.000Z' })]);

    await expectAsync(repository.getFresh(34, 10000002, NOW)).toBeResolvedTo(
      cacheRecord({ expires_at: '2026-10-24T12:05:00.000Z' }),
    );
  });

  it('getFresh devuelve null cuando la fila venció (dato viejo para offline)', async () => {
    sql.willReturnRows([cacheRecord({ expires_at: '2026-10-24T11:59:59.000Z' })]);

    await expectAsync(repository.getFresh(34, 10000002, NOW)).toBeResolvedTo(null);
  });

  it('getFresh devuelve null si no hay fila', async () => {
    sql.willReturnRows([]);

    await expectAsync(repository.getFresh(34, 10000002, NOW)).toBeResolvedTo(null);
  });

  it('put guarda todos los campos en orden', async () => {
    const record = cacheRecord();
    await repository.put(record);

    expect(sql.runs[0].statement).toContain('INSERT OR REPLACE INTO market_cache');
    expect(sql.runs[0].values).toEqual([
      34,
      10000002,
      3.91,
      3.86,
      1000,
      900,
      'orders',
      '2026-10-24T11:55:00.000Z',
      '2026-10-24T12:00:00.000Z',
    ]);
  });

  it('lastFetchedAt devuelve la fecha máxima o null', async () => {
    sql.willReturnRows([{ at: '2026-10-24T11:55:00.000Z' }]);
    await expectAsync(repository.lastFetchedAt()).toBeResolvedTo('2026-10-24T11:55:00.000Z');

    sql.willReturnRows([{ at: null }]);
    await expectAsync(repository.lastFetchedAt()).toBeResolvedTo(null);
  });

  it('historyInfo normaliza el conteo a número', async () => {
    sql.willReturnRows([{ at: '2026-10-24T11:00:00.000Z', total: '400' }]);

    await expectAsync(repository.historyInfo(34, 10000002)).toBeResolvedTo({
      fetchedAt: '2026-10-24T11:00:00.000Z',
      count: 400,
    });
    expect(sql.queries[0].values).toEqual([34, 10000002]);
  });

  it('putHistory no abre transacción si no hay puntos', async () => {
    await repository.putHistory([]);

    expect(sql.txRuns.length).toBe(0);
  });

  it('putHistory inserta cada punto en una transacción', async () => {
    await repository.putHistory([historyRecord('2026-10-22'), historyRecord('2026-10-23')]);

    expect(sql.txRuns.length).toBe(2);
    expect(sql.txRuns[0].statement).toContain('INSERT OR REPLACE INTO price_history');
    expect(sql.txRuns[0].values).toEqual([
      34,
      10000002,
      '2026-10-22',
      4,
      5,
      3,
      10,
      2,
      '2026-10-24T11:00:00.000Z',
    ]);
  });

  it('listHistory devuelve los puntos en orden cronológico ascendente', async () => {
    sql.willReturnRows([historyRecord('2026-10-23'), historyRecord('2026-10-22')]);

    const rows = await repository.listHistory(34, 10000002, 30);

    expect(rows.map((row) => row.date)).toEqual(['2026-10-22', '2026-10-23']);
    expect(sql.queries[0].values).toEqual([34, 10000002, 30]);
  });
});
