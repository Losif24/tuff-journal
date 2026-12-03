import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { HORA, MIN } from '../common/tf';
import { diaDe, inicioDia, sumaDias } from '../common/zona';
import { mensaje } from '../common/parse';

// ── EL JOURNAL ───────────────────────────────────────────────────────────────
//  Un resumen por día (en la zona de JOURNAL_TZ) armado con lo grabado: precio,
//  cobertura, spread, liquidez a ±1 % y los muros que más pesaron.  Si ese día
//  no hubo grabador, sale del archivo de Binance (sin muros).  Más tus notas.

export type Fuente = 'libro' | 'archivo' | 'vacío';

export interface Muro {
  precio: number;
  usd: number;
}

export interface DiaJournal {
  symbol: string;
  day: string;
  fuente: Fuente;
  parcial: boolean;
  o: number | null;
  h: number | null;
  l: number | null;
  c: number | null;
  rangoPct: number | null;
  cambioPct: number | null;
  minutos: number;
  cobertura: number; // 0…1 del día
  spread: number | null;
  liqB: number | null;
  liqA: number | null;
  imb: number | null;
  muros: { b: Muro[]; a: Muro[] };
  actualizado: number;
}

export interface Nota {
  id: string;
  symbol: string;
  day: string;
  at: number | null;
  price: number | null;
  body: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

interface FilaNota {
  id: string;
  symbol: string;
  day: string;
  at: number | null;
  price: number | null;
  body: string;
  tags: string;
  created_at: number;
  updated_at: number;
}

interface FilaTramo {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  spread: number | null;
  liq_b: number | null;
  liq_a: number | null;
  mins: number;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

function aNota(r: FilaNota): Nota {
  return {
    id: String(r.id),
    symbol: String(r.symbol),
    day: String(r.day),
    at: num(r.at),
    price: num(r.price),
    body: String(r.body),
    tags: String(r.tags || '').split(',').filter(Boolean),
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  };
}

@Injectable()
export class JournalService {
  private readonly log = new Logger('Journal');
  private readonly repaso = new Map<string, number>();
  private readonly hoyCache = new Map<string, DiaJournal>();
  private error: string | null = null;

  constructor(
    private readonly cfg: ConfigService,
    private readonly db: DbService,
  ) {}

  get tz(): string {
    return this.cfg.journalTz;
  }

  hoy(): string {
    return diaDe(Date.now(), this.tz);
  }

  estado() {
    return { zona: this.tz, hoy: this.hoy(), error: this.error };
  }

