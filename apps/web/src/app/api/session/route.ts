import { NextResponse, type NextRequest } from 'next/server';
import { COOKIE, apiUrl, ipDe } from '@/lib/session';

export const dynamic = 'force-dynamic';

// Entrar: la API comprueba usuario y contraseña; su token queda en una
// cookie que JavaScript no puede leer (httpOnly).
export async function POST(req: NextRequest) {
  const b = (await req.json().catch(() => ({}))) as { usuario?: unknown; clave?: unknown };
  let r: Response;
  try {
    r = await fetch(`${apiUrl()}/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-tj-client-ip': ipDe(req.headers) },
      body: JSON.stringify({ usuario: b.usuario, clave: b.clave }),
      cache: 'no-store',
    });
  } catch {
    return NextResponse.json({ message: 'El servidor no responde. Revisa que la API esté encendida.' }, { status: 502 });
  }
  const j = (await r.json().catch(() => ({}))) as { token?: string; usuario?: string; caduca?: number; message?: unknown };
  if (!r.ok || !j.token) {
    const m = Array.isArray(j.message) ? j.message.join(' ') : j.message;
    return NextResponse.json({ message: String(m ?? 'No se pudo entrar.') }, { status: r.ok ? 502 : r.status });
  }
  const res = NextResponse.json({ usuario: j.usuario });
  res.cookies.set(COOKIE, j.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    expires: new Date(j.caduca ?? Date.now() + 12 * 3_600_000),
  });
  return res;
}

export async function DELETE() {
  const res = new NextResponse(null, { status: 204 });
  res.cookies.set(COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
  return res;
}
