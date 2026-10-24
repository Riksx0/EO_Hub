import { SettingsRepository } from './settings.repository';
import { SqliteStub } from './testing/sqlite-service.stub';

describe('SettingsRepository', () => {
  let sql: SqliteStub;
  let repository: SettingsRepository;

  beforeEach(() => {
    sql = new SqliteStub();
    repository = new SettingsRepository(sql.asService());
  });

  it('get devuelve el valor o null', async () => {
    sql.willReturnRows([{ value: '10000002' }]);
    await expectAsync(repository.get('region')).toBeResolvedTo('10000002');

    sql.willReturnRows([]);
    await expectAsync(repository.get('station')).toBeResolvedTo(null);
  });

  it('getAll arma un objeto clave/valor', async () => {
    sql.willReturnRows([
      { key: 'region', value: '10000002' },
      { key: 'station', value: '60003760' },
    ]);

    await expectAsync(repository.getAll()).toBeResolvedTo({
      region: '10000002',
      station: '60003760',
    });
  });

  it('set hace upsert', async () => {
    await repository.set('region', '10000002');

    expect(sql.runs[0].statement).toContain('INSERT OR REPLACE INTO settings');
    expect(sql.runs[0].values).toEqual(['region', '10000002']);
  });

  it('remove borra la clave', async () => {
    await repository.remove('region');

    expect(sql.runs[0].statement).toContain('DELETE FROM settings');
    expect(sql.runs[0].values).toEqual(['region']);
  });
});
