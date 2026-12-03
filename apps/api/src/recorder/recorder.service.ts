import { BeforeApplicationShutdown, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import type { InStatement } from '@libsql/client';
import WebSocket from 'ws';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { HORA, MIN, TRAMO_MS } from '../common/tf';
import { mensaje } from '../common/parse';
import { LocalBook, type EventoLibro, type FotoLibro } from './local-book';
import { PASO_REL, centro, cuboDe, redondo } from './cubos';

// ── EL GRABADOR ──────────────────────────────────────────────────────────────
//  Un socket para todas las monedas.  Cada minuto se fotografía el libro
//  (±BAND_PCT, sólo lo completo) en cubos de 5 pb; cada 5 min el tramo se
//  escribe en Turso en `book_hist`.  Cada
//  segundo se calcula el «libro ahora» que la web recibe en vivo.

export interface Minuto {
  t: number;
  paso: number;
  mid: number;
  b: Map<number, number>;
  a: Map<number, number>;
}

export interface TramoAbierto {
  t: number;
  paso: number;
  mins: number;
  b: Map<number, number>;
  a: Map<number, number>;
  o: number;
  h: number;
  l: number;
  c: number;
  spread: number;
  liqB: number;
  liqA: number;
}

export interface Vivo {
  t: number;
  mid: number;
  bid: number;
  ask: number;
  spread: number;
  paso: number;
  bids: [number, number][]; // [precio, monedas], del mejor hacia abajo
  asks: [number, number][]; // del mejor hacia arriba
  liqB: number; // USD a −1 %
  liqA: number; // USD a +1 %
  imb: number; // (compras − ventas) / total, −1…1
  muros: { b: [number, number][]; a: [number, number][] };
  cubre: { b: number; a: number }; // % completo a cada lado
}

interface Estado {
  symbol: string;
  libro: LocalBook;
  // Refresco: se monta aparte y sólo sustituye al vivo si la foto llega;
  // si falla (veto de Binance), el libro de antes sigue grabando.
  nuevo: LocalBook | null;
  fotoEnVuelo: boolean;
  ultimaFoto: number;
  fotoProgramada: NodeJS.Timeout | null;
  ultimoEvento: number;
  resyncs: number;
  frenos: number; // 418/429 seguidos: cada uno dobla la espera
  via: 'directo' | 'relevo' | null; // por dónde llegó la última foto
  error: string | null;
  paso: number;
  minutoHecho: number;
  tramo: TramoAbierto | null;
  minutos: Minuto[];
  vivo: Vivo | null;
  cruzado: number;
  tramosEscritos: number;
  filasEscritas: number;
  eventos: number; // del socket desde el último tramo
}

const RESYNC_MS = 10 * MIN; // foto nueva: la cobertura sigue al precio
const ESPERA_FOTO_MS = 5_000; // como mucho una foto cada 5 s (peso 20)
const CORTA_MS = 5 * MIN; // libro corto: foto nueva como mucho cada 5 min
// Castigo de Binance: insistir durante el veto lo alarga (2 min → 3 días).
const FRENO_MIN_MS = 5 * MIN;
const FRENO_MAX_MS = 60 * MIN;
const SILENCIO_MS = 30_000;
const LEJOS_EXTRA = 0.03; // se guarda en memoria hasta BAND_PCT + 3 %
const TOPE_COLA = 600;

function nuevoEstado(symbol: string): Estado {
  return {
    symbol,
    libro: new LocalBook(),
    nuevo: null,
    fotoEnVuelo: false,
    ultimaFoto: 0,
    fotoProgramada: null,
    ultimoEvento: 0,
    resyncs: 0,
    frenos: 0,
    via: null,
    error: null,
    paso: 0,
    minutoHecho: 0,
    tramo: null,
    minutos: [],
    vivo: null,
    cruzado: 0,
    tramosEscritos: 0,
    filasEscritas: 0,
    eventos: 0,
  };
}

// Registro de eventos: de dónde llegó cada dato y qué pasó.  Sólo en memoria
// (los últimos TOPE_REGISTRO); la web lo pide por /status/registro.
export type Origen = 'binance' | 'relevo' | 'socket' | 'turso' | 'grabador';
export type Nivel = 'info' | 'aviso' | 'error';
export interface Apunte {
  id: number;
  t: number;
  nivel: Nivel;
  origen: Origen;
  symbol: string | null;
  texto: string;
  ms: number | null; // lo que tardó, si aplica
}
const TOPE_REGISTRO = 400;

// Un fallo de la foto con su propia espera antes de reintentar.
class Fallo extends Error {
  constructor(
    msg: string,
    readonly reintento: number,
    readonly origen: Origen = 'binance',
  ) {
    super(msg);
  }
}

function suma(m: Map<number, number>, k: number, q: number): void {
  m.set(k, (m.get(k) ?? 0) + q);
}

function texto(raw: WebSocket.RawData): string {
  if (Buffer.isBuffer(raw)) return raw.toString('utf8');
  if (Array.isArray(raw)) return Buffer.concat(raw).toString('utf8');
  return Buffer.from(raw).toString('utf8');
}

@Injectable()
export class RecorderService implements OnModuleInit, BeforeApplicationShutdown {
  private readonly log = new Logger('Grabador');
  private readonly estados = new Map<string, Estado>();
  private ws: WebSocket | null = null;
  private conectado = false;
  private intentos = 0;
  private ultimoMensaje = 0;
  private apagando = false;
  private relojes: NodeJS.Timeout[] = [];
  private reconexion: NodeJS.Timeout | null = null;
  private cola: { symbol: string; sentencias: InStatement[]; filas: number }[] = [];
  private drenando = false;
  private errorEscritura: string | null = null;
  private descartados = 0;
  private readonly arranque = Date.now();
  // Veto de Binance a la IP (418/429): hasta entonces, nada directo.  Sólo en
  // memoria: Render cambia de IP en cada despliegue y el veto viejo no aplica.
  private vetoHasta = 0;
  private frenosRelevo = 0;
  private registro: Apunte[] = [];
  private siguienteId = 1;

  constructor(
    private readonly cfg: ConfigService,
    private readonly db: DbService,
  ) {
    for (const s of cfg.symbols) this.estados.set(s, nuevoEstado(s));
  }

  onModuleInit(): void {
    if (!this.cfg.recorderOn) {
      this.log.warn('RECORDER=off: esta copia no graba');
      return;
    }
    const relevo = this.cfg.relevoUrl && this.cfg.relevoToken ? `relevo listo en ${this.cfg.relevoUrl.replace(/^https?:\/\//, '')}` : 'sin relevo';
    this.apunta('info', 'grabador', null, `Grabador encendido: ${this.cfg.symbols.join(', ')} · ±${this.cfg.bandPct} % · ${relevo}`);
    this.conecta();
    this.relojes.push(setInterval(() => this.tick(), 1000));
    this.relojes.push(setInterval(() => void this.drena(), 30_000));
  }

  // El tramo a medias no se escribe: al volver se empieza uno nuevo y las
  // filas de un tramo comparten siempre sus minutos.
  async beforeApplicationShutdown(): Promise<void> {
    this.apagando = true;
    for (const r of this.relojes) clearInterval(r);
    if (this.reconexion) clearTimeout(this.reconexion);
    for (const e of this.estados.values()) if (e.fotoProgramada) clearTimeout(e.fotoProgramada);
    this.ws?.terminate();
    await this.drena();
  }

  // ── Lo que leen los demás ──────────────────────────────────────────────────
  vivoDe(symbol: string): Vivo | null {
    const v = this.estados.get(symbol)?.vivo ?? null;
    return v && Date.now() - v.t < 10_000 ? v : null;
  }

  minutosDe(symbol: string, desde: number, hasta: number): Minuto[] {
    return (this.estados.get(symbol)?.minutos ?? []).filter((m) => m.t >= desde && m.t < hasta);
  }

  primerMinuto(symbol: string): number | null {
    return this.estados.get(symbol)?.minutos[0]?.t ?? null;
  }

  tramoAbiertoDe(symbol: string): TramoAbierto | null {
    return this.estados.get(symbol)?.tramo ?? null;
  }

  // Apuntes posteriores a `desde` (id), del más viejo al más nuevo.
  // `ultimo` menor que `desde` = el servidor se reinició: la web empieza de cero.
  registroDesde(desde: number): { ultimo: number; apuntes: Apunte[] } {
    const apuntes = desde > 0 ? this.registro.filter((a) => a.id > desde) : [...this.registro];
    return { ultimo: this.siguienteId - 1, apuntes };
  }

  private apunta(nivel: Nivel, origen: Origen, symbol: string | null, texto: string, ms: number | null = null): void {
    this.registro.push({ id: this.siguienteId++, t: Date.now(), nivel, origen, symbol, texto, ms });
    if (this.registro.length > TOPE_REGISTRO) this.registro.shift();
    const linea = `${symbol ? `${symbol}: ` : ''}${texto}${ms !== null ? ` (${ms} ms)` : ''}`;
    if (nivel === 'info') this.log.log(linea);
    else this.log.warn(linea);
  }

  estado() {
    const ahora = Date.now();
    return {
      activo: this.cfg.recorderOn,
      conectado: this.conectado,
      desde: this.arranque,
      cola: this.cola.length,
      vetoHasta: this.vetoHasta > ahora ? this.vetoHasta : null,
      relevo: !!(this.cfg.relevoUrl && this.cfg.relevoToken),
      descartados: this.descartados,
      errorEscritura: this.errorEscritura,
      monedas: [...this.estados.values()].map((e) => ({
        symbol: e.symbol,
        listo: e.libro.listo,
        ultimoEvento: e.ultimoEvento || null,
        segundosSinEventos: e.ultimoEvento ? Math.round((ahora - e.ultimoEvento) / 1000) : null,
        resyncs: e.resyncs,
        error: e.error,
        niveles: e.libro.bids.size + e.libro.asks.size,
        via: e.via,
        cubre: e.libro.listo ? (e.vivo?.cubre ?? null) : null,
        minutosEnMemoria: e.minutos.length,
        tramoAbierto: e.tramo ? { t: e.tramo.t, mins: e.tramo.mins } : null,
        tramosEscritos: e.tramosEscritos,
        filasEscritas: e.filasEscritas,
      })),
    };
  }

  // ── Socket ─────────────────────────────────────────────────────────────────
  private conecta(): void {
    if (this.apagando) return;
    const streams = this.cfg.symbols.map((s) => `${s.toLowerCase()}@depth@100ms`).join('/');
    const ws = new WebSocket(`${this.cfg.binanceWs}?streams=${streams}`);
    this.ws = ws;
    ws.on('open', () => {
      this.conectado = true;
      this.intentos = 0;
      this.ultimoMensaje = Date.now();
      this.apunta('info', 'socket', null, `Socket abierto con Binance (${new URL(this.cfg.binanceWs).host}): ${streams}`);
      for (const e of this.estados.values()) this.resync(e, 'socket nuevo');
    });
    ws.on('message', (raw: WebSocket.RawData) => this.mensaje(raw));
    ws.on('error', (err: Error) => this.apunta('aviso', 'socket', null, `Error del socket: ${err.message}`));
    ws.on('close', () => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.conectado = false;
      for (const e of this.estados.values()) e.libro.reinicia();
      if (this.apagando) return;
      const espera = Math.min(30_000, 1000 * 2 ** this.intentos++);
      this.apunta('aviso', 'socket', null, `Socket cerrado; reconecto en ${Math.round(espera / 1000)} s`);
      this.reconexion = setTimeout(() => this.conecta(), espera);
    });
  }

  private mensaje(raw: WebSocket.RawData): void {
    this.ultimoMensaje = Date.now();
    let m: { data?: EventoLibro };
    try {
      m = JSON.parse(texto(raw)) as { data?: EventoLibro };
    } catch {
      return;
    }
    const d = m.data;
    if (!d || d.e !== 'depthUpdate') return;
    const e = this.estados.get(d.s);
    if (!e) return;
    e.ultimoEvento = d.E;
    e.eventos++;
    if (e.nuevo) {
      const rn = e.nuevo.evento(d);
      if (rn === 'hueco') {
        e.nuevo = null;
        this.apunta('aviso', 'grabador', e.symbol, 'La foto nueva no encaja con el socket; se sigue con el libro de antes');
      } else if (e.nuevo.listo) {
        e.libro = e.nuevo;
        e.nuevo = null;
        this.apunta('info', 'grabador', e.symbol, `Libro renovado: ${e.libro.bids.size + e.libro.asks.size} niveles`);
        return;
      } else if (rn === 'espera') this.pideFoto(e);
    }
    const r = e.libro.evento(d);
    if (r === 'hueco') this.resync(e, 'falta un evento del socket');
    else if (r === 'espera') this.pideFoto(e);
  }

  // El libro se rompió (hueco, socket nuevo): se tira y se pide foto.
  private resync(e: Estado, motivo: string): void {
    this.apunta(motivo === 'socket nuevo' ? 'info' : 'aviso', 'grabador', e.symbol, `Libro reiniciado (${motivo}); se pide foto`);
    e.nuevo = null;
    e.libro.reinicia();
    e.resyncs++;
    this.pideFoto(e);
  }

  // Foto nueva para seguir al precio, sin tirar el libro que funciona.
  private refresca(e: Estado): void {
    if (e.nuevo || e.fotoEnVuelo || e.fotoProgramada) return;
    e.nuevo = new LocalBook();
    this.pideFoto(e);
  }

  private pideFoto(e: Estado): void {
    if (e.fotoEnVuelo || e.fotoProgramada || (e.nuevo ?? e.libro).listo) return;
    const espera = e.ultimaFoto + ESPERA_FOTO_MS - Date.now();
    if (espera > 0) {
      e.fotoProgramada = setTimeout(() => {
        e.fotoProgramada = null;
        this.pideFoto(e);
      }, espera);
      return;
    }
    void this.foto(e);
  }

  private async foto(e: Estado): Promise<void> {
    const libro = e.nuevo ?? e.libro;
    e.fotoEnVuelo = true;
    e.ultimaFoto = Date.now();
    try {
      const f = await this.pideLibro(e);
      // Entretanto se rompió y se reinició: ya pedirá la suya.
      if (libro !== (e.nuevo ?? e.libro)) return;
      const res = libro.foto(f);
      e.error = null;
      e.frenos = 0;
      if (libro === e.nuevo) {
        if (res === 'hueco') e.nuevo = null;
        else if (res === 'ok') {
          e.libro = libro;
          e.nuevo = null;
        }
        if (res === 'hueco') this.apunta('aviso', 'grabador', e.symbol, 'La foto de refresco llegó vieja; se sigue con el libro de antes');
      } else if (res === 'hueco') {
        e.fotoEnVuelo = false;
        this.resync(e, 'la foto llegó vieja');
      }
    } catch (err) {
      const reintento = err instanceof Fallo ? err.reintento : 15_000;
      const origen = err instanceof Fallo ? err.origen : 'binance';
      const refresco = libro === e.nuevo;
      e.fotoEnVuelo = false;
      if (refresco) {
        // Sólo era un refresco: el libro de antes sigue grabando.
        e.nuevo = null;
        e.error = `Foto del libro: ${mensaje(err)}. Sigue grabando con la foto anterior`;
      } else {
        e.error = `Foto del libro: ${mensaje(err)}`;
        if (!e.fotoProgramada) {
          e.fotoProgramada = setTimeout(() => {
            e.fotoProgramada = null;
            this.pideFoto(e);
          }, reintento);
        }
      }
      this.apunta(refresco ? 'aviso' : 'error', origen, e.symbol, e.error);
    } finally {
      e.fotoEnVuelo = false;
    }
  }

  // Directo a Binance.  Si veta la IP (418/429), no se insiste hasta que
  // acabe y, mientras, la foto se pide al relevo de Vercel (otra IP).
  private async pideLibro(e: Estado): Promise<FotoLibro> {
    const ahora = Date.now();
    if (ahora >= this.vetoHasta) {
      const url = `${this.cfg.binanceRest}/fapi/v1/depth?symbol=${e.symbol}&limit=1000`;
      const r = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (r.status === 451 || r.status === 403) {
        throw new Fallo(`Binance bloquea la IP de este servidor (HTTP ${r.status}): despliega la API en Europa o Asia`, 5 * MIN);
      }
      if (r.status !== 418 && r.status !== 429) {
        if (!r.ok) throw new Error(`HTTP ${r.status} de ${new URL(url).host}`);
        e.via = 'directo';
        return this.leeFoto(e, r, 'binance', `Foto directa de ${new URL(url).host}`, ahora);
      }
      // Retry-After manda; sin él, espera que se dobla en cada aviso.
      const ra = Number(r.headers.get('retry-after'));
      const propia = Math.min(FRENO_MAX_MS, FRENO_MIN_MS * 2 ** e.frenos++);
      this.vetoHasta = ahora + Math.max(propia, Number.isFinite(ra) && ra > 0 ? ra * 1000 + 5_000 : 0);
      this.apunta(
        'error',
        'binance',
        e.symbol,
        `Binance responde HTTP ${r.status}: veto de ${Math.ceil((this.vetoHasta - ahora) / MIN)} min${ra > 0 ? ` (Retry-After ${ra} s)` : ''}`,
      );
    }
    const resta = this.vetoHasta - ahora;
    const veto = `Binance veta la IP del servidor ${Math.ceil(resta / MIN)} min más`;
    if (!this.cfg.relevoUrl || !this.cfg.relevoToken) throw new Fallo(`${veto}; no hay relevo configurado`, resta);
    const inicio = Date.now();
    let r: Response;
    try {
      r = await fetch(`${this.cfg.relevoUrl}/api/libro?symbol=${e.symbol}&limit=1000`, {
        headers: { 'x-tj-relevo': this.cfg.relevoToken },
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new Fallo(`${veto}; el relevo no responde (${mensaje(err)})`, MIN, 'relevo');
    }
    if (r.status === 401) throw new Fallo(`${veto}; el relevo rechaza la firma: RELEVO_TOKEN distinto en API y Vercel`, 10 * MIN, 'relevo');
    if (r.status === 418 || r.status === 429) {
      const espera = Math.min(resta, FRENO_MAX_MS, FRENO_MIN_MS * 2 ** this.frenosRelevo++);
      throw new Fallo(`${veto}, y también al relevo (HTTP ${r.status})`, espera, 'relevo');
    }
    if (!r.ok) throw new Fallo(`${veto}; el relevo devolvió HTTP ${r.status}`, MIN, 'relevo');
    this.frenosRelevo = 0;
    e.via = 'relevo';
    // El relevo dice desde qué región de Vercel salió (fra1…).
    const region = r.headers.get('x-tj-region');
    const host = this.cfg.relevoUrl.replace(/^https?:\/\//, '');
    return this.leeFoto(e, r, 'relevo', `Foto por el relevo ${host}${region ? ` (${region})` : ''}`, inicio);
  }

  private async leeFoto(e: Estado, r: Response, origen: Origen, texto: string, inicio: number): Promise<FotoLibro> {
    const f = (await r.json()) as FotoLibro;
    const ms = Date.now() - inicio;
    const bytes = Number(r.headers.get('content-length')) || 0;
    const peso = bytes ? ` · ${Math.round(bytes / 1024)} KB` : '';
    this.apunta('info', origen, e.symbol, `${texto}: ${f.bids?.length ?? 0} compras + ${f.asks?.length ?? 0} ventas · id ${f.lastUpdateId}${peso}`, ms);
    return f;
  }

  // ── Cada segundo ───────────────────────────────────────────────────────────
  private tick(): void {
    const ahora = Date.now();
    if (this.conectado && ahora - this.ultimoMensaje > SILENCIO_MS) {
      this.apunta('aviso', 'socket', null, 'Binance lleva 30 s sin enviar nada: reconecto');
      this.ws?.terminate();
    }
    for (const e of this.estados.values()) {
      // Sin libro un buen rato: el tramo se cierra con lo que tenga.
      if (e.tramo && ahora >= e.tramo.t + TRAMO_MS + 90_000) this.cierraTramo(e);
      if (!e.libro.listo) continue;
      const best = e.libro.mejor();
      if (!best) {
        if (++e.cruzado >= 5) {
          e.cruzado = 0;
          this.resync(e, 'compras y ventas cruzadas 5 s');
        }
        continue;
      }
      e.cruzado = 0;
      const mid = (best.bid + best.ask) / 2;
      if (!(e.paso > 0)) e.paso = redondo(mid * PASO_REL);
      e.vivo = this.calculaVivo(e, ahora, mid, best);

      // El libro al cerrar cada minuto es el «ult» de ese minuto.
      const minuto = Math.floor(ahora / MIN) * MIN;
      if (!e.minutoHecho) e.minutoHecho = minuto;
      else if (minuto > e.minutoHecho) {
        this.muestrea(e, minuto - MIN, mid, best);
        e.minutoHecho = minuto;
      }

      const corta = e.libro.cubreAsk < mid * 1.001 || e.libro.cubreBid > mid * 0.999;
      if (ahora - e.ultimaFoto > RESYNC_MS || (corta && ahora - e.ultimaFoto > CORTA_MS)) this.refresca(e);
    }
  }

  private muestrea(e: Estado, t: number, mid: number, best: { bid: number; ask: number }): void {
    const libro = e.libro;
    const paso = e.paso;
    const banda = this.cfg.bandPct / 100;
    // Sólo cubos ENTEROS dentro de lo completo: ahí, ausente = cero.
    const loB = Math.max(mid * (1 - banda), libro.cubreBid);
    const hiA = Math.min(mid * (1 + banda), libro.cubreAsk);
    const kLoB = cuboDe(loB, paso);
    const kHiA = cuboDe(hiA, paso);
    const lo1 = mid * 0.99;
    const hi1 = mid * 1.01;
    const b = new Map<number, number>();
    const a = new Map<number, number>();
    let liqB = 0;
    let liqA = 0;
    for (const [p, q] of libro.bids) {
      if (p > best.bid) continue;
      if (p >= lo1) liqB += p * q;
      if (p < loB) continue;
      const k = cuboDe(p, paso);
      if (k > kLoB) suma(b, k, q);
    }
    for (const [p, q] of libro.asks) {
      if (p < best.ask) continue;
      if (p <= hi1) liqA += p * q;
      if (p > hiA) continue;
      const k = cuboDe(p, paso);
      if (k < kHiA) suma(a, k, q);
    }

    e.minutos.push({ t, paso, mid, b, a });
    const limite = Date.now() - this.cfg.memoryHours * HORA;
    while (e.minutos.length && e.minutos[0].t < limite) e.minutos.shift();
    libro.poda(mid, banda + LEJOS_EXTRA);

    const t5 = Math.floor(t / TRAMO_MS) * TRAMO_MS;
    if (e.tramo && e.tramo.t !== t5) this.cierraTramo(e);
    if (!e.tramo) {
      e.tramo = {
        t: t5, paso, mins: 0, b: new Map(), a: new Map(),
        o: mid, h: mid, l: mid, c: mid, spread: 0, liqB: 0, liqA: 0,
      };
    }
    const tr = e.tramo;
    tr.mins++;
    for (const [k, q] of b) suma(tr.b, k, q);
    for (const [k, q] of a) suma(tr.a, k, q);
    tr.h = Math.max(tr.h, mid);
    tr.l = Math.min(tr.l, mid);
    tr.c = mid;
    tr.spread += best.ask - best.bid;
    tr.liqB += liqB;
    tr.liqA += liqA;
  }

  private calculaVivo(e: Estado, ahora: number, mid: number, best: { bid: number; ask: number }): Vivo {
    const libro = e.libro;
    const paso = e.paso;
    const r = this.cfg.livePct / 100;
    const lo = Math.max(mid * (1 - r), libro.cubreBid);
    const hi = Math.min(mid * (1 + r), libro.cubreAsk);
    const b = new Map<number, number>();
    const a = new Map<number, number>();
    let liqB = 0;
    let liqA = 0;
    for (const [p, q] of libro.bids) {
      if (p > best.bid) continue;
      if (p >= mid * 0.99) liqB += p * q;
      if (p >= lo) suma(b, cuboDe(p, paso), q);
    }
    for (const [p, q] of libro.asks) {
      if (p < best.ask) continue;
      if (p <= mid * 1.01) liqA += p * q;
      if (p <= hi) suma(a, cuboDe(p, paso), q);
    }
    const bids = [...b].sort((x, y) => y[0] - x[0]).map(([k, q]): [number, number] => [centro(k, paso), q]);
    const asks = [...a].sort((x, y) => x[0] - y[0]).map(([k, q]): [number, number] => [centro(k, paso), q]);
    const muros = (l: [number, number][]) => [...l].sort((x, y) => y[0] * y[1] - x[0] * x[1]).slice(0, 3);
    return {
      t: ahora,
      mid,
      bid: best.bid,
      ask: best.ask,
      spread: best.ask - best.bid,
      paso,
      bids,
      asks,
      liqB,
      liqA,
      imb: liqB + liqA > 0 ? (liqB - liqA) / (liqB + liqA) : 0,
      muros: { b: muros(bids), a: muros(asks) },
      cubre: {
        // Si el precio salió de lo que trajo la foto, ese lado no cubre nada.
        b: libro.cubreBid > 0 ? Math.max(0, ((mid - libro.cubreBid) / mid) * 100) : 0,
        a: Number.isFinite(libro.cubreAsk) ? Math.max(0, ((libro.cubreAsk - mid) / mid) * 100) : 0,
      },
    };
  }

  // ── Escritura ──────────────────────────────────────────────────────────────
  private cierraTramo(e: Estado): void {
    const tr = e.tramo;
    e.tramo = null;
    if (!tr || tr.mins === 0) return;
    const filas: (string | number)[][] = [];
    for (const [k, s] of tr.b) if (s > 0) filas.push([e.symbol, tr.t, 0, centro(k, tr.paso), s, tr.mins]);
    for (const [k, s] of tr.a) if (s > 0) filas.push([e.symbol, tr.t, 1, centro(k, tr.paso), s, tr.mins]);
    const sentencias: InStatement[] = [];
    for (let i = 0; i < filas.length; i += 100) {
      const lote = filas.slice(i, i + 100);
      sentencias.push({
        sql:
          'INSERT OR REPLACE INTO book_hist(symbol, t, side, price, suma, mins) VALUES ' +
          lote.map(() => '(?, ?, ?, ?, ?, ?)').join(', '),
        args: lote.flat(),
      });
    }
    sentencias.push({
      sql:
        'INSERT OR REPLACE INTO book_tramo(symbol, t, o, h, l, c, spread, liq_b, liq_a, mins) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      args: [e.symbol, tr.t, tr.o, tr.h, tr.l, tr.c, tr.spread / tr.mins, tr.liqB / tr.mins, tr.liqA / tr.mins, tr.mins],
    });
    this.apunta(
      'info',
      'socket',
      e.symbol,
      `Tramo de ${tr.mins} min cerrado: ${e.eventos} eventos del socket · precio ${Math.round(tr.c)} · ${filas.length + 1} filas a Turso`,
    );
    e.eventos = 0;
    this.cola.push({ symbol: e.symbol, sentencias, filas: filas.length + 1 });
    if (this.cola.length > TOPE_COLA) {
      const fuera = this.cola.shift();
      this.descartados++;
      this.apunta('error', 'turso', fuera?.symbol ?? null, `Cola llena (${TOPE_COLA} tramos): se descarta el tramo más viejo`);
    }
    void this.drena();
  }

  // Si Turso falla, los tramos esperan en cola y se reintenta cada 30 s.
  private async drena(): Promise<void> {
    if (this.drenando) return;
    this.drenando = true;
    try {
      while (this.cola.length) {
        const x = this.cola[0];
        const inicio = Date.now();
        try {
          await this.db.lote(x.sentencias);
        } catch (err) {
          const msg = mensaje(err);
          // El mismo fallo cada 30 s se apunta una vez.
          if (msg !== this.errorEscritura) {
            this.apunta('error', 'turso', x.symbol, `Escribir falló (${this.cola.length} tramos en cola): ${msg}`);
          }
          this.errorEscritura = msg;
          return;
        }
        this.cola.shift();
        if (this.errorEscritura) this.apunta('info', 'turso', null, 'Turso vuelve a escribir');
        this.errorEscritura = null;
        this.apunta('info', 'turso', x.symbol, `Tramo de 5 min escrito: ${x.filas} filas`, Date.now() - inicio);
        const e = this.estados.get(x.symbol);
        if (e) {
          e.tramosEscritos++;
          e.filasEscritas += x.filas;
        }
      }
    } finally {
      this.drenando = false;
    }
  }
}
