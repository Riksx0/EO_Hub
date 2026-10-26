import { orderExpiry, relativeTime, timeLeft } from './time';

const NOW = Date.parse('2026-10-25T12:00:00.000Z');

describe('orderExpiry', () => {
  it('suma la duración en días (ESI no usa horas)', () => {
    expect(orderExpiry('2026-10-25T20:17:01Z', 90)).toBe('2027-01-23T20:17:01.000Z');
    expect(orderExpiry('2026-10-25T20:17:01Z', 3)).toBe('2026-10-28T20:17:01.000Z');
  });

  it('devuelve vacío con una fecha inválida', () => {
    expect(orderExpiry('no-es-fecha', 90)).toBe('');
  });
});

describe('timeLeft', () => {
  it('devuelve vacío sin fecha válida', () => {
    expect(timeLeft(null, NOW)).toBe('');
    expect(timeLeft(undefined, NOW)).toBe('');
    expect(timeLeft('no-es-fecha', NOW)).toBe('');
  });

  it('formatea días y horas', () => {
    expect(timeLeft('2026-11-06T15:00:00.000Z', NOW)).toBe('12 d 3 h');
    expect(timeLeft('2026-10-30T12:00:00.000Z', NOW)).toBe('5 d');
  });

  it('formatea horas y minutos', () => {
    expect(timeLeft('2026-10-25T17:00:00.000Z', NOW)).toBe('5 h');
    expect(timeLeft('2026-10-25T12:20:00.000Z', NOW)).toBe('20 min');
  });

  it('marca lo que vence en menos de un minuto o ya venció', () => {
    expect(timeLeft('2026-10-25T12:00:30.000Z', NOW)).toBe('< 1 min');
    expect(timeLeft('2026-10-25T11:59:00.000Z', NOW)).toBe('vencida');
  });
});

describe('relativeTime', () => {
  it('describe la antigüedad en tramos cortos', () => {
    expect(relativeTime('2026-10-25T11:59:40.000Z', NOW)).toBe('recién');
    expect(relativeTime('2026-10-25T11:35:00.000Z', NOW)).toBe('hace 25 min');
    expect(relativeTime('2026-10-25T09:00:00.000Z', NOW)).toBe('hace 3 h');
    expect(relativeTime('2026-10-23T12:00:00.000Z', NOW)).toBe('hace 2 d');
  });

  it('usa fecha corta a partir de una semana', () => {
    expect(relativeTime('2026-10-01T12:00:00.000Z', NOW)).toBe('01/10/2026');
  });
});
