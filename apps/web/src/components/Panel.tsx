'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useApi } from '@/lib/api';
import { useLive, type Conexion } from '@/lib/useLive';
import { useSimbolo } from '@/lib/simbolo';
import type { Heatmap, ListaDias } from '@/lib/types';
import { tfMs } from '@/lib/tf';
import { numero, pct, precio, usd } from '@/lib/format';
import { Kpis } from './Kpis';
import { PerfilLibro } from './PerfilLibro';
import { HeatmapCanvas } from './HeatmapCanvas';
import { Esqueleto } from './Esqueleto';
import { SelectorPrecio } from './SelectorPrecio';
import { useModoPrecio } from '@/lib/modoPrecio';

const TEXTO_CONEXION: Record<Conexion, string> = {
  conectando: 'Conectando…',
  vivo: 'En vivo',
  'sin-libro': 'Sin libro (el grabador está arrancando)',
  cortado: 'Conexión cortada, reintentando',
};

export function EstadoConexion({ conexion }: { conexion: Conexion }) {
  return (
    <span className="estado-punto" data-estado={conexion} role="status">
      <i aria-hidden="true" />
      {TEXTO_CONEXION[conexion]}
    </span>
  );
}

export function Panel() {
  const { symbol } = useSimbolo();
  const { vivo, conexion } = useLive(symbol);
  const [modo, setModo] = useModoPrecio();

  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setAhora(Date.now()), 30_000);
    return () => window.clearInterval(id);
  }, []);
  const ms5 = tfMs('5m');
  const desde = (Math.floor(ahora / ms5) - 143) * ms5;
  const mapa = useApi<Heatmap>(symbol ? `/heatmap?symbol=${symbol}&tf=5m&from=${desde}&filas=120&zoom=0.5` : null, 30_000);
  const hoy = useApi<ListaDias>(symbol ? `/journal/days?symbol=${symbol}&limit=1` : null, 60_000);
  const dia = hoy.data?.items[0] ?? null;

  const kpis = useMemo(
    () => [
      { nombre: 'Precio', valor: vivo ? precio(vivo.mid) : '—' },
      { nombre: 'Spread', valor: vivo ? precio(vivo.spread) : '—' },
      { nombre: 'Compras a −1 %', valor: vivo ? usd(vivo.liqB) : '—', unidad: 'US$', tono: 'up' as const },
      { nombre: 'Ventas a +1 %', valor: vivo ? usd(vivo.liqA) : '—', unidad: 'US$', tono: 'down' as const },
      {
        nombre: 'Desequilibrio',
        valor: vivo ? pct(vivo.imb * 100, 1) : '—',
        tono: vivo ? (vivo.imb > 0 ? ('up' as const) : vivo.imb < 0 ? ('down' as const) : undefined) : undefined,
        titulo: 'Compras menos ventas a ±1 %, sobre el total',
      },
      {
        nombre: 'Libro completo',
        valor: vivo ? `±${numero(Math.min(vivo.cubre.b, vivo.cubre.a), 1)}` : '—',
        unidad: '%',
        titulo: 'Hasta dónde se conoce el libro entero a cada lado',
      },
    ],
    [vivo],
  );

  return (
    <>
      <div className="titulo-pagina">
        <h1>Panel</h1>
        <EstadoConexion conexion={conexion} />
      </div>

      <Kpis items={kpis} etiqueta="El libro ahora" />

      <div className="rejilla panel">
        <section className="tarjeta" aria-labelledby="t-12h">
          <header>
            <h2 id="t-12h">
              Últimas 12 h <span className="dim" style={{ fontWeight: 400 }}>· velas de 5 min</span>
            </h2>
            <div className="acciones-cab">
              <SelectorPrecio modo={modo} onCambio={setModo} />
              <Link className="btn fantasma" href="/heatmap?tf=5m&r=12h">
                Abrir heatmap
              </Link>
            </div>
          </header>
          {mapa.error && <p className="aviso error">{mapa.error}</p>}
          {mapa.data ? (
            <HeatmapCanvas data={mapa.data} alto={270} modo={modo} etiqueta="Heatmap de las últimas 12 horas" />
          ) : (
            <Esqueleto alto="270px" etiqueta="Cargando el heatmap" />
          )}
        </section>

        <section className="tarjeta" aria-labelledby="t-libro">
          <header>
            <h2 id="t-libro">Libro ahora</h2>
            {vivo && <span className="dim num" style={{ fontSize: '0.8125rem' }}>franjas de {precio(vivo.paso)}</span>}
          </header>
          {vivo ? (
            <PerfilLibro vivo={vivo} />
          ) : conexion === 'sin-libro' ? (
            <p className="dim">El servidor todavía no tiene el libro. Aparece solo en cuanto llegue.</p>
          ) : conexion === 'cortado' ? (
            <p className="dim">Sin conexión con el servidor. Reintentando…</p>
          ) : (
            <div style={{ display: 'grid', gap: '2px' }}>
              {Array.from({ length: 12 }, (_, i) => (
                <Esqueleto key={i} alto="1.05rem" ancho={`${90 - i * 5}%`} />
              ))}
            </div>
          )}
        </section>
      </div>

      <section className="tarjeta" aria-labelledby="t-hoy">
        <header>
          <h2 id="t-hoy">Hoy</h2>
          {dia && (
            <Link className="btn" href={`/journal/${dia.day}`}>
              Abrir el día
            </Link>
          )}
        </header>
        {dia ? (
          <Kpis
            etiqueta="Resumen de hoy"
            items={[
              {
                nombre: 'Cambio',
                valor: pct(dia.cambioPct),
                tono: (dia.cambioPct ?? 0) > 0 ? 'up' : (dia.cambioPct ?? 0) < 0 ? 'down' : undefined,
              },
              { nombre: 'Rango', valor: pct(dia.rangoPct, 2, false) },
              { nombre: 'Máximo', valor: precio(dia.h) },
              { nombre: 'Mínimo', valor: precio(dia.l) },
              { nombre: 'Grabado', valor: numero(dia.cobertura * 100, 0), unidad: '% del día' },
              { nombre: 'Notas', valor: numero(dia.notas ?? 0) },
            ]}
          />
        ) : hoy.cargando ? (
          <Esqueleto alto="4.5rem" etiqueta="Cargando el día" />
        ) : (
          <p className="dim">Hoy todavía no hay nada grabado.</p>
        )}
        <p className="ayuda">Las horas se muestran en la zona de este equipo.</p>
      </section>
    </>
  );
}
