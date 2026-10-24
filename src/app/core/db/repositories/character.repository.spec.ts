import { CharacterRepository } from './character.repository';
import { SqliteStub } from './testing/sqlite-service.stub';

const EXPIRES = '2026-10-24T20:00:00.000Z';

describe('CharacterRepository', () => {
  let sql: SqliteStub;
  let repository: CharacterRepository;

  beforeEach(() => {
    sql = new SqliteStub();
    repository = new CharacterRepository(sql.asService());
  });

  it('save actualiza cuando el personaje ya existe (sin tocar is_main)', async () => {
    sql.willReturnRows([{ character_id: 123 }]);

    await repository.save({
      characterId: 123,
      userId: 5,
      characterName: 'Steve Renombrado',
      accountLabel: 'Main',
      scopes: 'esi-markets.read_character_orders.v1',
      tokenExpiresAt: EXPIRES,
    });

    expect(sql.runs.length).toBe(1);
    expect(sql.runs[0].statement).toContain('UPDATE characters');
    expect(sql.runs[0].statement).not.toContain('is_main');
    expect(sql.runs[0].values).toEqual([
      5,
      'Steve Renombrado',
      'Main',
      'esi-markets.read_character_orders.v1',
      EXPIRES,
      123,
    ]);
  });

  it('save inserta un personaje nuevo con etiqueta "Alt" por defecto', async () => {
    sql.willReturnRows([]);

    await repository.save({
      characterId: 456,
      userId: 5,
      characterName: 'Alt Pilot',
      tokenExpiresAt: EXPIRES,
    });

    expect(sql.runs[0].statement).toContain('INSERT INTO characters');
    expect(sql.runs[0].values).toEqual([456, 5, 'Alt Pilot', 'Alt', '', EXPIRES]);
  });

  it('setMain desmarca el resto y marca el elegido en una transacción', async () => {
    await repository.setMain(5, 456);

    expect(sql.txRuns.length).toBe(2);
    expect(sql.txRuns[0].values).toEqual([5]);
    expect(sql.txRuns[0].statement).toContain('SET is_main = 0');
    expect(sql.txRuns[1].values).toEqual([5, 456]);
    expect(sql.txRuns[1].statement).toContain('SET is_main = 1');
  });

  it('updateLabel y updateTokenExpiry escriben solo la columna que corresponde', async () => {
    await repository.updateLabel(123, 'Ratting');
    await repository.updateTokenExpiry(123, EXPIRES);

    expect(sql.runs[0].values).toEqual(['Ratting', 123]);
    expect(sql.runs[1].values).toEqual([EXPIRES, 123]);
  });

  it('remove borra por character_id', async () => {
    await repository.remove(123);

    expect(sql.runs[0].statement).toContain('DELETE FROM characters');
    expect(sql.runs[0].values).toEqual([123]);
  });
});
