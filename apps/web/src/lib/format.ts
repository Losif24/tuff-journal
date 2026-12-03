// Cifras y fechas en español de Colombia.  La hora sale en la zona del
// equipo que mira (nunca UTC); los días del journal ya vienen por fecha.

const cache = new Map<string, Intl.NumberFormat>();
function nf(min: number, max: number): Intl.NumberFormat {
  const k = `${min}|${max}`;
  let f = cache.get(k);
  if (!f) {
    f = new Intl.NumberFormat('es-CO', { minimumFractionDigits: min, maximumFractionDigits: max });
    cache.set(k, f);
  }
  return f;
}

export function decimalesDe(p: number): number {
  const a = Math.abs(p);
  if (a >= 1000) return 1;
  if (a >= 100) return 2;
  if (a >= 1) return 3;
  return Math.min(8, Math.max(4, 2 - Math.floor(Math.log10(a || 1)) + 2));
}

export function precio(p: number | null | undefined): string {
  if (p === null || p === undefined || !Number.isFinite(p)) return '—';
  const d = decimalesDe(p);
  return nf(d, d).format(p);
}

const compacto = new Intl.NumberFormat('es-CO', { notation: 'compact', maximumFractionDigits: 1 });

// «1,2 M»; la unidad (US$) la pone quien lo muestra, en peso ligero.
export function usd(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return compacto.format(v);
}

export function numero(v: number | null | undefined, dec = 0): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return nf(dec, dec).format(v);
}

export function pct(v: number | null | undefined, dec = 2, signo = true): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const s = signo && v > 0 ? '+' : '';
  return `${s}${nf(dec, dec).format(v)} %`;
}

const fHora = new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false });
const fHoraSeg = new Intl.DateTimeFormat('es-CO', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
const fDiaMes = new Intl.DateTimeFormat('es-CO', { day: 'numeric', month: 'short' });
const fFechaHora = new Intl.DateTimeFormat('es-CO', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
});

export const hora = (t: number) => fHora.format(t);
export const horaSeg = (t: number) => fHoraSeg.format(t);
export const diaMes = (t: number) => fDiaMes.format(t).replace('.', '');
export const fechaHora = (t: number) => fFechaHora.format(t).replace('.', '');

// 'AAAA-MM-DD' → partes, sin que la zona del equipo mueva el día.
const fSemana = new Intl.DateTimeFormat('es-CO', { weekday: 'long', timeZone: 'UTC' });
const fMesLargo = new Intl.DateTimeFormat('es-CO', { month: 'long', timeZone: 'UTC' });
const fMesCorto = new Intl.DateTimeFormat('es-CO', { month: 'short', timeZone: 'UTC' });

export function partesDia(day: string) {
  const d = new Date(`${day}T12:00:00Z`);
  return {
    dia: d.getUTCDate(),
    mes: fMesCorto.format(d).replace('.', ''),
    mesLargo: fMesLargo.format(d),
    anio: d.getUTCFullYear(),
    semana: fSemana.format(d),
  };
}

export function sumaDias(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function hace(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h`;
  return `${Math.round(h / 24)} d`;
}
