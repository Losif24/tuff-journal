// Las temporalidades, en un sitio.
// Lo grabado se guarda en tramos de 5 min y se resume a 15m, 1h, 4h y 1d;
// cualquier otra se arma al leer desde el resumen más grande que la divide.

export const MIN = 60_000;
export const HORA = 60 * MIN;
export const DIA = 24 * HORA;
export const SEMANA = 7 * DIA;
export const TRAMO_MS = 5 * MIN;

export const TFS = [
  '1m', '2m', '3m', '5m', '10m', '15m', '20m', '30m', '45m',
  '1h', '2h', '3h', '4h', '5h', '6h', '7h', '8h', '12h',
  '1d', '2d', '3d', '1w', '2w',
] as const;
export type Tf = (typeof TFS)[number];

export const RESUMENES = [
  { tf: '15m', ms: 15 * MIN },
  { tf: '1h', ms: HORA },
  { tf: '4h', ms: 4 * HORA },
  { tf: '1d', ms: DIA },
] as const;
export type Grano = { tf: '5m' | (typeof RESUMENES)[number]['tf']; ms: number };

export function tfMs(tf: string): number | null {
  if (!(TFS as readonly string[]).includes(tf)) return null;
  const n = parseInt(tf, 10);
  const u = tf.slice(-1);
  return n * (u === 'm' ? MIN : u === 'h' ? HORA : u === 'd' ? DIA : SEMANA);
}

// Las semanas empiezan el lunes 00:00 UTC, como las de Binance.
const LUNES = 4 * DIA;

export function bucket(t: number, ms: number): number {
  if (ms % SEMANA === 0) return Math.floor((t - LUNES) / ms) * ms + LUNES;
  return Math.floor(t / ms) * ms;
}

// La misma cuenta en SQL (enteros: SQLite trunca hacia cero, y t > 0).
export function bucketSql(col: string, ms: number): string {
  if (ms % SEMANA === 0) return `(((${col} - ${LUNES}) / ${ms}) * ${ms} + ${LUNES})`;
  return `((${col} / ${ms}) * ${ms})`;
}

// El resumen guardado del que se lee una temporalidad (null = bajo 5 min).
export function granoDe(ms: number): Grano | null {
  if (ms < TRAMO_MS) return null;
  let g: Grano = { tf: '5m', ms: TRAMO_MS };
  for (const r of RESUMENES) if (r.ms <= ms && ms % r.ms === 0) g = { tf: r.tf, ms: r.ms };
  return g;
}
