import {
  MarketBookMetaRecord,
  MarketLocationRecord,
  MarketOrderRecord,
  MarketOrderRepository,
} from './market-order.repository';
import { SqliteStub } from './testing/sqlite-service.stub';

const NOW = new Date('2026-10-25T12:00:00.000Z');

function metaRecord(overrides: Partial<MarketBookMetaRecord> = {}): MarketBookMetaRecord {
  return {
    type_id: 34,
    region_id: 10000002,
    total_count: 64,
    total_volume: 34500000,
    fetched_at: '2026-10-25T11:58:00.000Z',
    expires_at: '2026-10-25T12:03:00.000Z',
    ...overrides,
  };
}

function orderRecord(overrides: Partial<MarketOrderRecord> = {}): MarketOrderRecord {
  return {
    order_id: 7453554249,
    type_id: 34,
    region_id: 10000002,
    price: 4,
    volume_remain: 34500805,
    volume_total: 34500805,
    location_id: 60004237,
    location_name: 'Unpas VI - Moon 3 - Spacelane Patrol Assembly Plant',
    issued: '2026-10-24T22:07:24Z',
    expires_at: '2027-01-22T22:07:24.000Z',
    fetched_at: '2026-10-25T11:58:00.000Z',
    ...overrides,
  };
}

function locationRecord(overrides: Partial<MarketLocationRecord> = {}): MarketLocationRecord {
  return {
    location_id: 60003760,
    name: 'Jita IV - Moon 4 - Caldari Navy Assembly Plant',
    fetched_at: '2026-10-25T11:58:00.000Z',
    ...overrides,
  };
}

describe('MarketOrderRepository', () => {
  let sql: SqliteStub;
  let repository: MarketOrderRepository;

  beforeEach(() => {
    sql = new SqliteStub();
    repository = new MarketOrderRepository(sql.asService());
  });

  it('getBookMeta devuelve la fila o null', async () => {
    sql.willReturnRows([metaRecord()]);
    await expectAsync(repository.getBookMeta(34, 10000002)).toBeResolvedTo(metaRecord());
    expect(sql.queries[0].values).toEqual([34, 10000002]);

    sql.willReturnRows([]);
    await expectAsync(repository.getBookMeta(35, 10000002)).toBeResolvedTo(null);
  });

  it('getFreshBookMeta respeta el vencimiento', async () => {
    sql.willReturnRows([metaRecord({ expires_at: '2026-10-25T12:05:00.000Z' })]);
    await expectAsync(repository.getFreshBookMeta(34, 10000002, NOW)).toBeResolvedTo(
      metaRecord({ expires_at: '2026-10-25T12:05:00.000Z' }),
    );

    sql.willReturnRows([metaRecord({ expires_at: '2026-10-25T11:59:59.000Z' })]);
    await expectAsync(repository.getFreshBookMeta(34, 10000002, NOW)).toBeResolvedTo(null);

    sql.willReturnRows([]);
    await expectAsync(repository.getFreshBookMeta(34, 10000002, NOW)).toBeResolvedTo(null);
  });

  it('listOrders ordena por precio y aplica el límite', async () => {
    sql.willReturnRows([orderRecord()]);

    const rows = await repository.listOrders(34, 10000002, 60);

    expect(rows).toEqual([orderRecord()]);
    expect(sql.queries[0].statement).toContain('ORDER BY price ASC');
    expect(sql.queries[0].values).toEqual([34, 10000002, 60]);
  });

  it('replaceBook borra el libro viejo, inserta las órdenes y guarda el meta', async () => {
    await repository.replaceBook(metaRecord(), [orderRecord()]);

    expect(sql.txRuns.length).toBe(3);
    expect(sql.txRuns[0].statement).toContain('DELETE FROM market_orders');
    expect(sql.txRuns[0].values).toEqual([34, 10000002]);
    expect(sql.txRuns[1].statement).toContain('INSERT OR REPLACE INTO market_orders');
    expect(sql.txRuns[1].values).toEqual([
      7453554249,
      34,
      10000002,
      4,
      34500805,
      34500805,
      60004237,
      'Unpas VI - Moon 3 - Spacelane Patrol Assembly Plant',
      '2026-10-24T22:07:24Z',
      '2027-01-22T22:07:24.000Z',
      '2026-10-25T11:58:00.000Z',
    ]);
    expect(sql.txRuns[2].statement).toContain('INSERT OR REPLACE INTO market_book_meta');
    expect(sql.txRuns[2].values).toEqual([34, 10000002, 64, 34500000, '2026-10-25T11:58:00.000Z', '2026-10-25T12:03:00.000Z']);
  });

  it('replaceBook guarda el meta aunque no haya órdenes (PLEX)', async () => {
    await repository.replaceBook(metaRecord({ total_count: 0, total_volume: 0 }), []);

    // DELETE + upsert del meta, sin INSERTs de órdenes.
    expect(sql.txRuns.length).toBe(2);
    expect(sql.txRuns[1].statement).toContain('INSERT OR REPLACE INTO market_book_meta');
  });

  it('listLocations no consulta si no hay ids', async () => {
    await expectAsync(repository.listLocations([])).toBeResolvedTo([]);
    expect(sql.queries.length).toBe(0);
  });

  it('listLocations arma un IN con un placeholder por id', async () => {
    sql.willReturnRows([locationRecord()]);

    const rows = await repository.listLocations([60003760, 60008494]);

    expect(rows).toEqual([locationRecord()]);
    expect(sql.queries[0].statement).toContain('IN (?, ?)');
    expect(sql.queries[0].values).toEqual([60003760, 60008494]);
  });

  it('putLocations no abre transacción si no hay nombres', async () => {
    await repository.putLocations([]);
    expect(sql.txRuns.length).toBe(0);
  });

  it('putLocations guarda cada nombre', async () => {
    await repository.putLocations([locationRecord()]);

    expect(sql.txRuns.length).toBe(1);
    expect(sql.txRuns[0].statement).toContain('INSERT OR REPLACE INTO market_locations');
    expect(sql.txRuns[0].values).toEqual([
      60003760,
      'Jita IV - Moon 4 - Caldari Navy Assembly Plant',
      '2026-10-25T11:58:00.000Z',
    ]);
  });
});
