import { createHash, scrypt, timingSafeEqual } from 'node:crypto';

// Contraseña guardada como `scrypt:N:r:p:sal:hash` (base64).  Dos puntos y no
// `$` para que ninguna consola lo expanda al pegarlo.  Lo genera
// `npm run secretos` en la raíz del proyecto.

function deriva(clave: string, sal: Buffer, largo: number, N: number, r: number, p: number): Promise<Buffer> {
  return new Promise((ok, mal) =>
    scrypt(clave, sal, largo, { N, r, p, maxmem: 256 * N * r }, (e, k) => (e ? mal(e) : ok(k))),
  );
}

export async function verifica(clave: string, guardado: string): Promise<boolean> {
  const p = guardado.split(':');
  if (p.length !== 6 || p[0] !== 'scrypt') return false;
  const [N, r, par] = p.slice(1, 4).map(Number);
  if (![N, r, par].every((x) => Number.isInteger(x) && x > 0)) return false;
  const esperado = Buffer.from(p[5], 'base64');
  if (esperado.length < 16) return false;
  try {
    const k = await deriva(clave, Buffer.from(p[4], 'base64'), esperado.length, N, r, par);
    return timingSafeEqual(k, esperado);
  } catch {
    return false;
  }
}

// Compara dos textos en tiempo constante (también si tienen distinto largo).
export function iguales(a: string, b: string): boolean {
  if (!a || !b) return false;
  const x = createHash('sha256').update(a).digest();
  const y = createHash('sha256').update(b).digest();
  return timingSafeEqual(x, y);
}
