import { traeBinance } from './fapi';

// Interés abierto de BTC por casa, en USD, con un número fijo por casa.
//  · Foto cada minuto de todas menos OKX: USD, BTC, precio y funding.
//  · Binance, Bybit y OKX dan además historia de 5 min, que rellena huecos.
//  · OKX sólo va por historia (rubik suma todos sus contratos de BTC).

export interface PuntoOi {
  venue: number;
  ts: number;
  oi: number; // USD
  coin?: number | null; // BTC
  mark?: number | null; // precio usado
  funding?: number | null; // tasa de financiación del momento
}

export const CASAS_OI = ['Binance', 'Bybit', 'OKX', 'Hyperliquid', 'dYdX', 'Bitget', 'MEXC', 'Lighter'] as const;
export const OI_CON_HISTORIA = [0, 1, 2];
export const OI_CON_FOTO = [0, 1, 3, 4, 5, 6, 7];

const MIN = 60_000;
const M5 = 5 * MIN;

// fapi sale por el relevo si Binance veta la IP (ver fapi.ts).
async function pide(url: string, init?: RequestInit): Promise<any> {
  const r = await traeBinance(url, init);
  if (!r.ok) throw new Error(`${new URL(url).host} HTTP ${r.status}`);
  return r.json();
}

const bien = (p: PuntoOi): boolean => Number.isFinite(p.oi) && p.oi > 0 && Number.isFinite(p.ts);

// Historia de 5 min: 0 Binance, 1 Bybit, 2 OKX.  Sin `desde`, la última hora;
// con `desde`, todo lo que haya desde ahí (Binance guarda 30 días).
export async function oiHistoria(venue: number, desde: number | null = null): Promise<PuntoOi[]> {
  if (desde !== null) return oiRelleno(venue, desde);
  if (venue === 0) {
    const d = await pide('https://fapi.binance.com/futures/data/openInterestHist?symbol=BTCUSDT&period=5m&limit=12');
    return binanceHist(d);
  }
  if (venue === 1) return bybitHist(Date.now() - 13 * M5, Date.now());
  if (venue === 2) return (await okxHist()).slice(0, 12);
  return [];
}

function binanceHist(d: any[]): PuntoOi[] {
  return d
      .map((x: any) => {
        const oi = Number(x.sumOpenInterestValue);
        const coin = Number(x.sumOpenInterest);
        return { venue: 0, ts: Number(x.timestamp), oi, coin, mark: coin > 0 ? oi / coin : null };
      })
      .filter(bien);
}

// Bybit da el OI en BTC: × la marca de esa vela de 5 min (la que empieza en el punto, si no la anterior).
async function bybitHist(a: number, b: number): Promise<PuntoOi[]> {
  const venue = 1;
  const [oi, marca] = await Promise.all([
    pide(`https://api.bybit.com/v5/market/open-interest?category=linear&symbol=BTCUSDT&intervalTime=5min&startTime=${a}&endTime=${b}&limit=200`),
    pide(`https://api.bybit.com/v5/market/mark-price-kline?category=linear&symbol=BTCUSDT&interval=5&start=${a - M5}&end=${b}&limit=1000`),
  ]);
  {
    const velas = (marca.result.list as string[][]).map((k) => [Number(k[0]), Number(k[4])]).sort((a, b) => a[0] - b[0]);
    return (oi.result.list as any[])
      .map((x) => {
        const ts = Number(x.timestamp);
        let px = 0;
        for (const [t, c] of velas) if (t <= ts) px = c;
        return { venue, ts, oi: Number(x.openInterest) * px, coin: Number(x.openInterest), mark: px || null };
      })
      .filter(bien);
  }
}

// OKX rubik: todos sus contratos de BTC, lo más nuevo primero (lo que dé).
async function okxHist(): Promise<PuntoOi[]> {
  const d = await pide('https://www.okx.com/api/v5/rubik/stat/contracts/open-interest-volume?ccy=BTC&period=5m');
  return (d.data as string[][]).map((x) => ({ venue: 2, ts: Number(x[0]), oi: Number(x[1]) })).filter(bien);
}