  // ── Armar un día ───────────────────────────────────────────────────────────
  async arma(symbol: string, day: string): Promise<DiaJournal> {
    const ini = inicioDia(day, this.tz);
    const fin = inicioDia(sumaDias(day, 1), this.tz);
    const ahora = Date.now();
    const parcial = fin > ahora;
    const largo = Math.max(MIN, Math.min(fin, ahora) - ini);
    const base: DiaJournal = {
      symbol, day, fuente: 'vacío', parcial,
      o: null, h: null, l: null, c: null, rangoPct: null, cambioPct: null,
      minutos: 0, cobertura: 0, spread: null, liqB: null, liqA: null, imb: null,
      muros: { b: [], a: [] }, actualizado: ahora,
    };

    const tramos = await this.db.filasDe<FilaTramo>(
      'SELECT t, o, h, l, c, spread, liq_b, liq_a, mins FROM book_tramo WHERE symbol = ? AND t >= ? AND t < ? ORDER BY t',
      [symbol, ini, fin],
    );
    if (tramos.length) {
      let mins = 0, sp = 0, lb = 0, la = 0, h = -Infinity, l = Infinity;
      for (const r of tramos) {
        const m = Number(r.mins);
        mins += m;
        sp += Number(r.spread ?? 0) * m;
        lb += Number(r.liq_b ?? 0) * m;
        la += Number(r.liq_a ?? 0) * m;
        h = Math.max(h, Number(r.h));
        l = Math.min(l, Number(r.l));
      }
      const o = Number(tramos[0].o);
      const c = Number(tramos[tramos.length - 1].c);
      const liqB = lb / mins;
      const liqA = la / mins;
      return {
        ...base,
        fuente: 'libro',
        o, h, l, c,
        rangoPct: ((h - l) / l) * 100,
        cambioPct: ((c - o) / o) * 100,
        minutos: mins,
        cobertura: Math.min(1, (mins * MIN) / largo),
        spread: sp / mins,
        liqB, liqA,
        imb: liqB + liqA > 0 ? (liqB - liqA) / (liqB + liqA) : null,
        muros: await this.muros(symbol, ini, fin, mins),
      };
    }

    // Sin grabador ese día: lo que diga el archivo de Binance (cada 5 min).
    const [ag] = await this.db.filasDe<{ n: number; h: number; l: number; b1: number; a1: number }>(
      'SELECT COUNT(*) AS n, MAX(mid) AS h, MIN(mid) AS l, AVG(b1) AS b1, AVG(a1) AS a1 FROM depth_archive WHERE symbol = ? AND ts >= ? AND ts < ?',
      [symbol, ini, fin],
    );
    const n = Number(ag?.n ?? 0);
    if (!n) return base;
    const [pri] = await this.db.filasDe<{ mid: number }>(
      'SELECT mid FROM depth_archive WHERE symbol = ? AND ts >= ? AND ts < ? ORDER BY ts LIMIT 1',
      [symbol, ini, fin],
    );
    const [ult] = await this.db.filasDe<{ mid: number }>(
      'SELECT mid FROM depth_archive WHERE symbol = ? AND ts >= ? AND ts < ? ORDER BY ts DESC LIMIT 1',
      [symbol, ini, fin],
    );
    const o = Number(pri.mid);
    const c = Number(ult.mid);
    const h = Number(ag.h);
    const l = Number(ag.l);
    const liqB = num(ag.b1);
    const liqA = num(ag.a1);
    return {
      ...base,
      fuente: 'archivo',
      o, h, l, c,
      rangoPct: ((h - l) / l) * 100,
      cambioPct: ((c - o) / o) * 100,
      minutos: n * 5,
      cobertura: Math.min(1, (n * 5 * MIN) / largo),
      liqB, liqA,
      imb: liqB !== null && liqA !== null && liqB + liqA > 0 ? (liqB - liqA) / (liqB + liqA) : null,
    };
  }

  // Los 3 muros de cada lado con más USD de media en el día.  Las horas ya
  // resumidas se leen de `book_tf` (12 veces menos filas que los tramos).
  private async muros(symbol: string, ini: number, fin: number, mins: number): Promise<{ b: Muro[]; a: Muro[] }> {
    let corte = ini;
    if (ini % HORA === 0) {
      const [m] = await this.db.filasDe<{ t: number | null }>(
        "SELECT MAX(t) AS t FROM book_tf WHERE symbol = ? AND tf = '1h'",
        [symbol],
      );
      if (m?.t !== null && m?.t !== undefined) corte = Math.max(ini, Math.min(fin, Number(m.t) + HORA));
    }
    const filas = await this.db.filasDe<{ side: number; price: number; s: number }>(
      `SELECT side, price, SUM(s) AS s FROM (
         SELECT side, price, suma AS s FROM book_tf WHERE symbol = ? AND tf = '1h' AND t >= ? AND t < ?
         UNION ALL
         SELECT side, price, suma AS s FROM book_hist WHERE symbol = ? AND t >= ? AND t < ?
       ) GROUP BY side, price`,
      [symbol, ini, corte, symbol, corte, fin],
    );
    const lado = (s: number) =>
      filas
        .filter((r) => Number(r.side) === s)
        .map((r) => ({ precio: Number(r.price), usd: (Number(r.s) / mins) * Number(r.price) }))
        .sort((x, y) => y.usd - x.usd)
        .slice(0, 3);
    return { b: lado(0), a: lado(1) };
  }

