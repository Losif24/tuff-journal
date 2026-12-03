'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type ReactNode } from 'react';
import { Icono } from './Icono';
import { SimboloProvider, useSimbolo } from '@/lib/simbolo';

const SECCIONES = [
  { href: '/', nombre: 'Panel', icono: 'panel' },
  { href: '/heatmap', nombre: 'Heatmap', icono: 'heatmap' },
  { href: '/flujo', nombre: 'Flujo', icono: 'flujo' },
  { href: '/journal', nombre: 'Journal', icono: 'journal' },
  { href: '/estado', nombre: 'Estado', icono: 'estado' },
  { href: '/registro', nombre: 'Registro', icono: 'registro' },
] as const;

function SelectorMoneda() {
  const { symbol, symbols, cambia } = useSimbolo();
  if (symbols.length <= 1) {
    return <span className="num" aria-label="Moneda">{symbol ?? '…'}</span>;
  }
  return (
    <label className="campo" style={{ minWidth: '8.5rem' }}>
      <span className="sr">Moneda</span>
      <select className="entrada" value={symbol ?? ''} onChange={(e) => cambia(e.target.value)}>
        {symbols.map((s) => (
          <option key={s} value={s}>
            {s}
          </option>
        ))}
      </select>
    </label>
  );
}

function Salir() {
  const [saliendo, setSaliendo] = useState(false);
  return (
    <button
      type="button"
      className="btn fantasma icono"
      aria-label="Cerrar sesión"
      title="Cerrar sesión"
      disabled={saliendo}
      onClick={async () => {
        setSaliendo(true);
        await fetch('/api/session', { method: 'DELETE' }).catch(() => undefined);
        window.location.assign('/login');
      }}
    >
      <Icono nombre="salir" />
    </button>
  );
}

export function Shell({ usuario, children }: { usuario: string; children: ReactNode }) {
  const ruta = usePathname();
  const activa = (href: string) => (href === '/' ? ruta === '/' : ruta.startsWith(href));
  return (
    <SimboloProvider>
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <div className="app">
        <header className="cabecera">
          <div className="marca">
            Tuff <span>Journal</span>
          </div>
          <div className="espacio" />
          <SelectorMoneda />
          <span className="dim elipsis" style={{ maxWidth: '9rem' }} title={usuario}>
            {usuario}
          </span>
          <Salir />
        </header>
        <nav className="nav" aria-label="Secciones">
          {SECCIONES.map((s) => (
            <Link key={s.href} href={s.href} aria-current={activa(s.href) ? 'page' : undefined}>
              <Icono nombre={s.icono} />
              <span>{s.nombre}</span>
            </Link>
          ))}
        </nav>
        <main id="contenido" className="contenido">
          {children}
        </main>
      </div>
    </SimboloProvider>
  );
}
