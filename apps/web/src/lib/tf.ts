// Las temporalidades, con su nombre corto en español.

export const TFS = [
  '1m', '2m', '3m', '5m', '10m', '15m', '20m', '30m', '45m',
  '1h', '2h', '3h', '4h', '5h', '6h', '7h', '8h', '12h',
  '1d', '2d', '3d', '1w', '2w',
] as const;

export const TF_RAPIDAS = ['5m', '15m', '1h', '4h', '1d'] as const;

const MIN = 60_000;
export const HORA = 60 * MIN;
export const DIA = 24 * HORA;

export function tfMs(tf: string): number {
  const n = parseInt(tf, 10) || 1;
  const u = tf.slice(-1);
  return n * (u === 'm' ? MIN : u === 'h' ? HORA : u === 'd' ? DIA : 7 * DIA);
}

export function tfNombre(tf: string): string {
  const n = parseInt(tf, 10) || 1;
  const u = tf.slice(-1);
  return `${n} ${u === 'm' ? 'min' : u === 'h' ? 'h' : u === 'd' ? 'd' : 'sem'}`;
}

export const RANGOS = [
  { id: '12h', nombre: '12 h', ms: 12 * HORA },
  { id: '1d', nombre: '1 d', ms: DIA },
  { id: '3d', nombre: '3 d', ms: 3 * DIA },
  { id: '1s', nombre: '1 sem', ms: 7 * DIA },
  { id: '1m', nombre: '1 mes', ms: 30 * DIA },
  { id: '3m', nombre: '3 meses', ms: 90 * DIA },
] as const;

export const MAX_COLS = 800;
