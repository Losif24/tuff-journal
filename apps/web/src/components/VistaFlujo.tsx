'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useApi } from '@/lib/api';
import { useSimbolo } from '@/lib/simbolo';
import { HORA, DIA } from '@/lib/tf';
import { usd, numero, pct, hace } from '@/lib/format';
import {
  useHist, cvdVelas, oiVelas, pasoVelas, rejilla, resumenCvd, resumenOi,
  type Casas, type FilaCvd, type FilaOi,
} from '@/lib/flujo';
import { GraficoVelas, HUECO_VIVO } from './GraficoVelas';
import { Esqueleto } from './Esqueleto';

// CVD y OI leídos de Turso (venue_cvd / venue_oi), en velas:
// arriba el agregado de las casas elegidas y debajo una por casa.
// Todas comparten rejilla (2^n minutos anclados al reloj) y cursor.

const RANGOS = [
  { id: '6h', nombre: '6 h', ms: 6 * HORA },
  { id: '12h', nombre: '12 h', ms: 12 * HORA },
  { id: '1d', nombre: '1 d', ms: DIA },
  { id: '3d', nombre: '3 d', ms: 3 * DIA },
] as const;
type Rango = (typeof RANGOS)[number]['id'];
const MIN = 60_000;
const ANCLA = 256 * MIN; // la petición empieza en un múltiplo de la vela más ancha

const firma = (v: number) => (v > 0 ? '+' : v < 0 ? '−' : '') + usd(Math.abs(v));

