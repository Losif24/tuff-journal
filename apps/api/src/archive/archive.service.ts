import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { InStatement } from '@libsql/client';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { DIA, HORA } from '../common/tf';
import { mensaje } from '../common/parse';
import { diaDe } from '../common/zona';
import { JournalService } from '../journal/journal.service';
import { tramosDelZip } from './book-depth';

// ── HISTORIA DEL ARCHIVO DE BINANCE ──────────────────────────────────────────
//  Rellena `depth_archive` con los días que faltan (hasta ARCHIVE_DAYS) y
//  vuelve cada 6 h por el de ayer (Binance lo publica al día siguiente).
//  Un día «no publicado» de hace más de 3 días se marca y no se pide más.

type Resultado = 'ok' | 'no' | 'red';

interface EstadoMoneda {
  hechos: number;
  pendientes: number;
  sinArchivo: boolean;
  error: string | null;
  ultimaRonda: number | null;
}

@Injectable()
export class ArchiveService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger('Archivo');
  private readonly estados = new Map<string, EstadoMoneda>();
  private relojes: NodeJS.Timeout[] = [];
  private corriendo = false;

  constructor(
    private readonly cfg: ConfigService,
    private readonly db: DbService,
    private readonly journal: JournalService,
  ) {
    for (const s of cfg.symbols) {
      this.estados.set(s, { hechos: 0, pendientes: 0, sinArchivo: false, error: null, ultimaRonda: null });
    }
  }

  onModuleInit(): void {
    if (this.cfg.archiveDays <= 0) return;
    this.relojes.push(setTimeout(() => void this.ronda(), 10_000));
    this.relojes.push(setInterval(() => void this.ronda(), 6 * HORA));
  }

  onApplicationShutdown(): void {
    for (const r of this.relojes) clearTimeout(r);
  }

  estado() {
    return { dias: this.cfg.archiveDays, monedas: [...this.estados].map(([symbol, e]) => ({ symbol, ...e })) };
  }

  async ronda(): Promise<void> {
    if (this.corriendo) return;
    this.corriendo = true;
    try {
      for (const s of this.cfg.symbols) await this.rondaDe(s);
    } finally {
      this.corriendo = false;
    }
  }

  private async rondaDe(symbol: string): Promise<void> {
    const st = this.estados.get(symbol)!;
    if (st.sinArchivo) return;
    const hoy0 = Math.floor(Date.now() / DIA) * DIA;
    const desde = hoy0 - this.cfg.archiveDays * DIA;
    try {
      const hechos = new Set(
        (await this.db.filasDe<{ day: number }>(
          'SELECT day FROM depth_archive_days WHERE symbol = ? AND day >= ?',
          [symbol, desde],
        )).map((r) => Number(r.day)),
      );
      const dias: number[] = [];
      for (let d = hoy0 - DIA; d >= desde; d -= DIA) if (!hechos.has(d)) dias.push(d);
      st.hechos = hechos.size;
      st.pendientes = dias.length;
      let oks = 0;
      let viejosSin = 0;
      for (let i = 0; i < dias.length; i += 2) {
        const lote = dias.slice(i, i + 2);
        const res = await Promise.all(lote.map((d) => this.dia(symbol, d, hoy0)));
        for (let j = 0; j < res.length; j++) {
          if (res[j] === 'ok') {
            oks++;
            st.hechos++;
          }
          if (res[j] === 'no' && lote[j] < hoy0 - 3 * DIA) viejosSin++;
        }
        st.pendientes = Math.max(0, dias.length - i - lote.length);
        if (res.includes('red')) {
          st.error = 'Sin red hacia data.binance.vision; se reintenta en la próxima ronda';
          return;
        }
        // Tres días viejos sin publicar y ninguno bueno: no está en USD-M.
        if (oks === 0 && viejosSin >= 3) {
          st.sinArchivo = true;
          st.error = `${symbol} no tiene archivo en futuros USD-M`;
          return;
        }
      }
      st.error = null;
    } catch (e) {
      st.error = mensaje(e);
      this.log.warn(`${symbol}: ${st.error}`);
    } finally {
      st.ultimaRonda = Date.now();
    }
  }

  private async dia(symbol: string, d: number, hoy0: number): Promise<Resultado> {
    const fecha = new Date(d).toISOString().slice(0, 10);
    const url = `https://data.binance.vision/data/futures/um/daily/bookDepth/${symbol}/${symbol}-bookDepth-${fecha}.zip`;
    const marca = async (filas: number) =>
      this.db.ejecuta('INSERT OR REPLACE INTO depth_archive_days(symbol, day, rows) VALUES (?, ?, ?)', [symbol, d, filas]);
    let r: Response;
    try {
      r = await fetch(url, { signal: AbortSignal.timeout(60_000) });
    } catch {
      return 'red';
    }
    if (r.status >= 400 && r.status < 500) {
      if (d < hoy0 - 3 * DIA) await marca(0);
      return 'no';
    }
    if (!r.ok) return 'red';
    const tramos = tramosDelZip(new Uint8Array(await r.arrayBuffer()), d);
    if (!tramos.length) {
      if (d < hoy0 - 3 * DIA) await marca(0);
      return 'no';
    }
    const sentencias: InStatement[] = [];
    for (let i = 0; i < tramos.length; i += 50) {
      const lote = tramos.slice(i, i + 50);
      sentencias.push({
        sql:
          'INSERT OR REPLACE INTO depth_archive(symbol, ts, mid, b02, b1, b2, b3, b4, b5, a02, a1, a2, a3, a4, a5) VALUES ' +
          lote.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', '),
        args: lote.flatMap((x) => [symbol, x.ts, x.mid, ...x.b, ...x.a]),
      });
    }
    sentencias.push({
      sql: 'INSERT OR REPLACE INTO depth_archive_days(symbol, day, rows) VALUES (?, ?, ?)',
      args: [symbol, d, tramos.length],
    });
    await this.db.lote(sentencias);
    // Un día UTC toca dos días del journal (su zona no es UTC).
    await this.journal.olvida(symbol, [diaDe(d, this.cfg.journalTz), diaDe(d + DIA - 1, this.cfg.journalTz)]);
    return 'ok';
  }
}