// Relleno hacia atrás, por tramos que caben en una petición.
async function oiRelleno(venue: number, desde: number): Promise<PuntoOi[]> {
  const ahora = Date.now();
  const out: PuntoOi[] = [];
  if (venue === 0) {
    const a0 = Math.max(desde, ahora - 29 * 1440 * MIN);
    for (let a = a0; a < ahora; a += 500 * M5) {
      const d = await pide(
        `https://fapi.binance.com/futures/data/openInterestHist?symbol=BTCUSDT&period=5m&limit=500&startTime=${a}&endTime=${Math.min(ahora, a + 500 * M5 - 1)}`,
      );
      out.push(...binanceHist(d));
    }
  } else if (venue === 1) {
    for (let a = desde; a < ahora; a += 200 * M5) out.push(...(await bybitHist(a, Math.min(ahora, a + 200 * M5 - 1))));
  } else if (venue === 2) {
    out.push(...(await okxHist()).filter((p) => p.ts >= desde));
  }
  return out;
}

let tamMexc = 0;
let mercadoLighter: number | null = null;

// La cifra de ahora: 0 Binance, 1 Bybit, 3 Hyperliquid, 4 dYdX, 5 Bitget, 6 MEXC, 7 Lighter.
// Se guarda en BTC × precio = USD, con el precio y el funding de ese momento.
export async function oiAhora(venue: number, ts: number): Promise<PuntoOi | null> {
  let coin = 0;
  let mark = 0;
  let funding: number | null = null;
  if (venue === 0) {
    const [oi, pm] = await Promise.all([
      pide('https://fapi.binance.com/fapi/v1/openInterest?symbol=BTCUSDT'),
      pide('https://fapi.binance.com/fapi/v1/premiumIndex?symbol=BTCUSDT'),
    ]);
    coin = Number(oi.openInterest);
    mark = Number(pm.markPrice);
    funding = Number(pm.lastFundingRate);
  } else if (venue === 1) {
    const d = (await pide('https://api.bybit.com/v5/market/tickers?category=linear&symbol=BTCUSDT')).result.list[0];
    coin = Number(d.openInterest);
    mark = Number(d.markPrice);
    funding = Number(d.fundingRate);
  } else if (venue === 3) {
    const [meta, ctx] = await pide('https://api.hyperliquid.xyz/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"type":"metaAndAssetCtxs"}',
    });
    const i = meta.universe.findIndex((u: any) => u.name === 'BTC');
    if (i >= 0) {
      coin = Number(ctx[i].openInterest);
      mark = Number(ctx[i].markPx);
      funding = Number(ctx[i].funding);
    }
  } else if (venue === 4) {
    const m = (await pide('https://indexer.dydx.trade/v4/perpetualMarkets?ticker=BTC-USD')).markets['BTC-USD'];
    coin = Number(m.openInterest);
    mark = Number(m.oraclePrice);
    funding = Number(m.nextFundingRate);
  } else if (venue === 5) {
    const d = (await pide('https://api.bitget.com/api/v2/mix/market/ticker?symbol=BTCUSDT&productType=USDT-FUTURES')).data[0];
    coin = Number(d.holdingAmount);
    mark = Number(d.markPrice);
    funding = Number(d.fundingRate);
  } else if (venue === 6) {
    if (!tamMexc) tamMexc = Number((await pide('https://contract.mexc.com/api/v1/contract/detail?symbol=BTC_USDT')).data.contractSize);
    const d = (await pide('https://contract.mexc.com/api/v1/contract/ticker?symbol=BTC_USDT')).data;
    coin = Number(d.holdVol) * tamMexc;
    mark = Number(d.fairPrice);
    funding = Number(d.fundingRate);
  } else if (venue === 7) {
    const base = 'https://mainnet.zklighter.elliot.ai/api/v1';
    if (mercadoLighter === null) {
      const l = await pide(`${base}/orderBooks`);
      mercadoLighter = l.order_books.find((b: any) => b.symbol === 'BTC' && b.market_type === 'perp')?.market_id ?? null;
      if (mercadoLighter === null) throw new Error('Lighter: no hay mercado BTC');
    }
    const d = (await pide(`${base}/orderBookDetails?market_id=${mercadoLighter}`)).order_book_details[0];
    // Lighter cuenta los dos lados de cada posición: la mitad.
    coin = Number(d.open_interest) / 2;
    mark = Number(d.last_trade_price);
  }
  const p = { venue, ts, oi: coin * mark, coin, mark, funding: Number.isFinite(funding) ? funding : null };
  return bien(p) ? p : null;
}