  private async guarda(symbol: string, day: string): Promise<DiaJournal> {
    const d = await this.arma(symbol, day);
    await this.db.ejecuta(
      'INSERT OR REPLACE INTO journal_days(symbol, day, data, updated_at) VALUES (?, ?, ?, ?)',
      [symbol, day, JSON.stringify(d), d.actualizado],
    );
    return d;
  }

  // Hoy se calcula al pedirlo (con 60 s de memoria); no se guarda hasta cerrar.
  async deHoy(symbol: string): Promise<DiaJournal> {
    const hoy = this.hoy();
    const c = this.hoyCache.get(symbol);
    if (c && c.day === hoy && Date.now() - c.actualizado < 60_000) return c;
    const d = await this.arma(symbol, hoy);
    this.hoyCache.set(symbol, d);
    return d;
  }

  async dia(symbol: string, day: string): Promise<DiaJournal> {
    if (day === this.hoy()) return this.deHoy(symbol);
    const [r] = await this.db.filasDe<{ data: string }>(
      'SELECT data FROM journal_days WHERE symbol = ? AND day = ?',
      [symbol, day],
    );
    if (r) return JSON.parse(String(r.data)) as DiaJournal;
    if (day > this.hoy()) return this.arma(symbol, day);
    return this.guarda(symbol, day);
  }

  async reconstruye(symbol: string, day: string): Promise<DiaJournal> {
    if (day >= this.hoy()) {
      this.hoyCache.delete(symbol);
      return this.dia(symbol, day);
    }
    return this.guarda(symbol, day);
  }

  // El archivo trajo un día nuevo: los días que toca se vuelven a armar
  // (sólo los que no salieron del grabador).
  async olvida(symbol: string, dias: string[]): Promise<void> {
    for (const d of new Set(dias)) {
      await this.db.ejecuta(
        "DELETE FROM journal_days WHERE symbol = ? AND day = ? AND json_extract(data, '$.fuente') <> 'libro'",
        [symbol, d],
      );
    }
  }

  // Lo llama el resumidor cada minuto: los 3 últimos días cada hora (llegan
  // tramos tarde) y hasta 5 días que falten por vuelta.
  async ponAlDia(symbol: string): Promise<void> {
    try {
      const ahora = Date.now();
      const hoy = this.hoy();
      if (ahora - (this.repaso.get(symbol) ?? 0) >= HORA) {
        for (let n = 1; n <= 3; n++) await this.guarda(symbol, sumaDias(hoy, -n));
        this.repaso.set(symbol, ahora);
      }
      const limite = sumaDias(hoy, -Math.max(this.cfg.archiveDays, 30));
      const hechos = new Set(
        (await this.db.filasDe<{ day: string }>(
          'SELECT day FROM journal_days WHERE symbol = ? AND day >= ?',
          [symbol, limite],
        )).map((r) => String(r.day)),
      );
      let n = 0;
      for (let d = sumaDias(hoy, -4); d >= limite && n < 5; d = sumaDias(d, -1)) {
        if (hechos.has(d)) continue;
        await this.guarda(symbol, d);
        n++;
      }
      this.error = null;
    } catch (e) {
      this.error = mensaje(e);
      this.log.warn(`${symbol}: ${this.error}`);
    }
  }

