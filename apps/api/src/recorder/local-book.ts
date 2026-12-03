// El libro de futuros USD-M de Binance, mantenido en memoria con el
// procedimiento oficial: foto REST (1000 niveles) + diferencias `@depth@100ms`.
// En futuros cada evento se valida con `pu` == `u` del anterior (no con la
// regla de spot); si no cuadra, hueco → se pide otra foto.

export interface EventoLibro {
  e: string;
  E: number;
  s: string;
  U: number;
  u: number;
  pu: number;
  b: [string, string][];
  a: [string, string][];
}

export interface FotoLibro {
  lastUpdateId: number;
  bids: [string, string][];
  asks: [string, string][];
}

export type Resultado = 'ok' | 'espera' | 'hueco';

const TOPE_BUFFER = 4000;

export class LocalBook {
  readonly bids = new Map<number, number>();
  readonly asks = new Map<number, number>();
  listo = false;
  // Hasta dónde el libro es COMPLETO (lo que trajo la foto).  Fuera de eso,
  // un precio sin órdenes no es «cero», es que no se sabe.
  cubreBid = 0;
  cubreAsk = Number.POSITIVE_INFINITY;
  private ultimoU = 0;
  private buffer: EventoLibro[] = [];
  private fotoL = 0;
  private esperaPrimero = false;

  reinicia(): void {
    this.bids.clear();
    this.asks.clear();
    this.listo = false;
    this.buffer = [];
    this.esperaPrimero = false;
    this.cubreBid = 0;
    this.cubreAsk = Number.POSITIVE_INFINITY;
  }

  evento(e: EventoLibro): Resultado {
    if (this.listo) {
      if (e.pu !== this.ultimoU) return 'hueco';
      this.aplica(e);
      return 'ok';
    }
    if (this.esperaPrimero) {
      if (e.u < this.fotoL) return 'espera';
      if (e.U <= this.fotoL && e.u >= this.fotoL) {
        this.aplica(e);
        this.listo = true;
        this.esperaPrimero = false;
        return 'ok';
      }
      return 'hueco';
    }
    if (this.buffer.length >= TOPE_BUFFER) return 'hueco';
    this.buffer.push(e);
    return 'espera';
  }

  foto(f: FotoLibro): Resultado {
    this.bids.clear();
    this.asks.clear();
    let minB = Number.POSITIVE_INFINITY;
    let maxA = 0;
    for (const [p, q] of f.bids) {
      const px = Number(p);
      const qty = Number(q);
      if (qty > 0) this.bids.set(px, qty);
      if (px < minB) minB = px;
    }
    for (const [p, q] of f.asks) {
      const px = Number(p);
      const qty = Number(q);
      if (qty > 0) this.asks.set(px, qty);
      if (px > maxA) maxA = px;
    }
    this.cubreBid = Number.isFinite(minB) ? minB : 0;
    this.cubreAsk = maxA > 0 ? maxA : Number.POSITIVE_INFINITY;
    this.fotoL = f.lastUpdateId;
    const pend = this.buffer.filter((e) => e.u >= this.fotoL);
    this.buffer = [];
    if (!pend.length) {
      this.esperaPrimero = true;
      return 'espera';
    }
    const [primero, ...resto] = pend;
    if (!(primero.U <= this.fotoL && primero.u >= this.fotoL)) return 'hueco';
    this.aplica(primero);
    for (const e of resto) {
      if (e.pu !== this.ultimoU) return 'hueco';
      this.aplica(e);
    }
    this.listo = true;
    return 'ok';
  }

  mejor(): { bid: number; ask: number } | null {
    let bid = 0;
    let ask = Number.POSITIVE_INFINITY;
    for (const p of this.bids.keys()) if (p > bid) bid = p;
    for (const p of this.asks.keys()) if (p < ask) ask = p;
    return bid > 0 && Number.isFinite(ask) && ask > bid ? { bid, ask } : null;
  }

  // Lo que queda muy lejos del precio no se mira nunca: fuera, y lo completo
  // se recorta a ese borde.
  poda(mid: number, rel: number): void {
    const lo = mid * (1 - rel);
    const hi = mid * (1 + rel);
    for (const p of this.bids.keys()) if (p < lo) this.bids.delete(p);
    for (const p of this.asks.keys()) if (p > hi) this.asks.delete(p);
    if (this.cubreBid < lo) this.cubreBid = lo;
    if (this.cubreAsk > hi) this.cubreAsk = hi;
  }

  private aplica(e: EventoLibro): void {
    for (const [p, q] of e.b) {
      const px = Number(p);
      const qty = Number(q);
      if (qty > 0) this.bids.set(px, qty);
      else this.bids.delete(px);
    }
    for (const [p, q] of e.a) {
      const px = Number(p);
      const qty = Number(q);
      if (qty > 0) this.asks.set(px, qty);
      else this.asks.delete(px);
    }
    this.ultimoU = e.u;
  }
}
