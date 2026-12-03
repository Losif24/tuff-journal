// Peticiones a la REST de futuros de Binance (fapi) con relevo.
// Si Binance veta la IP del servidor (403/418/429/451) o no responde, la misma
// ruta se pide al relevo de Vercel (otra IP) hasta que acabe el veto.

const MIN = 60_000;
const VETADO = [403, 418, 429, 451];

let relevo: { url: string; token: string } | null = null;
let vetoHasta = 0;
let motivo: string | null = null;
let via: 'directo' | 'relevo' = 'directo';

export function configuraRelevo(url: string, token: string): void {
  relevo = url && token ? { url, token } : null;
}

// Para /registro: por dónde va y por qué.
export function estadoFapi() {
  return { via, veto: vetoHasta > Date.now() ? vetoHasta : null, motivo, relevo: relevo !== null };
}

const pide = (url: string, init?: RequestInit) => fetch(url, { ...init, signal: AbortSignal.timeout(15_000) });

// Igual que fetch; si la URL es de fapi y Binance la veta, sale por el relevo.
export async function traeBinance(url: string, init?: RequestInit): Promise<Response> {
  const u = new URL(url);
  if (u.host !== 'fapi.binance.com') return pide(url, init);
  const ahora = Date.now();
  if (ahora >= vetoHasta) {
    try {
      const r = await pide(url, init);
      if (!VETADO.includes(r.status)) {
        via = 'directo';
        motivo = null;
        return r;
      }
      const ra = Number(r.headers.get('retry-after'));
      const propia = r.status === 403 || r.status === 451 ? 30 * MIN : 5 * MIN;
      vetoHasta = ahora + Math.max(propia, ra > 0 ? ra * 1000 + 5_000 : 0);
      motivo = `Binance responde HTTP ${r.status}`;
      if (!relevo) return r;
    } catch (err) {
      if (!relevo) throw err;
      vetoHasta = ahora + MIN;
      motivo = `Binance no responde (${(err as Error).message})`;
    }
  }
  if (!relevo) return pide(url, init);
  via = 'relevo';
  return pide(`${relevo.url}/api/fapi?ruta=${encodeURIComponent(u.pathname + u.search)}`, {
    headers: { 'x-tj-relevo': relevo.token },
  });
}
