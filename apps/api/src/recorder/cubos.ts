// Cubos de precio:
// paso = 5 pb del precio redondeado a 1·2·5·10 × 10^n; la fila guarda el centro.

export const PASO_REL = 0.0005;

export function redondo(x: number): number {
  if (!(x > 0)) return 1;
  const e = 10 ** Math.floor(Math.log10(x));
  const m = x / e;
  return e * (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10);
}

export function cuboDe(precio: number, paso: number): number {
  return Math.floor(precio / paso);
}

export function centro(k: number, paso: number): number {
  return Number(((k + 0.5) * paso).toPrecision(12));
}
