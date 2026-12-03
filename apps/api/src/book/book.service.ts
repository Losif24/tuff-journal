import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { RecorderService } from '../recorder/recorder.service';
import { RollupService } from '../rollup/rollup.service';
import { TRAMO_MS, bucket, bucketSql, granoDe, tfMs } from '../common/tf';
import { centro } from '../recorder/cubos';

// ── EL HEATMAP ───────────────────────────────────────────────────────────────
//  Columnas = velas de la temporalidad pedida; filas = franjas de precio.
//  Cada celda = USD medio puesto en esa franja durante la vela.  Fino: lo
//  grabado (resumen + tramos + tramo abierto + minutos en memoria).  Grueso:
//  el archivo de Binance, sólo en columnas sin grabación.

export const MAX_COLS = 800;
const PCT = [0.2, 1, 2, 3, 4, 5];

export interface HeatmapPedido {
  symbol: string;
  tf: string;
  from: number | null;
  to: number | null;
  filas: number;
  zoom: number;
  pmin: number | null;
  pmax: number | null;
}

export interface Heatmap {
  symbol: string;
  tf: string;
  colMs: number;
  from: number;
  to: number;
  cols: number;
  filas: number;
  pLo: number | null;
  pHi: number | null;
  fine: number[]; // de 4 en 4: columna, lado (0 compra, 1 venta), fila, USD
  coarse: number[];
  mids: (number | null)[]; // cierre de cada columna
  opens: (number | null)[]; // apertura, máximo y mínimo: las velas sobre el mapa
  highs: (number | null)[];
  lows: (number | null)[];
  mins: number[];
  tipo: number[]; // 0 nada, 1 libro, 2 archivo
  scale: { fine: number; coarse: number };
  ahora: number;
}

interface FilaBin {
  c: number;
  side: number;
  f: number;
  u: number;
}

function p99(v: number[]): number {
  if (!v.length) return 0;
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.99))];
}

@Injectable()
export class BookService {
  constructor(
    private readonly cfg: ConfigService,
    private readonly db: DbService,
    private readonly rec: RecorderService,
    private readonly rollup: RollupService,
  ) {}

