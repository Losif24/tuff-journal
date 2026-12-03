'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useApi } from '@/lib/api';
import { useSimbolo } from '@/lib/simbolo';
import type { Heatmap } from '@/lib/types';
import { DIA, MAX_COLS, RANGOS, TFS, TF_RAPIDAS, tfMs, tfNombre } from '@/lib/tf';
import { numero } from '@/lib/format';
import { HeatmapCanvas } from './HeatmapCanvas';
import { SelectorPrecio } from './SelectorPrecio';
import { useModoPrecio } from '@/lib/modoPrecio';
import { CamposFecha } from './CamposFecha';
import { Esqueleto } from './Esqueleto';
import { Icono } from './Icono';

const ZOOMS = [0.5, 1, 2, 5];

function hoyLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

// Alto del mapa según la pantalla (entre 320 y 720 px).
function useAlto(): number {
  const [alto, setAlto] = useState(480);
  useEffect(() => {
    const mide = () => setAlto(Math.max(320, Math.min(720, window.innerHeight - 320)));
    mide();
    window.addEventListener('resize', mide);
    return () => window.removeEventListener('resize', mide);
  }, []);
  return alto;
}

export function VistaHeatmap() {
  const sp = useSearchParams();
  const router = useRouter();
  const ruta = usePathname();
  const { symbol } = useSimbolo();
  const [modo, setModo] = useModoPrecio();
  const alto = useAlto();

  const tfPedida = sp.get('tf') ?? '15m';
  const tf = (TFS as readonly string[]).includes(tfPedida) ? tfPedida : '15m';
  const rango = sp.get('r') ?? '1d';
  const zoom = ZOOMS.includes(Number(sp.get('z'))) ? Number(sp.get('z')) : 1;
  const desde = sp.get('desde');
  const hasta = sp.get('hasta');
  const fechas = rango === 'fechas' && desde && hasta;

  const pon = (cambios: Record<string, string | null>) => {
    const n = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(cambios)) {
      if (v === null) n.delete(k);
      else n.set(k, v);
    }
    router.replace(`${ruta}?${n.toString()}`, { scroll: false });
  };

  // En vivo el reloj avanza cada 15 s; la ruta sólo cambia al abrir vela nueva.
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    if (fechas) return;
    const id = window.setInterval(() => setAhora(Date.now()), 15_000);
    return () => window.clearInterval(id);
  }, [fechas]);

  const colMs = tfMs(tf);
  const { ruta: rutaApi, velas } = useMemo(() => {
    if (!symbol) return { ruta: null, velas: 0 };
    const base = `/heatmap?symbol=${symbol}&tf=${tf}&filas=160&zoom=${zoom}`;
    if (fechas) {
      const f = new Date(`${desde}T00:00:00`).getTime();
      const t = new Date(`${hasta}T00:00:00`).getTime() + DIA;
      return { ruta: `${base}&from=${f}&to=${t - 1}`, velas: Math.ceil((t - f) / colMs) };
    }
    const ms = RANGOS.find((r) => r.id === rango)?.ms ?? DIA;
    const n = Math.min(MAX_COLS, Math.max(2, Math.ceil(ms / colMs)));
    const from = (Math.floor(ahora / colMs) - (n - 1)) * colMs;
    return { ruta: `${base}&from=${from}`, velas: Math.ceil(ms / colMs) };
  }, [symbol, tf, zoom, fechas, desde, hasta, rango, ahora, colMs]);

  const cada = fechas ? 0 : Math.max(15_000, Math.min(colMs / 2, 60_000));
  const { data, error, cargando, recarga } = useApi<Heatmap>(rutaApi, cada);

  const [fDesde, setFDesde] = useState<string | null>(desde);
  const [fHasta, setFHasta] = useState<string | null>(hasta);
  const [abrirFechas, setAbrirFechas] = useState(rango === 'fechas');
  const errorFechas =
    fDesde && fHasta && fDesde > fHasta ? 'La fecha inicial va antes que la final.' : fHasta && fHasta > hoyLocal() ? 'Esa fecha aún no llega.' : null;

  const resumen = useMemo(() => {
    if (!data) return null;
    let libro = 0;
    let archivo = 0;
    for (const t of data.tipo) {
      if (t === 1) libro++;
      else if (t === 2) archivo++;
    }
    return { libro, archivo };
  }, [data]);

  return (
    <>
      <div className="titulo-pagina">
        <h1>Heatmap del libro</h1>
        <button type="button" className="btn fantasma icono" onClick={recarga} aria-label="Actualizar ahora" title="Actualizar ahora">
          <Icono nombre="recarga" />
        </button>
      </div>

      <section className="tarjeta" aria-label="Qué mostrar">
        <div className="controles">
          <div className="campo">
            <span className="etiqueta" id="et-tf">Temporalidad</span>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <div className="segmentado" role="group" aria-labelledby="et-tf">
                {TF_RAPIDAS.map((t) => (
                  <button key={t} type="button" aria-pressed={tf === t} onClick={() => pon({ tf: t })}>
                    {tfNombre(t)}
                  </button>
                ))}
              </div>
              <label className="campo" style={{ minWidth: '7.5rem' }}>
                <span className="sr">Otra temporalidad</span>
                <select className="entrada" value={tf} onChange={(e) => pon({ tf: e.target.value })}>
                  {TFS.map((t) => (
                    <option key={t} value={t}>
                      {tfNombre(t)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="campo">
            <span className="etiqueta" id="et-rango">Rango</span>
            <div className="segmentado" role="group" aria-labelledby="et-rango">
              {RANGOS.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  aria-pressed={!fechas && rango === r.id}
                  onClick={() => {
                    setAbrirFechas(false);
                    pon({ r: r.id, desde: null, hasta: null });
                  }}
                >
                  {r.nombre}
                </button>
              ))}
              <button type="button" aria-pressed={abrirFechas} aria-expanded={abrirFechas} onClick={() => setAbrirFechas((v) => !v)}>
                Fechas
              </button>
            </div>
          </div>

          <div className="campo">
            <span className="etiqueta" id="et-zoom">Margen de precio</span>
            <div className="segmentado" role="group" aria-labelledby="et-zoom">
              {ZOOMS.map((z) => (
                <button key={z} type="button" aria-pressed={zoom === z} onClick={() => pon({ z: String(z) })}>
                  {numero(z, z < 1 ? 1 : 0)} %
                </button>
              ))}
            </div>
          </div>

          <div className="campo">
            <span className="etiqueta">Precio</span>
            <SelectorPrecio modo={modo} onCambio={setModo} />
          </div>
        </div>

        {abrirFechas && (
          <form
            className="controles"
            onSubmit={(e) => {
              e.preventDefault();
              if (fDesde && fHasta && !errorFechas) pon({ r: 'fechas', desde: fDesde, hasta: fHasta });
            }}
          >
            <CamposFecha etiqueta="Desde" valor={desde} onCambio={setFDesde} />
            <CamposFecha etiqueta="Hasta" valor={hasta} onCambio={setFHasta} error={errorFechas} />
            <button type="submit" className="btn primario" disabled={!fDesde || !fHasta || Boolean(errorFechas)}>
              Ver
            </button>
          </form>
        )}
      </section>

      <section className="tarjeta" aria-labelledby="t-mapa">
        <header>
          <h2 id="t-mapa">
            {symbol ?? '…'} <span className="dim" style={{ fontWeight: 400 }}>· velas de {tfNombre(tf)}</span>
          </h2>
          {resumen && (
            <span className="dim num" style={{ fontSize: '0.8125rem' }}>
              {numero(resumen.libro)} velas grabadas · {numero(resumen.archivo)} del archivo
              {cargando && ' · actualizando…'}
            </span>
          )}
        </header>

        {velas > MAX_COLS && (
          <p className="aviso">
            Son {numero(velas)} velas; se ven las últimas {numero(MAX_COLS)}. Sube la temporalidad para ver el rango entero.
          </p>
        )}
        {error && <p className="aviso error" role="alert">{error}</p>}

        {data ? (
          <HeatmapCanvas data={data} alto={alto} modo={modo} etiqueta={`Heatmap del libro de ${data.symbol} en velas de ${tfNombre(tf)}`} />
        ) : (
          <Esqueleto alto={`${alto}px`} etiqueta="Cargando el heatmap" />
        )}

        <div className="leyenda">
          <span>
            <i className="escala" style={{ background: 'linear-gradient(90deg, rgb(20 48 47), rgb(38 166 154) 75%, rgb(144 195 192))' }} />
            Compras puestas
          </span>
          <span>
            <i className="escala" style={{ background: 'linear-gradient(90deg, rgb(64 30 31), rgb(239 83 80) 75%, rgb(224 162 163))' }} />
            Ventas puestas
          </span>
          <span>Más tenue = archivo de Binance (sin grabación)</span>
        </div>
      </section>
    </>
  );
}
