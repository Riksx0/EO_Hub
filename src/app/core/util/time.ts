/** Texto corto de antigüedad para fechas ISO 8601: «recién», «hace 5 min», «hace 2 h»… */
export function relativeTime(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) {
    return '';
  }

  const time = Date.parse(iso);
  if (Number.isNaN(time)) {
    return '';
  }

  const seconds = Math.max(0, Math.round((now - time) / 1000));
  if (seconds < 60) {
    return 'recién';
  }

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) {
    return `hace ${minutes} min`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `hace ${hours} h`;
  }

  const days = Math.floor(hours / 24);
  if (days < 7) {
    return `hace ${days} d`;
  }

  const date = new Date(time);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()}`;
}

/**
 * Vencimiento de una orden de ESI: `issued` + `duration`.
 *
 * Ojo: ESI expresa `duration` en **días** (90 = 90 días), no en horas.
 */
export function orderExpiry(issued: string, durationDays: number): string {
  const time = Date.parse(issued);
  if (Number.isNaN(time)) {
    return '';
  }
  return new Date(time + (durationDays || 0) * 24 * 60 * 60 * 1000).toISOString();
}

/**
 * Tiempo restante corto para vencimientos futuros: «12 d 3 h», «5 h», «20 min».
 * Si la fecha ya pasó devuelve «vencida».
 */
export function timeLeft(iso: string | null | undefined, now = Date.now()): string {
  if (!iso) {
    return '';
  }

  const time = Date.parse(iso);
  if (Number.isNaN(time)) {
    return '';
  }

  const seconds = Math.round((time - now) / 1000);
  if (seconds <= 0) {
    return 'vencida';
  }

  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  if (days >= 1) {
    return hours > 0 ? `${days} d ${hours} h` : `${days} d`;
  }
  if (hours >= 1) {
    return `${hours} h`;
  }

  const minutes = Math.floor(seconds / 60);
  return minutes >= 1 ? `${minutes} min` : '< 1 min';
}

/** Fecha y hora local legible: «24/10/2026 03:12». */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return '';
  }
  const time = Date.parse(iso);
  if (Number.isNaN(time)) {
    return '';
  }
  const date = new Date(time);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${day}/${month}/${date.getFullYear()} ${hours}:${minutes}`;
}