  async heatmap(q: HeatmapPedido): Promise<Heatmap> {
    const colMs = tfMs(q.tf);
    if (!colMs) throw new BadRequestException(`Temporalidad «${q.tf}» desconocida.`);
    const ahora = Date.now();
    const to = bucket(Math.min(q.to ?? ahora, ahora), colMs) + colMs;
    let from = bucket(q.from ?? to - 200 * colMs, colMs);
    if (from >= to) from = to - colMs;
    if ((to - from) / colMs > MAX_COLS) from = to - MAX_COLS * colMs;
    const cols = Math.round((to - from) / colMs);
    const col = (t: number) => Math.floor((bucket(t, colMs) - from) / colMs);
    const sym = q.symbol;

    const mins = new Array<number>(cols).fill(0);
    const mids = new Array<number | null>(cols).fill(null);
    const opens = new Array<number | null>(cols).fill(null);
    const highs = new Array<number | null>(cols).fill(null);
    const lows = new Array<number | null>(cols).fill(null);
    // Vela de la columna: la primera apertura, máx/mín acumulados, el último cierre.
    const vela = (c: number, o: number, h: number, l: number, cl: number) => {
      if (!(o > 0 && h > 0 && l > 0 && cl > 0)) return;
      if (opens[c] === null) opens[c] = o;
      highs[c] = Math.max(highs[c] ?? h, h);
      lows[c] = Math.min(lows[c] ?? l, l);
      mids[c] = cl;
    };
    // usd acumulado por celda antes de dividir entre minutos
    const acum = new Map<number, number>();
    const clave = (c: number, side: number, f: number) => (c * 2 + side) * 4096 + f;
    const pon = (c: number, side: number, f: number, u: number) => {
      if (c < 0 || c >= cols || f < 0 || f >= q.filas) return;
      const k = clave(c, side, f);
      acum.set(k, (acum.get(k) ?? 0) + u);
    };

    // 1) Minutos y medios de cada columna (de la línea de tramos).
    const corto = colMs < TRAMO_MS;
    let memIni = to; // bajo 5 min: desde aquí manda la memoria del grabador
    if (corto) {
      const p = this.rec.primerMinuto(sym);
      if (p !== null) memIni = Math.max(from, Math.ceil(p / TRAMO_MS) * TRAMO_MS);
    }
    const tramos = await this.db.filasDe<{ t: number; o: number; h: number; l: number; c: number; mins: number }>(
      'SELECT t, o, h, l, c, mins FROM book_tramo WHERE symbol = ? AND t >= ? AND t < ? ORDER BY t',
      [sym, corto ? Math.floor(from / TRAMO_MS) * TRAMO_MS : from, corto ? memIni : to],
    );
    const reparte = (t: number, fn: (c: number, frac: number) => void) => {
      // Un tramo de 5 min repartido entre las columnas que toca.
      if (!corto) return fn(col(t), 1);
      for (let x = bucket(t, colMs); x < t + TRAMO_MS; x += colMs) {
        const lo = Math.max(x, t);
        const hi = Math.min(x + colMs, t + TRAMO_MS);
        if (hi > lo) fn(Math.floor((x - from) / colMs), (hi - lo) / TRAMO_MS);
      }
    };
    for (const r of tramos) {
      reparte(Number(r.t), (c, frac) => {
        if (c < 0 || c >= cols) return;
        mins[c] += Number(r.mins) * frac;
        mids[c] = Number(r.c);
        vela(c, Number(r.o), Number(r.h), Number(r.l), Number(r.c));
      });
    }
    const minutos = corto ? this.rec.minutosDe(sym, memIni, to) : [];
    for (const m of minutos) {
      const c = col(m.t);
      if (c < 0 || c >= cols) continue;
      mins[c] += 1;
      mids[c] = m.mid;
      vela(c, m.mid, m.mid, m.mid, m.mid);
    }
    const abierto = !corto ? this.rec.tramoAbiertoDe(sym) : null;
    if (abierto && abierto.t >= from && abierto.t < to && abierto.mins > 0) {
      const c = col(abierto.t);
      mins[c] += abierto.mins;
      mids[c] = abierto.c;
      vela(c, abierto.o, abierto.h, abierto.l, abierto.c);
    }

    // 2) El archivo de Binance (para columnas sin grabación y para medios).
    const paso = Math.max(colMs, TRAMO_MS);
    const arch = await this.db.filasDe<Record<string, number>>(
      `SELECT ${bucketSql('ts', paso)} AS c, AVG(mid) AS mid,
              AVG(b02) AS b0, AVG(b1) AS b1, AVG(b2) AS b2, AVG(b3) AS b3, AVG(b4) AS b4, AVG(b5) AS b5,
              AVG(a02) AS a0, AVG(a1) AS a1, AVG(a2) AS a2, AVG(a3) AS a3, AVG(a4) AS a4, AVG(a5) AS a5
       FROM depth_archive WHERE symbol = ? AND ts >= ? AND ts < ? GROUP BY 1`,
      [sym, Math.floor(from / TRAMO_MS) * TRAMO_MS, to],
    );
    const archCols = new Map<number, Record<string, number>>();
    for (const r of arch) {
      const t0 = Number(r.c);
      for (let x = Math.max(t0, from); x < t0 + paso && x < to; x += colMs) {
        const c = Math.floor((x - from) / colMs);
        if (c >= 0 && c < cols && !archCols.has(c)) archCols.set(c, r);
      }
    }
    for (const [c, r] of archCols) {
      if (mids[c] !== null || !r.mid) continue;
      const m = Number(r.mid);
      vela(c, m, m, m, m); // el archivo sólo trae el medio: vela plana
    }
    // `some` y no `every`: `every` hace que TypeScript crea que `mids` es sólo null.
    if (!mids.some((m) => m !== null)) {
      const v = this.rec.vivoDe(sym);
      if (v) vela(cols - 1, v.mid, v.mid, v.mid, v.mid);
    }

    // 3) El rango de precio.
    let pLo: number | null = null;
    let pHi: number | null = null;
    if (q.pmin !== null && q.pmax !== null && q.pmin > 0 && q.pmax > q.pmin) {
      pLo = q.pmin;
      pHi = q.pmax;
    } else {
      // Con mechas: el rango abarca máximos y mínimos, no sólo los cierres.
      const v = [...mids, ...highs, ...lows].filter((m): m is number => m !== null && m > 0);
      if (v.length) {
        let mn = Infinity;
        let mx = -Infinity;
        for (const x of v) {
          if (x < mn) mn = x;
          if (x > mx) mx = x;
        }
        pLo = mn * (1 - q.zoom / 100);
        pHi = mx * (1 + q.zoom / 100);
      }
    }
    const base: Heatmap = {
      symbol: sym, tf: q.tf, colMs, from, to, cols, filas: q.filas, pLo, pHi,
      fine: [], coarse: [], mids, opens, highs, lows, mins: mins.map((m) => Math.round(m * 100) / 100),
      tipo: new Array<number>(cols).fill(0), scale: { fine: 0, coarse: 0 }, ahora,
    };
    if (pLo === null || pHi === null) return base;
    const lo = pLo;
    const hi = pHi;
    const ancho = (hi - lo) / q.filas;
    const fila = (p: number) => Math.floor((p - lo) / ancho);

    // 4) Lo grabado, ya agrupado por la base en (columna, lado, fila).
    const binSql = (tabla: string, extra: string, colExpr: string) =>
      `SELECT ${colExpr} AS c, side, CAST((price - ?) / ? AS INTEGER) AS f, SUM(suma * price) AS u
       FROM ${tabla} WHERE symbol = ? ${extra} AND t >= ? AND t < ? AND price >= ? AND price < ?
       GROUP BY 1, 2, 3`;
    if (!corto) {
      const g = granoDe(colMs)!;
      let corte = from;
      if (g.tf !== '5m') {
        const h = await this.rollup.resumidoHasta(sym, g.tf, g.ms);
        if (h !== null) corte = Math.max(from, Math.min(to, h));
      }
      const leer = async (tabla: string, extra: string, args: string[], a: number, b: number) => {
        if (b <= a) return;
        const filas = await this.db.filasDe<FilaBin>(binSql(tabla, extra, bucketSql('t', colMs)), [
          lo, ancho, sym, ...args, a, b, lo, hi,
        ]);
        for (const r of filas) pon(Math.floor((Number(r.c) - from) / colMs), Number(r.side), Number(r.f), Number(r.u));
      };
      await leer('book_tf', 'AND tf = ?', [g.tf], from, corte);
      await leer('book_hist', '', [], corte, to);
      if (abierto && abierto.t >= from && abierto.t < to) {
        const c = col(abierto.t);
        for (const [side, mapa] of [[0, abierto.b], [1, abierto.a]] as const) {
          for (const [k, s] of mapa) {
            const p = centro(k, abierto.paso);
            const f = fila(p);
            if (f >= 0 && f < q.filas) pon(c, side, f, s * p);
          }
        }
      }
    } else {
      const a = Math.floor(from / TRAMO_MS) * TRAMO_MS;
      if (memIni > a) {
        const filas = await this.db.filasDe<FilaBin>(binSql('book_hist', '', 't'), [
          lo, ancho, sym, a, memIni, lo, hi,
        ]);
        for (const r of filas) {
          reparte(Number(r.c), (c, frac) => pon(c, Number(r.side), Number(r.f), Number(r.u) * frac));
        }
      }
      for (const m of minutos) {
        const c = col(m.t);
        for (const [side, mapa] of [[0, m.b], [1, m.a]] as const) {
          for (const [k, s] of mapa) {
            const p = centro(k, m.paso);
            const f = fila(p);
            if (f >= 0 && f < q.filas) pon(c, side, f, s * p);
          }
        }
      }
    }
    const usdFino: number[] = [];
    for (const [k, u] of acum) {
      const f = k % 4096;
      const cs = Math.floor(k / 4096);
      const c = Math.floor(cs / 2);
      const side = cs % 2;
      if (!(mins[c] > 0) || !(u > 0)) continue;
      const usd = u / mins[c];
      base.fine.push(c, side, f, Math.round(usd));
      usdFino.push(usd);
      base.tipo[c] = 1;
    }

    // 5) Grueso: anillos acumulados del archivo repartidos por solape.
    const usdGrueso: number[] = [];
    const celdas = new Map<number, number>();
    for (const [c, r] of archCols) {
      if (base.tipo[c] === 1 || mins[c] > 0) continue;
      const mid = Number(r.mid);
      if (!(mid > 0)) continue;
      for (const side of [0, 1]) {
        let prev = 0;
        let prevPct = 0;
        for (let i = 0; i < PCT.length; i++) {
          const v = r[(side ? 'a' : 'b') + i];
          if (v === null || v === undefined) continue;
          const anillo = Math.max(0, Number(v) - prev);
          const p1 = side ? mid * (1 + prevPct / 100) : mid * (1 - PCT[i] / 100);
          const p2 = side ? mid * (1 + PCT[i] / 100) : mid * (1 - prevPct / 100);
          prev = Number(v);
          prevPct = PCT[i];
          if (!(anillo > 0) || p2 <= lo || p1 >= hi) continue;
          const f1 = Math.max(0, fila(p1));
          const f2 = Math.min(q.filas - 1, fila(p2));
          for (let f = f1; f <= f2; f++) {
            const a = Math.max(p1, lo + f * ancho);
            const b = Math.min(p2, lo + (f + 1) * ancho);
            if (b <= a) continue;
            const k = clave(c, side, f);
            celdas.set(k, (celdas.get(k) ?? 0) + (anillo * (b - a)) / (p2 - p1));
          }
        }
      }
      base.tipo[c] = 2;
    }
    for (const [k, usd] of celdas) {
      const f = k % 4096;
      const cs = Math.floor(k / 4096);
      base.coarse.push(Math.floor(cs / 2), cs % 2, f, Math.round(usd));
      usdGrueso.push(usd);
    }
    base.scale = { fine: Math.round(p99(usdFino)), coarse: Math.round(p99(usdGrueso)) };
    return base;
  }

