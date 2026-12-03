import { BadRequestException, Controller, Get, Query } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { DIA, MIN } from '../common/tf';
import { entero, simbolo } from '../common/parse';
import { CASAS_CINTA, CASAS_VELAS, GRUPOS } from './casas';
import { CASAS_OI } from './oi';

// Para la web y clientes de lectura: el CVD por casa (minutos de 1 min, USD) y el OI.
// Paginado por (ts, venue): `next` = «ts:venue» de la última fila; null = no hay más.

// Binance va por cinta y por velas: un id por casa, sin repetir.
const CASAS = [...CASAS_VELAS, ...CASAS_CINTA].filter((c, i, a) => a.findIndex((x) => x.id === c.id) === i);
const IDS = CASAS.map((c) => c.id) as string[];

// Las 5 primeras columnas no cambian (los clientes viejos leen sólo esas); el resto es el detalle.
const COLS_CVD = ['venue', 'ts', 'buy', 'sell', 'delta', 'n', 'n_buy', 'n_sell', 'q_buy', 'q_sell', 'o', 'h', 'l', 'c',
  'max_buy', 'max_sell', 'med_buy', 'med_sell', 'big_buy', 'big_sell', 'fuente'];
const COLS_OI = ['venue', 'ts', 'oi', 'oi_coin', 'mark', 'funding'];

// Número o null (las columnas de detalle pueden faltar).
const nn = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

@Controller()
export class FlujoController {
  constructor(
    private readonly cfg: ConfigService,
    private readonly db: DbService,
  ) {}

  @Get('cvd/venues')
  venues() {
    return {
      cvd: CASAS.map((c) => ({ id: c.id, nombre: c.nombre })),
      grupos: GRUPOS,
      oi: CASAS_OI.map((nombre, venue) => ({ venue, nombre })),
      barMs: MIN,
    };
  }

  // GET /v1/cvd/hist?symbol&from&to[&venues=bin-spot,cb-spot][&after=ts:venue][&limit]
  // filas: COLS_CVD (venue, ts, buy, sell, delta y el detalle del minuto)
  @Get('cvd/hist')
  async cvd(@Query() q: Record<string, string | undefined>) {
    const to = entero(q.to, 'to', Date.now(), 0, 9e15);
    const from = entero(q.from, 'from', to - DIA, 0, 9e15);
    if (from >= to) throw new BadRequestException('«from» debe ser menor que «to».');
    const sym = simbolo(q.symbol, this.cfg.symbols);
    const limit = entero(q.limit, 'limit', 20_000, 100, 50_000);
    const pedidas = q.venues ? String(q.venues).split(',').map((s) => s.trim()).filter(Boolean) : IDS;
    const venues = pedidas.filter((v) => IDS.includes(v));
    if (!venues.length) throw new BadRequestException(`«venues» debe ser de: ${IDS.join(', ')}.`);

    let sql = `SELECT ${COLS_CVD.join(', ')} FROM venue_cvd
               WHERE symbol = ? AND bar_ms = ? AND ts >= ? AND ts < ? AND venue IN (${venues.map(() => '?').join(', ')})`;
    const args: (string | number)[] = [sym, MIN, from, to, ...venues];
    if (q.after) {
      const [t, v] = String(q.after).split(':');
      const ts = Number(t);
      if (!Number.isFinite(ts) || !v) throw new BadRequestException('«after» va como ts:venue.');
      sql += ' AND (ts > ? OR (ts = ? AND venue > ?))';
      args.push(ts, ts, v);
    }
    sql += ' ORDER BY ts, venue LIMIT ?';
    args.push(limit);
    const r = await this.db.filasDe<Record<string, unknown> & { venue: string; ts: number }>(sql, args);
    const rows = r.map((x) => [x.venue, ...COLS_CVD.slice(1).map((c) => nn(x[c]))]);
    const ult = r[r.length - 1];
    return {
      symbol: sym,
      barMs: MIN,
      from,
      to,
      columnas: COLS_CVD,
      rows,
      next: r.length === limit && ult ? `${Number(ult.ts)}:${ult.venue}` : null,
    };
  }

  // GET /v1/oi/hist?symbol&from&to[&after=ts:venue][&limit]   filas: COLS_OI
  @Get('oi/hist')
  async oi(@Query() q: Record<string, string | undefined>) {
    const to = entero(q.to, 'to', Date.now(), 0, 9e15);
    const from = entero(q.from, 'from', to - DIA, 0, 9e15);
    if (from >= to) throw new BadRequestException('«from» debe ser menor que «to».');
    const sym = simbolo(q.symbol, this.cfg.symbols);
    const limit = entero(q.limit, 'limit', 20_000, 100, 50_000);
    let sql = `SELECT ${COLS_OI.join(', ')} FROM venue_oi WHERE symbol = ? AND ts >= ? AND ts < ?`;
    const args: (string | number)[] = [sym, from, to];
    if (q.after) {
      const [t, v] = String(q.after).split(':').map(Number);
      if (!Number.isFinite(t) || !Number.isFinite(v)) throw new BadRequestException('«after» va como ts:venue.');
      sql += ' AND (ts > ? OR (ts = ? AND venue > ?))';
      args.push(t, t, v);
    }
    sql += ' ORDER BY ts, venue LIMIT ?';
    args.push(limit);
    const r = await this.db.filasDe<Record<string, unknown> & { venue: number; ts: number }>(sql, args);
    const ult = r[r.length - 1];
    return {
      symbol: sym,
      from,
      to,
      casas: CASAS_OI,
      columnas: COLS_OI,
      rows: r.map((x) => COLS_OI.map((c) => nn(x[c]))),
      next: r.length === limit && ult ? `${Number(ult.ts)}:${Number(ult.venue)}` : null,
    };
  }
}
