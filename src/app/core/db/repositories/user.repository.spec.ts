import { UserRepository } from './user.repository';
import { SqliteStub } from './testing/sqlite-service.stub';

describe('UserRepository', () => {
  let sql: SqliteStub;
  let repository: UserRepository;

  beforeEach(() => {
    sql = new SqliteStub();
    repository = new UserRepository(sql.asService());
  });

  it('ensure reutiliza el usuario existente y actualiza last_login_at', async () => {
    sql.willReturnRows([{ id: 5 }]);

    await expectAsync(repository.ensure('Steve')).toBeResolvedTo(5);

    expect(sql.queries[0].statement).toContain('COLLATE NOCASE');
    expect(sql.queries[0].values).toEqual(['Steve']);
    expect(sql.runs.length).toBe(1);
    expect(sql.runs[0].statement).toContain('UPDATE users SET last_login_at');
    expect(sql.runs[0].values).toEqual([5]);
  });

  it('ensure crea el usuario la primera vez y devuelve el lastId', async () => {
    sql.willReturnRows([]);
    sql.willReturnLastId(42);

    await expectAsync(repository.ensure('  Steve  ')).toBeResolvedTo(42);

    expect(sql.runs[0].statement).toContain('INSERT INTO users');
    expect(sql.runs[0].values).toEqual(['Steve']);
  });

  it('ensure falla si el INSERT no devolvió id', async () => {
    sql.willReturnRows([]);
    sql.willReturnLastId(0);

    await expectAsync(repository.ensure('Steve')).toBeRejectedWithError(
      /no se pudo crear el usuario "Steve"/,
    );
  });

  it('findById devuelve la fila o null', async () => {
    const user = { id: 5, username: 'Steve', created_at: '2026-10-01', last_login_at: null };
    sql.willReturnRows([user]);
    await expectAsync(repository.findById(5)).toBeResolvedTo(user);
    expect(sql.queries[0].values).toEqual([5]);

    sql.willReturnRows([]);
    await expectAsync(repository.findById(6)).toBeResolvedTo(null);
  });

  it('findByUsername busca sin distinguir mayúsculas', async () => {
    sql.willReturnRows([]);

    await repository.findByUsername('steve');

    expect(sql.queries[0].statement).toContain('COLLATE NOCASE');
    expect(sql.queries[0].values).toEqual(['steve']);
  });
});
