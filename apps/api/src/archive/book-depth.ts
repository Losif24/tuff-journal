import { unzipSync } from 'fflate';

// Un día del archivo público de Binance (bookDepth, futuros USD-M):
// CSV `timestamp,percentage,depth,notional` cada ~30 s, acumulado a
// ±0,2/1/2/3/4/5 %.  Se resume en tramos de 5 min: medio de la
// franja de ±0,2 % (USD / monedas a cada lado) y media de cada banda.

export const BANDAS_PCT = [0.2, 1, 2, 3, 4, 5] as const;

export interface TramoArchivo {
  ts: number;
  mid: number;
  b: (number | null)[]; // USD acumulado por debajo, banda a banda
  a: (number | null)[]; // por encima
}

interface Foto {
  baseB: number[];
  baseA: number[];
  usdB: number[];
  usdA: number[];
}

function indice(pct: number): number {
  const x = Math.abs(pct);
  return BANDAS_PCT.findIndex((p) => Math.abs(p - x) < 1e-6);
}

export function tramosDelZip(zip: Uint8Array, dia0: number, pasoSeg = 300): TramoArchivo[] {
  let archivos: Record<string, Uint8Array>;
  try {
    archivos = unzipSync(zip);
  } catch {
    return [];
  }
  const nombre = Object.keys(archivos).find((n) => n.toLowerCase().endsWith('.csv'));
  if (!nombre) return [];
  const csv = new TextDecoder().decode(archivos[nombre]);

  const fotos = new Map<number, Foto>();
  const lineas = csv.split('\n');
  for (let i = 1; i < lineas.length; i++) {
    const c = lineas[i].trim().split(',');
    if (c.length < 4 || c[0].length < 19) continue;
    const t = c[0];
    const seg = Number(t.slice(11, 13)) * 3600 + Number(t.slice(14, 16)) * 60 + Number(t.slice(17, 19));
    const pct = Number(c[1]);
    const k = indice(pct);
    if (k < 0 || !Number.isFinite(seg)) continue;
    let f = fotos.get(seg);
    if (!f) {
      f = { baseB: Array(6).fill(0), baseA: Array(6).fill(0), usdB: Array(6).fill(0), usdA: Array(6).fill(0) };
      fotos.set(seg, f);
    }
    if (pct < 0) {
      f.baseB[k] = Number(c[2]);
      f.usdB[k] = Number(c[3]);
    } else {
      f.baseA[k] = Number(c[2]);
      f.usdA[k] = Number(c[3]);
    }
  }

  const tramos = new Map<number, { mid: number; n: number; b: number[]; a: number[]; nb: number[]; na: number[] }>();
  for (const [seg, f] of fotos) {
    if (!(f.baseB[0] > 0) || !(f.baseA[0] > 0)) continue;
    const k = Math.floor(seg / pasoSeg);
    let x = tramos.get(k);
    if (!x) {
      x = { mid: 0, n: 0, b: Array(6).fill(0), a: Array(6).fill(0), nb: Array(6).fill(0), na: Array(6).fill(0) };
      tramos.set(k, x);
    }
    x.mid += 0.5 * (f.usdB[0] / f.baseB[0] + f.usdA[0] / f.baseA[0]);
    x.n++;
    for (let i = 0; i < 6; i++) {
      if (f.usdB[i] > 0) {
        x.b[i] += f.usdB[i];
        x.nb[i]++;
      }
      if (f.usdA[i] > 0) {
        x.a[i] += f.usdA[i];
        x.na[i]++;
      }
    }
  }

  return [...tramos.entries()]
    .sort((p, q) => p[0] - q[0])
    .map(([k, x]) => ({
      ts: dia0 + k * pasoSeg * 1000,
      mid: x.mid / x.n,
      b: x.b.map((v, i) => (x.nb[i] ? v / x.nb[i] : null)),
      a: x.a.map((v, i) => (x.na[i] ? v / x.na[i] : null)),
    }));
}
