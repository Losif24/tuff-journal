import { Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import type { InStatement } from '@libsql/client';
import WebSocket from 'ws';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { MIN } from '../common/tf';
import { mensaje } from '../common/parse';
import { CASAS_CINTA, CASAS_VELAS, type CasaCinta, type Operacion } from './casas';
import { configuraRelevo, estadoFapi, traeBinance } from './fapi';
import { CASAS_OI, OI_CON_FOTO, OI_CON_HISTORIA, oiAhora, oiHistoria, type PuntoOi } from './oi';

// ── GRABADOR DE CVD Y OI POR CASA ───────────────────────────────────────────
// Escribe en `venue_cvd` minutos de 1 min (bar_ms 60000) en USD,
// y el OI de sus 8 casas en `venue_oi`.
//  · Cinta (WebSocket): un minuto sólo se guarda si se escuchó ENTERO; un corte
//    deja hueco, nunca un minuto a medias.
//    Cada fila lleva todo el detalle del minuto (ver db/schema.ts).
//  · Binance: cinta aggTrade + velas de 1 min, que rellenan hacia atrás
//    FLUJO_RELLENO_DIAS y los minutos sin cinta (INSERT OR IGNORE: la cinta manda).

const BAR = MIN;
const GRACIA = 5_000; // espera a las operaciones rezagadas antes de cerrar el minuto
const MUDO = 60_000; // sin ningún mensaje en este tiempo = socket muerto
const TOPE_COLA = 60_000; // filas en espera si Turso falla
const TOPE_AVISOS = 200;

const MEDIANA = 10_000; // USD: desde aquí una operación es mediana…
const BALLENA = 100_000; // …y desde aquí, ballena

interface Cubo {
  buy: number;
  sell: number;
  nb: number;
  ns: number;
  qb: number;
  qs: number;
  o: number | null;
  h: number;
  l: number;
  c: number | null;
  to: number; // ms de la apertura y del cierre, por si llegan desordenadas
  tc: number;
  mxb: number;
  mxs: number;
  medb: number;
  meds: number;
  bigb: number;
  bigs: number;
}

const cuboVacio = (): Cubo => ({
  buy: 0, sell: 0, nb: 0, ns: 0, qb: 0, qs: 0, o: null, h: -Infinity, l: Infinity, c: null,
  to: Infinity, tc: -Infinity, mxb: 0, mxs: 0, medb: 0, meds: 0, bigb: 0, bigs: 0,
});

type Valor = string | number | null;

// Las columnas de venue_cvd y venue_oi en el orden en que se escriben.
const COLS_CVD =
  'venue_cvd(symbol, venue, bar_ms, ts, buy, sell, delta, n, n_buy, n_sell, q_buy, q_sell, o, h, l, c, ' +
  'max_buy, max_sell, med_buy, med_sell, big_buy, big_sell, fuente)';
const COLS_OI = 'venue_oi(symbol, venue, ts, oi, oi_coin, mark, funding)';

interface EstadoCinta {
  casa: CasaCinta;
  ws: WebSocket | null;
  conectado: boolean;
  desde: number | null; // primer minuto entero escuchado
  abierto: number; // el siguiente minuto por cerrar
  cubos: Map<number, Cubo>;
  ultimoMsg: number;
  intentos: number;
  reloj: NodeJS.Timeout | null;
  ping: NodeJS.Timeout | null;
  minutos: number;
  huecos: number;
  tarde: number;
  ultimoMinuto: number | null;
  error: string | null;
}

interface EstadoVelas {
  id: string;
  nombre: string;
  url: string;
  hasta: number | null; // siguiente vela por pedir
  ocupado: boolean;
  pausaHasta: number;
  proxima: number;
  minutos: number;
  ultimoMinuto: number | null;
  error: string | null;
}

export interface Aviso {
  t: number;
  nivel: 'info' | 'aviso' | 'error';
  casa: string | null;
  texto: string;
}

function texto(raw: WebSocket.RawData): string {
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  return Buffer.from(raw).toString('utf8');
}

@Injectable()
export class FlujoService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger('Flujo');
  private readonly sym: string;
  private readonly cintas: EstadoCinta[] = [];
  private readonly velas: EstadoVelas[] = [];
  private relojes: NodeJS.Timeout[] = [];
  private apagando = false;
  private cola: { sql: string; args: Valor[]; n: number }[] = [];
  private drenando = false;
  private errorEscritura: string | null = null;
  private descartadas = 0;
  private filasEscritas = 0;
  private oiMinuto = 0;
  private oiTramo = 0;
  private readonly oiEstado = CASAS_OI.map(() => ({ ultimo: null as number | null, ultHist: null as number | null, error: null as string | null }));
  private avisos: Aviso[] = [];

  constructor(
    private readonly cfg: ConfigService,
    private readonly db: DbService,
  ) {
    this.sym = cfg.symbols[0];
    configuraRelevo(cfg.relevoUrl, cfg.relevoToken);
  }

  async onModuleInit(): Promise<void> {
    if (!this.cfg.recorderOn || !this.cfg.flujoOn) {
      this.log.warn('FLUJO=off o RECORDER=off: no se graba el CVD por casa');
      return;
    }
    const ahora = Date.now();
    for (const casa of CASAS_CINTA) {
      this.cintas.push({
        casa,
        ws: null,
        conectado: false,
        desde: null,
        abierto: Math.floor(ahora / BAR) * BAR,
        cubos: new Map(),
        ultimoMsg: 0,
        intentos: 0,
        reloj: null,
        ping: null,
        minutos: 0,
        huecos: 0,
        tarde: 0,
        ultimoMinuto: null,
        error: null,
      });
    }
    for (const c of CASAS_VELAS) {
      this.velas.push({ ...c, hasta: null, ocupado: false, pausaHasta: 0, proxima: 0, minutos: 0, ultimoMinuto: null, error: null });
    }
    this.avisa('info', null, `CVD por casa encendido: ${[...this.velas, ...this.cintas.map((c) => c.casa)].map((c) => c.id).join(', ')}`);
    for (const e of this.cintas) this.conecta(e);
    this.relojes.push(setInterval(() => this.tick(), 1000));
    this.relojes.push(setInterval(() => void this.drena(), 30_000));
  }

  async onApplicationShutdown(): Promise<void> {
    this.apagando = true;
    for (const r of this.relojes) clearInterval(r);
    for (const e of this.cintas) {
      if (e.reloj) clearTimeout(e.reloj);
      if (e.ping) clearInterval(e.ping);
      e.ws?.terminate();
    }
    await this.drena();
  }

  // ── Lo que leen los demás ──────────────────────────────────────────────────
  estado() {
    const ahora = Date.now();
    return {
      activo: this.cintas.length + this.velas.length > 0,
      symbol: this.sym,
      rellenoDias: this.cfg.flujoRellenoDias,
      cvd: [
        ...this.velas.map((v) => ({
          id: v.id,
          nombre: v.nombre,
          fuente: 'velas 1m',
          conectado: v.error === null && v.hasta !== null,
          alDia: v.hasta !== null && ahora - v.hasta < 3 * BAR,
          hasta: v.hasta,
          minutos: v.minutos,
          ultimoMinuto: v.ultimoMinuto,
          error: v.error,
        })),
        ...this.cintas.map((e) => ({
          id: e.casa.id,
          nombre: e.casa.nombre,
          fuente: 'cinta',
          conectado: e.conectado,
          desde: e.desde,
          minutos: e.minutos,
          huecos: e.huecos,
          tarde: e.tarde,
          ultimoMinuto: e.ultimoMinuto,
          error: e.error,
        })),
      ],
      fapi: estadoFapi(),
      oi: CASAS_OI.map((nombre, venue) => ({ venue, nombre, historia: OI_CON_HISTORIA.includes(venue), foto: OI_CON_FOTO.includes(venue), ...this.oiEstado[venue] })),
      cola: this.cola.length,
      descartadas: this.descartadas,
      filasEscritas: this.filasEscritas,
      errorEscritura: this.errorEscritura,
      avisos: this.avisos.slice(-40),
    };
  }

  private avisa(nivel: Aviso['nivel'], casa: string | null, txt: string): void {
    this.avisos.push({ t: Date.now(), nivel, casa, texto: txt });
    if (this.avisos.length > TOPE_AVISOS) this.avisos.shift();
    if (nivel !== 'info') this.log.warn(`${casa ?? 'flujo'}: ${txt}`);
  }

  // ── Cinta ──────────────────────────────────────────────────────────────────
  private conecta(e: EstadoCinta): void {
    if (this.apagando) return;
    void (async () => {
      let url: string;
      try {
        url = typeof e.casa.url === 'string' ? e.casa.url : await e.casa.url();
      } catch (err) {
        this.reintenta(e, mensaje(err));
        return;
      }
      const ws = new WebSocket(url);
      e.ws = ws;
      ws.on('open', async () => {
        try {
          for (const m of await e.casa.suscribe()) ws.send(m);
        } catch (err) {
          e.error = mensaje(err);
          ws.terminate();
          return;
        }
        e.conectado = true;
        e.intentos = 0;
        e.error = null;
        e.ultimoMsg = Date.now();
        // Cuenta desde el primer minuto que empieza después de suscribirse.
        e.desde = Math.ceil((Date.now() + 2000) / BAR) * BAR;
        if (e.casa.ping) {
          const p = e.casa.ping;
          e.ping = setInterval(() => ws.readyState === WebSocket.OPEN && ws.send(p.mensaje), p.cada);
        }
        this.avisa('info', e.casa.id, 'Socket abierto');
      });
      ws.on('message', (raw) => this.mensajeCinta(e, raw));
      ws.on('error', (err: Error) => {
        e.error = err.message;
      });
      ws.on('close', () => {
        if (e.ws !== ws) return;
        this.cierra(e);
        this.reintenta(e, e.error ?? 'socket cerrado');
      });
    })();
  }

  private cierra(e: EstadoCinta): void {
    e.ws = null;
    e.conectado = false;
    e.desde = null; // lo que estaba a medias ya no está entero
    if (e.ping) clearInterval(e.ping);
    e.ping = null;
  }

  private reintenta(e: EstadoCinta, motivo: string): void {
    if (this.apagando) return;
    const espera = Math.min(60_000, 1000 * 2 ** e.intentos++);
    this.avisa('aviso', e.casa.id, `${motivo}; reconecto en ${Math.round(espera / 1000)} s`);
    e.reloj = setTimeout(() => this.conecta(e), espera);
  }

  private mensajeCinta(e: EstadoCinta, raw: WebSocket.RawData): void {
    e.ultimoMsg = Date.now();
    let ops: Operacion[] | null;
    try {
      ops = e.casa.lee(texto(raw));
    } catch {
      return;
    }
    if (!ops) return;
    for (const op of ops) {
      if (!Number.isFinite(op.t) || !Number.isFinite(op.usd) || op.usd <= 0) continue;
      const m = Math.floor(op.t / BAR) * BAR;
      if (m < e.abierto) {
        e.tarde++;
        continue;
      }
      let c = e.cubos.get(m);
      if (!c) e.cubos.set(m, (c = cuboVacio()));
      if (op.compra) {
        c.buy += op.usd;
        c.nb++;
        c.qb += op.q;
        c.mxb = Math.max(c.mxb, op.usd);
        if (op.usd >= BALLENA) c.bigb += op.usd;
        else if (op.usd >= MEDIANA) c.medb += op.usd;
      } else {
        c.sell += op.usd;
        c.ns++;
        c.qs += op.q;
        c.mxs = Math.max(c.mxs, op.usd);
        if (op.usd >= BALLENA) c.bigs += op.usd;
        else if (op.usd >= MEDIANA) c.meds += op.usd;
      }
      if (Number.isFinite(op.px) && op.px > 0) {
        if (op.t < c.to) {
          c.to = op.t;
          c.o = op.px;
        }
        if (op.t >= c.tc) {
          c.tc = op.t;
          c.c = op.px;
        }
        c.h = Math.max(c.h, op.px);
        c.l = Math.min(c.l, op.px);
      }
    }
  }

  // Cierra los minutos vencidos: completos → fila (también con 0); a medias → hueco.
  private cierraMinutos(e: EstadoCinta, ahora: number): void {
    const filas: Valor[][] = [];
    while (e.abierto + BAR + GRACIA <= ahora) {
      const m = e.abierto;
      const c = e.cubos.get(m) ?? cuboVacio();
      e.cubos.delete(m);
      if (e.conectado && e.desde !== null && e.desde <= m) {
        const hay = c.o !== null;
        filas.push([
          this.sym, e.casa.id, BAR, m, c.buy, c.sell, c.buy - c.sell,
          c.nb + c.ns, c.nb, c.ns, c.qb, c.qs,
          c.o, hay ? c.h : null, hay ? c.l : null, c.c,
          c.nb ? c.mxb : null, c.ns ? c.mxs : null, c.medb, c.meds, c.bigb, c.bigs, 1,
        ]);
        e.minutos++;
        e.ultimoMinuto = m;
      } else {
        e.huecos++;
      }
      e.abierto += BAR;
    }
    this.encola(COLS_CVD, filas, 'REPLACE');
  }

  // ── Binance por velas ──────────────────────────────────────────────────────
  private async velasDe(v: EstadoVelas): Promise<void> {
    v.ocupado = true;
    try {
      if (v.hasta === null) {
        const r = await this.db.filasDe<{ ts: number | null }>(
          'SELECT MAX(ts) AS ts FROM venue_cvd WHERE symbol = ? AND venue = ? AND bar_ms = ?',
          [this.sym, v.id, BAR],
        );
        const ult = r[0]?.ts == null ? null : Number(r[0].ts);
        const piso = Math.floor((Date.now() - this.cfg.flujoRellenoDias * 86_400_000) / BAR) * BAR;
        v.hasta = ult === null ? piso : Math.max(piso, ult + BAR);
      }
      const ahora = Date.now();
      const url = `${v.url}?symbol=${this.sym}&interval=1m&startTime=${v.hasta}&limit=1000`;
      const res = await traeBinance(url); // fapi: relevo si Binance veta la IP
      if (res.status === 418 || res.status === 429) {
        const s = Number(res.headers.get('retry-after')) || 300;
        v.pausaHasta = ahora + s * 1000;
        v.error = `Binance frena (HTTP ${res.status}); espero ${s} s`;
        this.avisa('aviso', v.id, v.error);
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const k = (await res.json()) as (string | number)[][];
      const filas: Valor[][] = [];
      for (const x of k) {
        const t = Number(x[0]);
        if (t + BAR > ahora) break; // sólo velas cerradas
        const q = Number(x[7]);
        const tb = Number(x[10]);
        const vb = Number(x[9]);
        // [abre, o, h, l, c, BTC, cierra, USD, operaciones, BTC tomador, USD tomador]
        filas.push([
          this.sym, v.id, BAR, t, tb, q - tb, 2 * tb - q,
          Number(x[8]), null, null, vb, Number(x[5]) - vb,
          Number(x[1]), Number(x[2]), Number(x[3]), Number(x[4]),
          null, null, null, null, null, null, 0,
        ]);
        v.hasta = t + BAR;
        v.ultimoMinuto = t;
      }
      v.minutos += filas.length;
      v.error = null;
      this.encola(COLS_CVD, filas, 'IGNORE');
      // Rellenando: la siguiente página enseguida; al día: al cerrar el minuto.
      v.proxima = filas.length >= 990 ? ahora + 2000 : Math.floor(ahora / BAR) * BAR + BAR + GRACIA;
    } catch (err) {
      v.error = mensaje(err);
      v.proxima = Date.now() + 30_000;
      this.avisa('aviso', v.id, `Velas fallaron: ${v.error}`);
    } finally {
      v.ocupado = false;
    }
  }

  // ── Interés abierto ────────────────────────────────────────────────────────
  // Foto de cada minuto (todas menos OKX, que sólo da 5 min) y, cada 5 min, la
  // historia de Binance, Bybit y OKX: rellena huecos sin pisar las fotos.
  // Primera historia tras arrancar: si en Turso faltan puntos de 5 min de los
  // últimos FLUJO_RELLENO_DIAS, se pide la ventana entera (IGNORE no duplica).
  private async oiFalta(venue: number): Promise<number | null> {
    const M5 = 5 * BAR;
    const piso = Math.floor((Date.now() - this.cfg.flujoRellenoDias * 86_400_000) / M5) * M5;
    const r = await this.db.filasDe<{ n: number }>(
      'SELECT COUNT(*) AS n FROM venue_oi WHERE symbol = ? AND venue = ? AND ts >= ? AND ts % 300000 = 0',
      [this.sym, venue, piso],
    );
    const esperados = Math.floor((Date.now() - piso) / M5);
    return Number(r[0]?.n ?? 0) < esperados * 0.97 ? piso : null;
  }

  private async oi(minuto: number, conHistoria: boolean): Promise<void> {
    const tareas: { venue: number; historia: boolean }[] = [];
    CASAS_OI.forEach((_, v) => {
      if (OI_CON_FOTO.includes(v)) tareas.push({ venue: v, historia: false });
      if (conHistoria && OI_CON_HISTORIA.includes(v)) tareas.push({ venue: v, historia: true });
    });
    const res = await Promise.allSettled(
      tareas.map(async (t): Promise<PuntoOi[]> => {
        if (t.historia) return oiHistoria(t.venue, this.oiEstado[t.venue].ultHist === null ? await this.oiFalta(t.venue) : null);
        const p = await oiAhora(t.venue, minuto);
        return p ? [p] : [];
      }),
    );
    const fotos: Valor[][] = [];
    const historia: Valor[][] = [];
    res.forEach((r, i) => {
      const { venue, historia: esHist } = tareas[i];
      const est = this.oiEstado[venue];
      if (r.status === 'rejected') {
        const msg = mensaje(r.reason);
        if (msg !== est.error) this.avisa('aviso', `oi-${CASAS_OI[venue]}`, msg);
        est.error = msg;
        return;
      }
      est.error = null;
      for (const p of r.value) {
        const fila = [this.sym, p.venue, p.ts, p.oi, p.coin ?? null, p.mark ?? null, p.funding ?? null];
        if (!esHist) fotos.push(fila);
        else if (est.ultHist === null || p.ts > est.ultHist) historia.push(fila); // trae 12 puntos: sólo los nuevos
        if (esHist) est.ultHist = Math.max(est.ultHist ?? 0, p.ts);
        est.ultimo = Math.max(est.ultimo ?? 0, p.ts);
      }
    });
    this.encola(COLS_OI, fotos, 'REPLACE');
    this.encola(COLS_OI, historia, 'IGNORE');
  }

  // ── Reloj ──────────────────────────────────────────────────────────────────
  private tick(): void {
    const ahora = Date.now();
    for (const e of this.cintas) {
      if (e.conectado && ahora - e.ultimoMsg > MUDO) {
        this.avisa('aviso', e.casa.id, `${Math.round(MUDO / 1000)} s sin mensajes: reconecto`);
        e.ws?.terminate(); // «close» reconecta
      }
      this.cierraMinutos(e, ahora);
    }
    for (const v of this.velas) if (!v.ocupado && ahora >= v.proxima && ahora >= v.pausaHasta) void this.velasDe(v);

    // OI: fotos cada minuto (a los 10 s) e historia de 5 min cada 5 min.
    const m = Math.floor(ahora / BAR) * BAR;
    if (ahora - m >= 10_000 && m !== this.oiMinuto) {
      this.oiMinuto = m;
      const tramo = Math.floor(ahora / (5 * BAR));
      const conHistoria = tramo !== this.oiTramo;
      this.oiTramo = tramo;
      void this.oi(m, conHistoria);
      void this.drena();
    }
  }

  // ── Escritura ──────────────────────────────────────────────────────────────
  // REPLACE = esta fuente manda; IGNORE = sólo rellena lo que no haya.
  private encola(destino: string, filas: Valor[][], modo: 'REPLACE' | 'IGNORE'): void {
    if (!filas.length) return;
    const n = filas[0].length;
    for (let i = 0; i < filas.length; i += 100) {
      const lote = filas.slice(i, i + 100);
      this.cola.push({
        sql: `INSERT OR ${modo} INTO ${destino} VALUES ` + lote.map(() => `(${Array(n).fill('?').join(', ')})`).join(', '),
        args: lote.flat(),
        n: lote.length,
      });
    }
    let filasEnCola = this.cola.reduce((s, x) => s + x.n, 0);
    while (filasEnCola > TOPE_COLA && this.cola.length) {
      const fuera = this.cola.shift()!;
      filasEnCola -= fuera.n;
      this.descartadas += fuera.n;
    }
  }

  private async drena(): Promise<void> {
    if (this.drenando || !this.cola.length) return;
    this.drenando = true;
    try {
      while (this.cola.length) {
        const lote = this.cola.slice(0, 20) as InStatement[];
        try {
          this.filasEscritas += await this.db.lote(lote);
        } catch (err) {
          const msg = mensaje(err);
          if (msg !== this.errorEscritura) this.avisa('error', null, `Escribir en Turso falló (${this.cola.length} lotes en cola): ${msg}`);
          this.errorEscritura = msg;
          return;
        }
        this.cola.splice(0, lote.length);
        if (this.errorEscritura) this.avisa('info', null, 'Turso vuelve a escribir');
        this.errorEscritura = null;
      }
    } finally {
      this.drenando = false;
    }
  }
}
