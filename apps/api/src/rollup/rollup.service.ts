import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { MIN, RESUMENES, bucket, bucketSql } from '../common/tf';
import { mensaje } from '../common/parse';
import { JournalService } from '../journal/journal.service';

// ── LOS RESÚMENES ────────────────────────────────────────────────────────────
//  Cada minuto pasa los tramos de 5 min ya cerrados (6 min de margen) a 15m,
//  1h, 4h y 1d en `book_tf`.  Lo hace la propia base con INSERT … SELECT;
//  como mucho 200 cubos por vuelta para no frenar al grabador.

const MARGEN = 6 * MIN;
const TOPE_CUBOS = 200;

@Injectable()
export class RollupService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger('Resúmenes');
  private readonly cursor = new Map<string, number>();
  private relojes: NodeJS.Timeout[] = [];
  private corriendo = false;
  private error: string | null = null;
  private ultimo: number | null = null;

  constructor(
    private readonly cfg: ConfigService,
    private readonly db: DbService,
    private readonly journal: JournalService,
  ) {}

  onModuleInit(): void {
    this.relojes.push(setTimeout(() => void this.tick(), 20_000));
    this.relojes.push(setInterval(() => void this.tick(), 60_000));
  }

  onApplicationShutdown(): void {
    for (const r of this.relojes) clearTimeout(r);
  }

  estado() {
    const hasta: Record<string, Record<string, number>> = {};
    for (const [k, v] of this.cursor) {
      const [s, tf] = k.split('|');
      (hasta[s] ??= {})[tf] = v;
    }
    return { ultimo: this.ultimo, error: this.error, hasta };
  }

  async tick(): Promise<void> {
    if (this.corriendo) return;
    this.corriendo = true;
    try {
      for (const s of this.cfg.symbols) {
        for (const r of RESUMENES) await this.resume(s, r.tf, r.ms);
        await this.journal.ponAlDia(s);
      }
      this.error = null;
      this.ultimo = Date.now();
    } catch (e) {
      this.error = mensaje(e);
      this.log.warn(this.error);
    } finally {
      this.corriendo = false;
    }
  }

  private async resume(symbol: string, tf: string, ms: number): Promise<void> {
    const clave = `${symbol}|${tf}`;
    let desde = this.cursor.get(clave);
    if (desde === undefined) {
      const [m] = await this.db.filasDe<{ t: number | null }>(
        'SELECT MAX(t) AS t FROM book_tf WHERE symbol = ? AND tf = ?',
        [symbol, tf],
      );
      if (m?.t !== null && m?.t !== undefined) desde = Number(m.t) + ms;
      else {
        const [p] = await this.db.filasDe<{ t: number | null }>(
          'SELECT MIN(t) AS t FROM book_tramo WHERE symbol = ?',
          [symbol],
        );
        if (p?.t === null || p?.t === undefined) return;
        desde = bucket(Number(p.t), ms);
      }
    }
    const hasta = Math.min(bucket(Date.now() - MARGEN, ms), desde + TOPE_CUBOS * ms);
    if (hasta <= desde) {
      this.cursor.set(clave, desde);
      return;
    }
    const B = bucketSql('h.t', ms);
    await this.db.ejecuta(
      `INSERT OR REPLACE INTO book_tf(symbol, tf, t, side, price, suma, mins)
       SELECT h.symbol, ?, ${B} AS b, h.side, h.price, SUM(h.suma), m.n
       FROM book_hist h
       JOIN (SELECT ${bucketSql('t', ms)} AS b, SUM(mins) AS n
             FROM book_tramo WHERE symbol = ? AND t >= ? AND t < ? GROUP BY 1) m
         ON m.b = ${B}
       WHERE h.symbol = ? AND h.t >= ? AND h.t < ?
       GROUP BY b, h.side, h.price`,
      [tf, symbol, desde, hasta, symbol, desde, hasta],
    );
    this.cursor.set(clave, hasta);
  }

  // Hasta dónde hay resumen de `tf` (lo de después se lee de los tramos).
  async resumidoHasta(symbol: string, tf: string, ms: number): Promise<number | null> {
    const c = this.cursor.get(`${symbol}|${tf}`);
    if (c !== undefined) return c;
    const [m] = await this.db.filasDe<{ t: number | null }>(
      'SELECT MAX(t) AS t FROM book_tf WHERE symbol = ? AND tf = ?',
      [symbol, tf],
    );
    return m?.t !== null && m?.t !== undefined ? Number(m.t) + ms : null;
  }
}
