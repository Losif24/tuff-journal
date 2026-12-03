// Días del journal en la zona horaria del usuario (JOURNAL_TZ), nunca en UTC.

const formatos = new Map<string, Intl.DateTimeFormat>();

function formato(tz: string): Intl.DateTimeFormat {
  let f = formatos.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    formatos.set(tz, f);
  }
  return f;
}

function partes(t: number, tz: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of formato(tz).formatToParts(new Date(t))) if (p.type !== 'literal') out[p.type] = Number(p.value);
  return out;
}

// Cuánto va la zona por delante de UTC en el instante t (ms).
export function desfase(t: number, tz: string): number {
  const p = partes(t, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(t / 1000) * 1000;
}

export function diaDe(t: number, tz: string): string {
  const p = partes(t, tz);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

// 00:00 del día `dia` (AAAA-MM-DD) en la zona, en ms UTC.  Dos pasadas por
// si el cambio de hora cae cerca.
export function inicioDia(dia: string, tz: string): number {
  const [y, m, d] = dia.split('-').map(Number);
  const base = Date.UTC(y, m - 1, d);
  const t = base - desfase(base, tz);
  return base - desfase(t, tz);
}

export function sumaDias(dia: string, n: number): string {
  const [y, m, d] = dia.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export const DIA_RE = /^\d{4}-\d{2}-\d{2}$/;
