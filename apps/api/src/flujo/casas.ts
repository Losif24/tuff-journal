// Las casas del CVD por mercado, con un id fijo por casa.
// Todo en USD nocional: compra/venta = lo que ejecutó el agresor.

export interface Operacion {
  t: number; // ms de la casa
  px: number; // precio
  q: number; // BTC
  usd: number;
  compra: boolean; // el agresor compró
}

// La operación con su USD = BTC × precio.
const op = (t: number, px: number, q: number, compra: boolean): Operacion => ({ t, px, q, usd: px * q, compra });

// Una casa por WebSocket: a qué conectarse, qué mandar y cómo leer cada mensaje.
export interface CasaCinta {
  id: string;
  nombre: string;
  url: string | (() => Promise<string>);
  suscribe: () => Promise<string[]> | string[];
  ping: { cada: number; mensaje: string } | null;
  lee: (msg: string) => Operacion[] | null; // null = no es de operaciones
}

const num = (v: unknown): number => Number(v);

function json(msg: string): any {
  try {
    return JSON.parse(msg);
  } catch {
    return null;
  }
}

// Bybit v5: `S` es el lado del TOMADOR.
function bybit(id: string, nombre: string, mercado: 'spot' | 'linear'): CasaCinta {
  return {
    id,
    nombre,
    url: `wss://stream.bybit.com/v5/public/${mercado}`,
    suscribe: () => [JSON.stringify({ op: 'subscribe', args: ['publicTrade.BTCUSDT'] })],
    ping: { cada: 20_000, mensaje: JSON.stringify({ op: 'ping' }) },
    lee: (msg) => {
      const o = json(msg);
      if (!o || typeof o.topic !== 'string' || !o.topic.startsWith('publicTrade.') || !Array.isArray(o.data)) return null;
      return o.data.map((d: any) => op(num(d.T), num(d.p), num(d.v), d.S === 'Buy'));
    },
  };
}

// Hyperliquid: el contado de BTC es UBTC/USDC («@142»); se busca en spotMeta
// y, si falla, se usa el conocido.
async function monedaHl(): Promise<string> {
  try {
    const r = await fetch('https://api.hyperliquid.xyz/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"type":"spotMeta"}',
      signal: AbortSignal.timeout(15_000),
    });
    const d: any = await r.json();
    const nombres = new Map<number, string>(d.tokens.map((t: any) => [t.index, t.name]));
    const par = d.universe.find((u: any) => nombres.get(u.tokens[0]) === 'UBTC' && u.tokens[1] === 0);
    if (par?.name) return par.name;
  } catch {
    /* el conocido */
  }
  return '@142';
}

// Binance aggTrade / trade: `m` = el comprador era el creador → el agresor VENDIÓ.
// En futuros `@aggTrade` ya no emite nada: ahí va `@trade`.
// La cinta da el detalle de cada operación; sus velas (abajo) rellenan los
// minutos que la cinta no oyó enteros.  Binance hace el ping; `ws` contesta solo.
function binance(id: string, nombre: string, url: string): CasaCinta {
  return {
    id,
    nombre,
    url,
    suscribe: () => [],
    ping: null,
    lee: (msg) => {
      const o = json(msg);
      if (!o || (o.e !== 'aggTrade' && o.e !== 'trade')) return null;
      return [op(num(o.T), num(o.p), num(o.q), !o.m)];
    },
  };
}