  // ── Para clientes externos: las filas de `book_hist` tal cual, por páginas ──────
  // `abierto`: en la última página va también el tramo que se está grabando
  // (mins < 5, provisional).  El cliente lo sustituye cuando llega cerrado.
  async hist(symbol: string, from: number, to: number, despues: string | null, limite: number, abierto = false) {
    type Fila = { t: number; side: number; price: number; suma: number; mins: number };
    let filas: Fila[];
    if (despues) {
      const [t, side, price] = despues.split(':').map(Number);
      if (![t, side, price].every(Number.isFinite)) throw new BadRequestException('«after» debe ir como t:lado:precio.');
      filas = await this.db.filasDe<Fila>(
        `SELECT t, side, price, suma, mins FROM book_hist
         WHERE symbol = ? AND t < ? AND (t, side, price) > (?, ?, ?) AND t >= ?
         ORDER BY t, side, price LIMIT ?`,
        [symbol, to, t, side, price, from, limite],
      );
    } else {
      filas = await this.db.filasDe<Fila>(
        'SELECT t, side, price, suma, mins FROM book_hist WHERE symbol = ? AND t >= ? AND t < ? ORDER BY t, side, price LIMIT ?',
        [symbol, from, to, limite],
      );
    }
    const rows = filas.map((r) => [Number(r.t), Number(r.side), Number(r.price), Number(r.suma), Number(r.mins)]);
    const u = rows[rows.length - 1];
    const next = rows.length === limite && u ? `${u[0]}:${u[1]}:${u[2]}` : null;
    const tr = abierto && !next ? this.rec.tramoAbiertoDe(symbol) : null;
    if (tr && tr.mins > 0 && tr.t >= from && tr.t < to) {
      for (const [k, s] of tr.b) if (s > 0) rows.push([tr.t, 0, centro(k, tr.paso), s, tr.mins]);
      for (const [k, s] of tr.a) if (s > 0) rows.push([tr.t, 1, centro(k, tr.paso), s, tr.mins]);
    }
    return { symbol, from, to, rows, next };
  }

  vivo(symbol: string) {
    return { symbol, ahora: Date.now(), vivo: this.rec.vivoDe(symbol) };
  }
}
