// Relevo de la REST de futuros de Binance para el CVD y el OI: la API (Render)
// lo llama si Binance veta su IP.  Sólo deja pasar las rutas de lectura que usa.
import { createHash, timingSafeEqual } from 'node:crypto';

const h = (s) => createHash('sha256').update(s).digest();
const RUTA = /^\/(fapi\/v1\/(klines|openInterest|premiumIndex)|futures\/data\/openInterestHist)\?[A-Za-z0-9=&_.-]{1,300}$/;

export default async function handler(req, res) {
  const token = process.env.RELEVO_TOKEN ?? '';
  const dado = String(req.headers['x-tj-relevo'] ?? '');
  if (token.length < 32 || !timingSafeEqual(h(dado), h(token))) {
    return res.status(401).json({ error: 'firma' });
  }
  const ruta = String(req.query.ruta ?? '');
  if (!RUTA.test(ruta)) return res.status(400).json({ error: 'ruta' });
  try {
    const r = await fetch(`https://fapi.binance.com${ruta}`, { signal: AbortSignal.timeout(10_000) });
    const ra = r.headers.get('retry-after');
    if (ra) res.setHeader('retry-after', ra);
    res.setHeader('x-tj-region', process.env.VERCEL_REGION ?? '?');
    res.setHeader('cache-control', 'no-store');
    res.status(r.status).setHeader('content-type', r.headers.get('content-type') ?? 'application/json');
    return res.send(await r.text());
  } catch (err) {
    return res.status(502).json({ error: String(err?.message ?? err) });
  }
}