  // ── La lista ───────────────────────────────────────────────────────────────
  async dias(symbol: string, antes: string | null, limite: number) {
    const hoy = this.hoy();
    const tope = antes && antes < hoy ? antes : hoy;
    const desde = sumaDias(tope, -(limite - 1));
    const guardados = new Map(
      (await this.db.filasDe<{ day: string; data: string }>(
        'SELECT day, data FROM journal_days WHERE symbol = ? AND day >= ? AND day <= ?',
        [symbol, desde, tope],
      )).map((r) => [String(r.day), JSON.parse(String(r.data)) as DiaJournal]),
    );
    const notas = new Map(
      (await this.db.filasDe<{ day: string; n: number }>(
        'SELECT day, COUNT(*) AS n FROM journal_notes WHERE symbol = ? AND day >= ? AND day <= ? GROUP BY day',
        [symbol, desde, tope],
      )).map((r) => [String(r.day), Number(r.n)]),
    );
    if (tope === hoy) guardados.set(hoy, await this.deHoy(symbol));

    const items: (DiaJournal & { notas: number })[] = [];
    for (let d = tope; d >= desde; d = sumaDias(d, -1)) {
      const g = guardados.get(d);
      const n = notas.get(d) ?? 0;
      if ((!g || g.fuente === 'vacío') && !n) continue;
      items.push({ ...(g ?? (await this.arma(symbol, d))), notas: n });
    }

    const [m] = await this.db.filasDe<{ d: string | null }>(
      `SELECT MIN(d) AS d FROM (
         SELECT MIN(day) AS d FROM journal_days WHERE symbol = ? AND json_extract(data, '$.fuente') <> 'vacío'
         UNION ALL SELECT MIN(day) FROM journal_notes WHERE symbol = ?)`,
      [symbol, symbol],
    );
    const primero = m?.d ? String(m.d) : null;
    return { items, siguiente: primero && primero < desde ? sumaDias(desde, -1) : null };
  }

  // La línea de precio del día (cada 5 min) para dibujarla en su ficha.
  async serie(symbol: string, day: string): Promise<[number, number][]> {
    const ini = inicioDia(day, this.tz);
    const fin = inicioDia(sumaDias(day, 1), this.tz);
    const libro = await this.db.filasDe<{ t: number; c: number }>(
      'SELECT t, c FROM book_tramo WHERE symbol = ? AND t >= ? AND t < ? ORDER BY t',
      [symbol, ini, fin],
    );
    if (libro.length) return libro.map((r) => [Number(r.t), Number(r.c)]);
    const arch = await this.db.filasDe<{ ts: number; mid: number }>(
      'SELECT ts, mid FROM depth_archive WHERE symbol = ? AND ts >= ? AND ts < ? ORDER BY ts',
      [symbol, ini, fin],
    );
    return arch.map((r) => [Number(r.ts), Number(r.mid)]);
  }

  // ── Notas ──────────────────────────────────────────────────────────────────
  async notasDe(symbol: string, day: string): Promise<Nota[]> {
    const filas = await this.db.filasDe<FilaNota>(
      'SELECT * FROM journal_notes WHERE symbol = ? AND day = ? ORDER BY COALESCE(at, created_at)',
      [symbol, day],
    );
    return filas.map(aNota);
  }

  async creaNota(n: { symbol: string; day: string; at: number | null; price: number | null; body: string; tags: string }): Promise<Nota> {
    const id = randomUUID();
    const ahora = Date.now();
    await this.db.ejecuta(
      'INSERT INTO journal_notes(id, symbol, day, at, price, body, tags, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, n.symbol, n.day, n.at, n.price, n.body, n.tags, ahora, ahora],
    );
    return this.nota(id);
  }

  async nota(id: string): Promise<Nota> {
    const [r] = await this.db.filasDe<FilaNota>('SELECT * FROM journal_notes WHERE id = ?', [id]);
    if (!r) throw new NotFoundException('Esa nota no existe.');
    return aNota(r);
  }

  async cambiaNota(id: string, c: { body?: string; tags?: string; price?: number | null; at?: number | null }): Promise<Nota> {
    const antes = await this.nota(id);
    await this.db.ejecuta(
      'UPDATE journal_notes SET body = ?, tags = ?, price = ?, at = ?, updated_at = ? WHERE id = ?',
      [
        c.body ?? antes.body,
        c.tags ?? antes.tags.join(','),
        c.price !== undefined ? c.price : antes.price,
        c.at !== undefined ? c.at : antes.at,
        Date.now(),
        id,
      ],
    );
    return this.nota(id);
  }

  async borraNota(id: string): Promise<void> {
    const n = await this.db.ejecuta('DELETE FROM journal_notes WHERE id = ?', [id]);
    if (!n) throw new NotFoundException('Esa nota no existe.');
  }
}
