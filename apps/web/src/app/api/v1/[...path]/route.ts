import { NextResponse, type NextRequest } from 'next/server';
import { apiUrl, ipDe, leeSesion } from '@/lib/session';

export const dynamic = 'force-dynamic';

// Puente hacia la API: añade tu sesión como `Bearer` y deja pasar la
// respuesta tal cual (también el flujo en vivo, sin acumularlo).

type Ctx = { params: Promise<{ path: string[] }> };

function mismoOrigen(req: NextRequest): boolean {
  const o = req.headers.get('origin');
  return !o || o === req.nextUrl.origin;
}

async function puente(req: NextRequest, ctx: Ctx): Promise<Response> {
  const s = await leeSesion();
  if (!s) return NextResponse.json({ message: 'Falta iniciar sesión.' }, { status: 401 });
  if (req.method !== 'GET' && !mismoOrigen(req)) {
    return NextResponse.json({ message: 'Origen no permitido.' }, { status: 403 });
  }
  const { path } = await ctx.params;
  if (!path?.length || path.some((p) => p === '.' || p === '..')) {
    return NextResponse.json({ message: 'Ruta no válida.' }, { status: 400 });
  }
  const destino = new URL(`${apiUrl()}/v1/${path.map(encodeURIComponent).join('/')}`);
  destino.search = req.nextUrl.search;

  const conCuerpo = req.method === 'POST' || req.method === 'PATCH';
  const headers: Record<string, string> = {
    authorization: `Bearer ${s.token}`,
    accept: req.headers.get('accept') ?? 'application/json',
    'x-tj-client-ip': ipDe(req.headers),
  };
  if (conCuerpo) headers['content-type'] = 'application/json';

  let r: Response;
  try {
    r = await fetch(destino, {
      method: req.method,
      headers,
      body: conCuerpo ? await req.text() : undefined,
      cache: 'no-store',
      signal: req.signal,
    });
  } catch {
    return NextResponse.json({ message: 'El servidor no responde.' }, { status: 502 });
  }
  const out = new Headers({ 'cache-control': 'no-store, no-transform' });
  const tipo = r.headers.get('content-type');
  if (tipo) out.set('content-type', tipo);
  if (tipo?.includes('text/event-stream')) out.set('x-accel-buffering', 'no');
  return new Response(r.status === 204 ? null : r.body, { status: r.status, headers: out });
}

export { puente as GET, puente as POST, puente as PATCH, puente as DELETE };