export function VistaFlujo() {
  const { symbol } = useSimbolo();
  const { data: casas, error: errCasas } = useApi<Casas>('/cvd/venues');
  const [rango, setRango] = useState<Rango>('1d');
  const [ocultas, setOcultas] = useState<Set<string>>(new Set());
  const [ocultasOi, setOcultasOi] = useState<Set<string>>(new Set());
  const [cambio, setCambio] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null);
  const [cursorOi, setCursorOi] = useState<number | null>(null);

  // Ancho del área de velas (todas las gráficas miden lo mismo).
  const marco = useRef<HTMLDivElement>(null);
  const [ancho, setAncho] = useState(0);
  useEffect(() => {
    const el = marco.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAncho(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ms = RANGOS.find((r) => r.id === rango)!.ms;
  const cadaMs = ms <= DIA ? 60_000 : 300_000;
  const [vuelta, setVuelta] = useState(0);
  const hasta = useMemo(() => Math.ceil(Date.now() / MIN) * MIN, [vuelta]);
  const desde = hasta - ms;
  const pedir = Math.floor(desde / ANCLA) * ANCLA;
  const q = symbol ? `symbol=${encodeURIComponent(symbol)}&from=${pedir}&to=${hasta}` : null;
  // Vela de 2^n minutos con ranura ≥ 12 px (68 px de eje a la derecha).
  const paso = pasoVelas(ms / MIN + HUECO_VIVO, Math.max(200, ancho - 68));
  const r = useMemo(() => rejilla(desde, hasta, paso), [desde, hasta, paso]);

  const cvd = useHist<FilaCvd>(q && `/cvd/hist?${q}`);
  const oi = useHist<FilaOi>(q && `/oi/hist?${q}`);

  // Mover la ventana al presente cada minuto (o 5 en 3 d).
  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setVuelta((v) => v + 1);
    }, cadaMs);
    return () => window.clearInterval(id);
  }, [cadaMs]);

  const idsCvd = casas?.cvd.map((c) => c.id) ?? [];
  const nombreCvd = new Map(casas?.cvd.map((c) => [c.id, c.nombre]) ?? []);
  const idsOi = casas?.oi.map((c) => c.venue) ?? [];
  const nombreOi = new Map(casas?.oi.map((c) => [String(c.venue), c.nombre]) ?? []);

  const visiblesCvd = idsCvd.filter((id) => !ocultas.has(id));
  const velasCvd = useMemo(() => {
    if (!cvd.filas || !casas) return null;
    return {
      total: cvdVelas(cvd.filas, visiblesCvd, r),
      casas: visiblesCvd.map((id) => ({ id, velas: cvdVelas(cvd.filas!, [id], r) })),
    };
  }, [cvd.filas, casas, ocultas, r]);

  const visiblesOi = idsOi.filter((v) => !ocultasOi.has(String(v)));
  const velasOi = useMemo(() => {
    if (!oi.filas || !casas) return null;
    return {
      total: oiVelas(oi.filas, visiblesOi, r, cambio),
      casas: visiblesOi.map((v) => ({ id: v, velas: oiVelas(oi.filas!, [v], r, cambio) })),
    };
  }, [oi.filas, casas, ocultasOi, r, cambio]);
  const fmtOi = cambio ? (v: number) => pct(v, 2) : usd;

  const resCvd = useMemo(() => (cvd.filas && casas ? resumenCvd(cvd.filas, idsCvd) : null), [cvd.filas, casas]);
  const resOi = useMemo(() => (oi.filas && casas ? resumenOi(oi.filas, idsOi) : null), [oi.filas, casas]);

  const conmuta = (set: Set<string>, id: string) => {
    const n = new Set(set);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    return n;
  };
  const soloGrupo = (ids: string[]) => setOcultas(new Set(idsCvd.filter((id) => !ids.includes(id))));

  if (errCasas) return <p className="aviso error" role="alert">No se pudo leer la lista de casas: {errCasas}</p>;

  return (
    <>
      <div className="titulo-pagina">
        <h1>Flujo</h1>
        <div className="controles">
          <div className="segmentado" role="group" aria-label="Rango">
            {RANGOS.map((r) => (
              <button key={r.id} type="button" aria-pressed={rango === r.id} onClick={() => setRango(r.id)}>
                {r.nombre}
              </button>
            ))}
          </div>
        </div>
      </div>

      <section className="tarjeta" aria-labelledby="t-cvd">
        <header>
          <h2 id="t-cvd">
            CVD por casa <span className="dim">· US$ acumulado · velas de {numero(paso / MIN)} min</span>
          </h2>
          {casas && (
            <div className="segmentado" role="group" aria-label="Mostrar sólo un grupo">
              <button type="button" aria-pressed={ocultas.size === 0} onClick={() => setOcultas(new Set())}>
                Todas
              </button>
              {Object.entries(casas.grupos).map(([g, ids]) => (
                <button
                  key={g}
                  type="button"
                  aria-pressed={ocultas.size > 0 && idsCvd.every((id) => ocultas.has(id) !== ids.includes(id))}
                  onClick={() => soloGrupo(ids)}
                >
                  {g}
                </button>
              ))}
            </div>
          )}
        </header>
        {cvd.error && <p className="aviso error" role="alert">No se pudo leer el CVD: {cvd.error}</p>}
        {casas && (
          <Leyenda
            items={casas.cvd.map((c) => ({ id: c.id, nombre: c.nombre }))}
            ocultas={ocultas}
            onConmuta={(id) => setOcultas((s) => conmuta(s, id))}
          />
        )}
        <div ref={marco} className="velas-pila">
          {velasCvd ? (
            <>
              <GraficoVelas
                velas={velasCvd.total}
                r={r}
                alto={300}
                titulo={`CVD agregado · ${visiblesCvd.length} casas`}
                fmt={usd}
                cursor={cursor}
                onCursor={setCursor}
                etiqueta={`Velas del CVD agregado de ${visiblesCvd.length} casas, ${symbol}`}
              />
              {velasCvd.casas.map((c) => (
                <GraficoVelas
                  key={c.id}
                  velas={c.velas}
                  r={r}
                  alto={130}
                  titulo={nombreCvd.get(c.id) ?? c.id}
                  fmt={usd}
                  cursor={cursor}
                  onCursor={setCursor}
                  etiqueta={`Velas del CVD de ${nombreCvd.get(c.id) ?? c.id}`}
                />
              ))}
            </>
          ) : (
            <Esqueleto alto="20rem" etiqueta="Cargando el CVD" />
          )}
        </div>
        {resCvd && (
          <div className="tabla-scroll">
            <table className="tabla">
              <caption className="dim">Resumen del rango</caption>
              <thead>
                <tr>
                  <th scope="col">Casa</th>
                  <th scope="col" className="der">Compras</th>
                  <th scope="col" className="der">Ventas</th>
                  <th scope="col" className="der">Delta</th>
                  <th scope="col" className="der">Operaciones</th>
                  <th scope="col" className="der">Ballenas</th>
                  <th scope="col" className="der">Mayor orden</th>
                  <th scope="col" className="der">Minutos</th>
                </tr>
              </thead>
              <tbody>
                {resCvd.map((r) => (
                  <tr key={r.id}>
                    <th scope="row">{nombreCvd.get(r.id) ?? r.id}</th>
                    <td className="der num">{usd(r.compras)}</td>
                    <td className="der num">{usd(r.ventas)}</td>
                    <td className="der num" data-signo={Math.sign(r.delta)}>{firma(r.delta)}</td>
                    <td className="der num">{numero(r.ops)}</td>
                    <td className="der num" data-signo={r.ballenas === null ? 0 : Math.sign(r.ballenas)}>
                      {r.ballenas === null ? '—' : firma(r.ballenas)}
                    </td>
                    <td className="der num">{usd(r.mayor)}</td>
                    <td className="der num">
                      {numero(r.minutos)}
                      {r.cinta > 0 && <span className="dim"> · {numero(r.cinta)} cinta</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="dim pie">
          «Ballenas» y «Mayor orden» sólo existen en los minutos grabados por cinta. Cifras en US$.
        </p>
      </section>

      <section className="tarjeta" aria-labelledby="t-oi">
        <header>
          <h2 id="t-oi">
            OI por casa <span className="dim">· {cambio ? 'cambio desde el inicio' : 'US$'}</span>
          </h2>
          <div className="segmentado" role="group" aria-label="Medida">
            <button type="button" aria-pressed={!cambio} onClick={() => setCambio(false)}>
              Total (US$)
            </button>
            <button type="button" aria-pressed={cambio} onClick={() => setCambio(true)}>
              Cambio %
            </button>
          </div>
        </header>
        {oi.error && <p className="aviso error" role="alert">No se pudo leer el OI: {oi.error}</p>}
        {casas && (
          <Leyenda
            items={casas.oi.map((c) => ({ id: String(c.venue), nombre: c.nombre }))}
            ocultas={ocultasOi}
            onConmuta={(id) => setOcultasOi((s) => conmuta(s, id))}
          />
        )}
        <div className="velas-pila">
          {velasOi ? (
            <>
              <GraficoVelas
                velas={velasOi.total}
                r={r}
                alto={280}
                titulo={`OI agregado · ${visiblesOi.length} casas`}
                fmt={fmtOi}
                cursor={cursorOi}
                onCursor={setCursorOi}
                etiqueta={`Velas del interés abierto agregado de ${visiblesOi.length} casas, ${symbol}`}
              />
              {velasOi.casas.map((c) => (
                <GraficoVelas
                  key={c.id}
                  velas={c.velas}
                  r={r}
                  alto={130}
                  titulo={nombreOi.get(String(c.id)) ?? String(c.id)}
                  fmt={fmtOi}
                  cursor={cursorOi}
                  onCursor={setCursorOi}
                  etiqueta={`Velas del interés abierto de ${nombreOi.get(String(c.id)) ?? c.id}`}
                />
              ))}
            </>
          ) : (
            <Esqueleto alto="17.5rem" etiqueta="Cargando el OI" />
          )}
        </div>
        {resOi && (
          <div className="tabla-scroll">
            <table className="tabla">
              <caption className="dim">Último dato de cada casa</caption>
              <thead>
                <tr>
                  <th scope="col">Casa</th>
                  <th scope="col" className="der">OI (US$)</th>
                  <th scope="col" className="der">OI (BTC)</th>
                  <th scope="col" className="der">Cambio</th>
                  <th scope="col" className="der">Funding</th>
                  <th scope="col" className="der">Hace</th>
                </tr>
              </thead>
              <tbody>
                {resOi.map((r) => (
                  <tr key={r.venue}>
                    <th scope="row">{nombreOi.get(String(r.venue)) ?? r.venue}</th>
                    <td className="der num">{usd(r.ultimo)}</td>
                    <td className="der num">{numero(r.coin, 0)}</td>
                    <td className="der num" data-signo={r.cambio === null ? 0 : Math.sign(r.cambio)}>{pct(r.cambio, 2)}</td>
                    <td className="der num">{r.funding === null ? '—' : pct(r.funding * 100, 4)}</td>
                    <td className="der num dim">{r.ts === null ? '—' : hace(Date.now() - r.ts)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Leyenda({
  items, ocultas, onConmuta,
}: {
  items: { id: string; nombre: string }[];
  ocultas: Set<string>;
  onConmuta: (id: string) => void;
}) {
  return (
    <div className="leyenda series" role="group" aria-label="Casas que entran en la gráfica">
      {items.map((it) => (
        <button key={it.id} type="button" aria-pressed={!ocultas.has(it.id)} onClick={() => onConmuta(it.id)}>
          {it.nombre}
        </button>
      ))}
    </div>
  );
}
