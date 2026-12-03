import { BadRequestException } from '@nestjs/common';
import { DIA_RE } from './zona';

// Lectura de parámetros con mensajes en palabras (sin class-validator).

export function simbolo(v: unknown, permitidos: string[]): string {
  const s = String(v ?? permitidos[0] ?? '').trim().toUpperCase();
  if (!permitidos.includes(s)) {
    throw new BadRequestException(`La moneda «${s}» no se graba. Grabadas: ${permitidos.join(', ')}.`);
  }
  return s;
}

export function entero(v: unknown, nombre: string, def: number | null, min: number, max: number): number {
  if (v === undefined || v === null || v === '') {
    if (def === null) throw new BadRequestException(`Falta «${nombre}».`);
    return def;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new BadRequestException(`«${nombre}» debe ser un número.`);
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function decimal(v: unknown, nombre: string, def: number | null, min: number, max: number): number | null {
  if (v === undefined || v === null || v === '') return def;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new BadRequestException(`«${nombre}» debe ser un número.`);
  return Math.min(max, Math.max(min, n));
}

export function dia(v: unknown, nombre = 'día'): string {
  const s = String(v ?? '').trim();
  if (!DIA_RE.test(s) || Number.isNaN(Date.parse(s))) {
    throw new BadRequestException(`«${nombre}» debe ir como AAAA-MM-DD.`);
  }
  return s;
}

export function textoLargo(v: unknown, nombre: string, max: number): string {
  const s = String(v ?? '').trim();
  if (!s) throw new BadRequestException(`«${nombre}» está vacío.`);
  if (s.length > max) throw new BadRequestException(`«${nombre}» pasa de ${max} caracteres.`);
  return s;
}

export function etiquetas(v: unknown): string {
  const lista = Array.isArray(v) ? v : String(v ?? '').split(',');
  const out = lista
    .map((x) => String(x).trim().toLowerCase())
    .filter((x) => x.length > 0 && x.length <= 24)
    .slice(0, 10);
  return [...new Set(out)].join(',');
}

export function mensaje(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
