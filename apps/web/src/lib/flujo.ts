'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from './api';

// CVD y OI por casa (venue_cvd / venue_oi).  La API pagina con «next»: aquí
// se piden todas las páginas del rango y se devuelven las filas juntas.

export interface Casas {
  cvd: { id: string; nombre: string }[];
  grupos: Record<string, string[]>;
  oi: { venue: number; nombre: string }[];
  barMs: number;
}

// Orden de columnas de /cvd/hist y /oi/hist (ver apps/api/src/flujo/flujo.controller.ts).
export type FilaCvd = [
  venue: string, ts: number, buy: number, sell: number, delta: number,
  n: number | null, nBuy: number | null, nSell: number | null, qBuy: number | null, qSell: number | null,
  o: number | null, h: number | null, l: number | null, c: number | null,
  maxBuy: number | null, maxSell: number | null, medBuy: number | null, medSell: number | null,
  bigBuy: number | null, bigSell: number | null, fuente: number | null,
];
export type FilaOi = [venue: number, ts: number, oi: number, coin: number | null, mark: number | null, funding: number | null];

interface Pagina<F> {
  rows: F[];
  next: string | null;
}

export interface Hist<F> {
  filas: F[] | null;
  error: string | null;
  cargando: boolean;
  recarga: () => void;
}

// Pide `base` (sin «after») página a página; con `cadaMs` lo repite.
// Al cambiar `base` conserva lo último hasta que llega lo nuevo (sin parpadeo).
export function useHist<F>(base: string | null, cadaMs = 0): Hist<F> {
  const [filas, setFilas] = useState<F[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);
  const [vuelta, setVuelta] = useState(0);

  useEffect(() => {
    if (!base) return;
    const ctl = new AbortController();
    setCargando(true);
    (async () => {
      const todas: F[] = [];
      let after: string | null = null;
      for (let i = 0; i < 40; i++) {
        const r: Pagina<F> = await api<Pagina<F>>(`${base}&limit=50000${after ? `&after=${after}` : ''}`, { signal: ctl.signal });
        todas.push(...r.rows);
        if (!r.next) break;
        after = r.next;
      }
      return todas;
    })()
      .then((t) => {
        setFilas(t);
        setError(null);
      })
      .catch((e: unknown) => {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      })
      .finally(() => {
        if (!ctl.signal.aborted) setCargando(false);
      });
    return () => ctl.abort();
  }, [base, vuelta]);

  useEffect(() => {
    if (!base || !cadaMs) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setVuelta((v) => v + 1);
    }, cadaMs);
    return () => window.clearInterval(id);
  }, [base, cadaMs]);

  const recarga = useCallback(() => setVuelta((v) => v + 1), []);
  return { filas, error, cargando, recarga };
}

// ── Velas ──────────────────────────────────────────
// Cubos de `paso` = 2^n minutos anclados al reloj (floor(ts / paso)); el último
// es la vela viva.  Un cubo sin datos queda vacío (hueco), no se inventa.

export interface Vela {
  o: number;
  h: number;
  l: number;
  c: number;
}

export interface Rejilla {
  t0: number; // inicio del primer cubo
  paso: number; // ms por vela
  n: number; // velas
}

// 2^n minutos (tope 256) para que cada vela tenga al menos `minPx` px.
export function pasoVelas(minutos: number, anchoPx: number, minPx = 12): number {
  let k = 1;
  while (k < 256 && (anchoPx / (minutos / k)) < minPx) k *= 2;
  return k * 60_000;
}

export function rejilla(desde: number, hasta: number, paso: number): Rejilla {
  const a = Math.floor(desde / paso);
  return { t0: a * paso, paso, n: Math.max(1, Math.floor((hasta - 1) / paso) - a + 1) };
}

// Serie de puntos (ts, valor) → velas: o = cierre anterior (o el primer valor),
// h/l = extremos reales, c = último.  `base` pasa a % de cambio desde ese valor.
function aVelas(pts: [number, number][], r: Rejilla, base: number | null = null): (Vela | null)[] {
  const out: (Vela | null)[] = Array(r.n).fill(null);
  let prev: number | null = null;
  for (const [ts, v0] of pts) {
    const v = base ? ((v0 - base) / base) * 100 : v0;
    const i = Math.floor((ts - r.t0) / r.paso);
    if (i >= r.n) break;
    if (i < 0) {
      prev = v;
      continue;
    }
    const x = out[i];
    if (!x) {
      const o = prev ?? v;
      out[i] = { o, h: Math.max(o, v), l: Math.min(o, v), c: v };
    } else {
      x.h = Math.max(x.h, v);
      x.l = Math.min(x.l, v);
      x.c = v;
    }
    prev = v;
  }
  return out;
}