export const CASAS_CINTA: CasaCinta[] = [
  binance('bin-spot', 'Binance contado', 'wss://stream.binance.com:9443/ws/btcusdt@aggTrade'),
  binance('bin-perp', 'Binance perp', 'wss://fstream.binance.com/ws/btcusdt@trade'),
  bybit('byb-spot', 'Bybit contado', 'spot'),
  bybit('byb-perp', 'Bybit perp', 'linear'),

  // OKX: `side` es el del tomador.  // Se escuchan los dos pares que suman casi todo: BTC-USDT y BTC-USDC.
  {
    id: 'okx-spot',
    nombre: 'OKX contado',
    url: 'wss://ws.okx.com:8443/ws/v5/public',
    suscribe: () => [
      JSON.stringify({
        op: 'subscribe',
        args: [
          { channel: 'trades', instId: 'BTC-USDT' },
          { channel: 'trades', instId: 'BTC-USDC' },
        ],
      }),
    ],
    ping: { cada: 20_000, mensaje: 'ping' },
    lee: (msg) => {
      const o = json(msg);
      if (!o || o.arg?.channel !== 'trades' || !Array.isArray(o.data)) return null;
      return o.data.map((d: any) => op(num(d.ts), num(d.px), num(d.sz), d.side === 'buy'));
    },
  },

  // Hyperliquid: `side` «B» = compró el agresor.
  {
    id: 'hl-spot',
    nombre: 'Hyperliquid contado',
    url: 'wss://api.hyperliquid.xyz/ws',
    suscribe: async () => [JSON.stringify({ method: 'subscribe', subscription: { type: 'trades', coin: await monedaHl() } })],
    ping: { cada: 30_000, mensaje: JSON.stringify({ method: 'ping' }) },
    lee: (msg) => {
      const o = json(msg);
      if (!o || o.channel !== 'trades' || !Array.isArray(o.data)) return null;
      return o.data.map((d: any) => op(num(d.time), num(d.px), num(d.sz), d.side === 'B'));
    },
  },

  // Coinbase Exchange: `side` es el del CREADOR (maker): «sell» = compró el agresor.
  {
    id: 'cb-spot',
    nombre: 'Coinbase',
    url: 'wss://ws-feed.exchange.coinbase.com',
    suscribe: () => [JSON.stringify({ type: 'subscribe', product_ids: ['BTC-USD'], channels: ['matches', 'heartbeat'] })],
    ping: null, // el canal heartbeat manda algo cada segundo
    lee: (msg) => {
      const o = json(msg);
      if (!o || o.type !== 'match') return null; // last_match = la de antes de suscribirse
      return [op(Date.parse(o.time), num(o.price), num(o.size), o.side === 'sell')];
    },
  },

  // Bitfinex v2: [canal, "te", [id, ms, cantidad, precio]]; cantidad > 0 = compró
  // el agresor.  La foto inicial y «tu» (la misma operación otra vez) no cuentan.
  {
    id: 'bfx-spot',
    nombre: 'Bitfinex contado',
    url: 'wss://api-pub.bitfinex.com/ws/2',
    suscribe: () => [JSON.stringify({ event: 'subscribe', channel: 'trades', symbol: 'tBTCUSD' })],
    ping: { cada: 30_000, mensaje: JSON.stringify({ event: 'ping', cid: 1 }) },
    lee: (msg) => {
      const o = json(msg);
      if (!Array.isArray(o) || o[1] !== 'te' || !Array.isArray(o[2])) return null;
      const [, ms, cant, px] = o[2];
      return [op(num(ms), num(px), Math.abs(num(cant)), num(cant) > 0)];
    },
  },
];

// Velas de 1 min de Binance: traen el volumen del tomador comprador (campo 10)
// y dan el delta EXACTO.  Rellenan hacia atrás y los minutos
// que su cinta no oyó enteros (nunca pisan una fila de cinta).
export const CASAS_VELAS = [
  { id: 'bin-spot', nombre: 'Binance contado', url: 'https://api.binance.com/api/v3/klines' },
  { id: 'bin-perp', nombre: 'Binance perp', url: 'https://fapi.binance.com/fapi/v1/klines' },
] as const;

// Grupos de casas para la web.
export const GRUPOS: Record<string, string[]> = {
  'VENUE 1': ['okx-spot', 'bin-spot'],
  'VENUE 2': ['hl-spot', 'cb-spot'],
  'VENUE 3': ['byb-spot', 'bfx-spot'],
  PERPS: ['bin-perp', 'byb-perp'],
};
