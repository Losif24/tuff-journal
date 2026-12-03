// Relevo de la foto del libro: la API (Render) lo llama si Binance veta su IP.
// Sale por AWS Frankfurt (vercel.json): otra IP y fuera de EE. UU.
import { createHash, timingSafeEqual } from 'node:crypto';

const h = (s) => createHash('sha256').update(s).digest();

export default async function handler(req, res) {
  const token = process.env.RELEVO_TOKEN ?? '';
  const dado = String(req.headers['x-tj-relevo'] ?? '');
  if (token.length < 32 || !timingSafeEqual(h(dado), h(token))) {
    return res.status(401).json({ error: 'firma' });
  }
  const symbol = String(req.query.symbol ?? '');
  const limit = String(req.query.limit ?? '1000');
  if (!/^[A-Z0-9]{3,20}$/.test(symbol) || !/^(5|10|20|50|100|500|1000)$/.test(limit)) {
    return res.status(400).json({ error: 'parámetros' });
  }
  try {
    const r = await fetch(`https://fapi.binance.com/fapi/v1/depth?symbol=${symbol}&limit=${limit}`, {
      signal: AbortSignal.timeout(10_000),
    });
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