// CVD continuo (US$) desde el inicio de la rejilla: suma de los delta de cada
// minuto de las casas `ids` (una sola casa o el agregado).
export function cvdVelas(filas: FilaCvd[], ids: string[], r: Rejilla): (Vela | null)[] {
  const quiere = new Set(ids);
  const porMin = new Map<number, number>();
  for (const f of filas) {
    if (!quiere.has(f[0]) || f[1] < r.t0) continue;
    porMin.set(f[1], (porMin.get(f[1]) ?? 0) + f[4]);
  }
  let s = 0;
  const pts = [...porMin.entries()].sort((a, b) => a[0] - b[0]).map(([ts, d]): [number, number] => [ts, (s += d)]);
  return aVelas(pts, r);
}

// OI (US$) de las casas `venues`.  Con varias, la suma del último dato de cada
// una, desde que todas las que tienen datos ya empezaron.  `cambio` = % desde
// el primer valor de la rejilla.
export function oiVelas(filas: FilaOi[], venues: number[], r: Rejilla, cambio: boolean): (Vela | null)[] {
  const quiere = new Set(venues);
  const fs = filas.filter((f) => quiere.has(f[0]) && f[2] > 0).sort((a, b) => a[1] - b[1]);
  const pts: [number, number][] = [];
  if (venues.length === 1) {
    for (const f of fs) pts.push([f[1], f[2]]);
  } else {
    const empieza = new Map<number, number>();
    for (const f of fs) if (!empieza.has(f[0])) empieza.set(f[0], f[1]);
    const desde = Math.max(-Infinity, ...empieza.values());
    const ult = new Map<number, number>();
    for (let i = 0; i < fs.length; i++) {
      ult.set(fs[i][0], fs[i][2]);
      const ts = fs[i][1];
      if (ts < desde || (i + 1 < fs.length && fs[i + 1][1] === ts)) continue; // un punto por instante
      let t = 0;
      for (const v of ult.values()) t += v;
      pts.push([ts, t]);
    }
  }
  const base = cambio ? (pts.find((p) => p[0] >= r.t0)?.[1] ?? null) : null;
  return aVelas(pts, r, base);
}

export interface ResumenCvd {
  id: string;
  minutos: number;
  cinta: number;
  compras: number;
  ventas: number;
  delta: number;
  ops: number | null;
  ballenas: number | null;
  mayor: number | null;
}

export function resumenCvd(filas: FilaCvd[], ids: string[]): ResumenCvd[] {
  const r = new Map<string, ResumenCvd>(
    ids.map((id) => [id, { id, minutos: 0, cinta: 0, compras: 0, ventas: 0, delta: 0, ops: null, ballenas: null, mayor: null }]),
  );
  for (const f of filas) {
    const x = r.get(f[0]);
    if (!x) continue;
    x.minutos++;
    x.compras += f[2];
    x.ventas += f[3];
    x.delta += f[4];
    if (f[5] !== null) x.ops = (x.ops ?? 0) + f[5];
    if (f[20] === 1) {
      x.cinta++;
      x.ballenas = (x.ballenas ?? 0) + (f[18] ?? 0) - (f[19] ?? 0);
      const m = Math.max(f[14] ?? 0, f[15] ?? 0);
      if (m > 0) x.mayor = Math.max(x.mayor ?? 0, m);
    }
  }
  return [...r.values()];
}

export interface ResumenOi {
  venue: number;
  ultimo: number | null;
  cambio: number | null;
  coin: number | null;
  funding: number | null;
  ts: number | null;
}

export function resumenOi(filas: FilaOi[], venues: number[]): ResumenOi[] {
  const r = new Map<number, ResumenOi & { primero: number | null }>(
    venues.map((v) => [v, { venue: v, ultimo: null, cambio: null, coin: null, funding: null, ts: null, primero: null }]),
  );
  for (const f of filas) {
    const x = r.get(f[0]);
    if (!x || !(f[2] > 0)) continue;
    if (x.primero === null) x.primero = f[2];
    if (x.ts === null || f[1] >= x.ts) {
      x.ts = f[1];
      x.ultimo = f[2];
      if (f[3] !== null) x.coin = f[3];
      if (f[5] !== null) x.funding = f[5];
    }
  }
  return [...r.values()].map(({ primero, ...x }) => ({
    ...x,
    cambio: primero && x.ultimo !== null ? ((x.ultimo - primero) / primero) * 100 : null,
  }));
}
