import 'server-only';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { jwtVerify } from 'jose';

// La cookie guarda el token que firmó la API (HS256).  La web lo comprueba
// con el MISMO JWT_SECRET para no preguntar a la API en cada página.

export const COOKIE = 'tj_session';

export function apiUrl(): string {
  const u = (process.env.API_URL ?? '').trim().replace(/\/+$/, '');
  if (!u) throw new Error('Falta API_URL en la configuración de la web.');
  return u;
}

export interface Sesion {
  token: string;
  usuario: string;
  caduca: number;
}

export async function leeSesion(): Promise<Sesion | null> {
  const token = (await cookies()).get(COOKIE)?.value;
  const secreto = process.env.JWT_SECRET ?? '';
  if (!token || secreto.length < 32) return null;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(secreto), { algorithms: ['HS256'] });
    if (typeof payload.sub !== 'string' || typeof payload.exp !== 'number') return null;
    return { token, usuario: payload.sub, caduca: payload.exp * 1000 };
  } catch {
    return null;
  }
}

export async function exigeSesion(): Promise<Sesion> {
  const s = await leeSesion();
  if (!s) redirect('/login');
  return s;
}

export function ipDe(h: Headers): string {
  return h.get('cf-connecting-ip') ?? h.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
}
