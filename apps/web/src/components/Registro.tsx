'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { hace, hora, horaSeg, numero } from '@/lib/format';
import { Esqueleto } from './Esqueleto';

// Registro del grabador: de dónde llega cada foto del libro (Binance directo
// o el relevo de Vercel) y todo lo que pasa con socket y Turso.  Se pide
// cada 3 s sólo lo nuevo; la hora es la del equipo que mira.

type Origen = 'binance' | 'relevo' | 'socket' | 'turso' | 'grabador';
type Nivel = 'info' | 'aviso' | 'error';

interface Apunte {
  id: number;
  t: number;
  nivel: Nivel;
  origen: Origen;
  symbol: string | null;
  texto: string;
  ms: number | null;
}

interface Moneda {
  symbol: string;
  listo: boolean;
  via: 'directo' | 'relevo' | null;
  segundosSinEventos: number | null;
  niveles: number;
  error: string | null;
}

// Grabadores de CVD y OI por casa (FlujoService.estado() en la API).
interface CasaCvd {
  id: string;
  nombre: string;
  fuente: 'cinta' | 'velas 1m';
  conectado: boolean;
  alDia?: boolean;
  minutos: number;
  huecos?: number;
  tarde?: number;
  ultimoMinuto: number | null;
  error: string | null;
}
interface CasaOi {
  venue: number;
  nombre: string;
  historia: boolean;
  foto: boolean;
  ultimo: number | null;
  ultHist: number | null;
  error: string | null;
}
interface Flujo {
  activo: boolean;
  symbol: string;
  rellenoDias: number;
  cvd: CasaCvd[];
  oi: CasaOi[];
  cola: number;
  descartadas: number;
  filasEscritas: number;
  errorEscritura: string | null;
  avisos: { t: number; nivel: Nivel; casa: string | null; texto: string }[];
}

interface Status {
  ahora: number;
  grabador: { activo: boolean; conectado: boolean; cola: number; vetoHasta: number | null; relevo: boolean; errorEscritura: string | null; monedas: Moneda[] };
  base: { modo: 'local' | 'replica' | 'remota'; host: string };
  flujo?: Flujo;
}

const ORIGEN: Record<Origen, string> = {
  binance: 'Binance',
  relevo: 'Relevo',
  socket: 'Socket',
  turso: 'Turso',
  grabador: 'Grabador',
};

const FILTROS = [
  { id: 'todo', nombre: 'Todo' },
  { id: 'binance', nombre: 'Binance' },
  { id: 'relevo', nombre: 'Relevo' },
  { id: 'socket', nombre: 'Socket' },
  { id: 'turso', nombre: 'Turso' },
  { id: 'fallos', nombre: 'Fallos' },
] as const;
type Filtro = (typeof FILTROS)[number]['id'];

const TOPE = 400;
const CADA_MS = 3000;

const pasa = (a: Apunte, f: Filtro) => (f === 'todo' ? true : f === 'fallos' ? a.nivel !== 'info' : a.origen === f);

function Fuente({ s }: { s: Status }) {
  const g = s.grabador;
  const veto = g.vetoHasta && g.vetoHasta > s.ahora ? g.vetoHasta : null;
  return (
    <dl className="fuentes" aria-label="De dónde llega la información ahora">
      {g.monedas.map((m) => (
        <div key={m.symbol} className="fuente">
          <dt>Libro {m.symbol}</dt>
          <dd>
            <span className="estado-punto" data-estado={m.listo ? 'vivo' : m.error ? 'cortado' : 'conectando'}>
              <i aria-hidden="true" />
              {m.via === 'relevo' ? 'Relevo Vercel' : m.via === 'directo' ? 'Binance directo' : 'Sin foto aún'}
            </span>
            <small>{m.listo ? `${numero(m.niveles)} niveles` : m.error ? 'Con error' : 'Sincronizando'}</small>
          </dd>
        </div>
      ))}
      <div className="fuente">
        <dt>Socket</dt>
        <dd>
          <span className="estado-punto" data-estado={!g.activo ? 'conectando' : g.conectado ? 'vivo' : 'cortado'}>
            <i aria-hidden="true" />
            {!g.activo ? 'Apagado' : g.conectado ? 'fstream.binance.com' : 'Cortado'}
          </span>
          <small>
            {g.monedas[0]?.segundosSinEventos != null ? `Último evento hace ${hace(g.monedas[0].segundosSinEventos * 1000)}` : '—'}
          </small>
        </dd>
      </div>
      <div className="fuente">
        <dt>Veto de Binance</dt>
        <dd>
          <span className="estado-punto" data-estado={veto ? 'cortado' : 'vivo'}>
            <i aria-hidden="true" />
            {veto ? `Hasta las ${hora(veto)}` : 'Sin veto'}
          </span>
          <small>{g.relevo ? 'Relevo configurado' : 'Sin relevo'}</small>
        </dd>
      </div>
      <div className="fuente">
        <dt>Turso</dt>
        <dd>
          <span className="estado-punto" data-estado={g.errorEscritura ? 'cortado' : 'vivo'}>
            <i aria-hidden="true" />
            {g.errorEscritura ? 'Falla al escribir' : 'Escribiendo'}
          </span>
          <small>{g.cola > 0 ? `${numero(g.cola)} tramos en cola` : 'Cola vacía'}</small>
        </dd>
      </div>
    </dl>
  );
}

// Sin dato nuevo en `max` ms = parado: 3 min para lo de cada minuto,
// 15 min para la historia de 5 min (llega con retraso).
const vivo = (ahora: number, t: number | null, error: string | null, max = 3 * 60_000) =>
  error ? 'cortado' : t !== null && ahora - t < max ? 'vivo' : 'conectando';

function EstadoFlujo({ f, ahora }: { f: Flujo; ahora: number }) {
  const avisos = f.avisos.slice().reverse().slice(0, 12);
  return (
    <section className="tarjeta" aria-labelledby="t-flujo">
      <header>
        <h2 id="t-flujo">
          Flujo <span className="dim">· CVD y OI de {f.symbol}</span>
        </h2>
        <span className="estado-punto" data-estado={f.errorEscritura ? 'cortado' : f.activo ? 'vivo' : 'conectando'}>
          <i aria-hidden="true" />
          {f.errorEscritura ? 'Turso falla al escribir' : f.activo ? `${numero(f.filasEscritas)} filas en Turso` : 'Apagado'}
        </span>
      </header>
      {f.errorEscritura && <p className="aviso error" role="alert">{f.errorEscritura}</p>}
      <div className="tabla-scroll">
        <table className="tabla">
          <caption className="dim">CVD por casa</caption>
          <thead>
            <tr>
              <th scope="col">Casa</th>
              <th scope="col">Fuente</th>
              <th scope="col">Estado</th>
              <th scope="col" className="der">Último minuto</th>
              <th scope="col" className="der">Minutos</th>
              <th scope="col" className="der">Huecos</th>
              <th scope="col" className="der">Tarde</th>
            </tr>
          </thead>
          <tbody>
            {f.cvd.map((c) => (
              <tr key={`${c.id}-${c.fuente}`}>
                <th scope="row">{c.nombre}</th>
                <td className="dim">{c.fuente === 'cinta' ? 'Cinta' : 'Velas 1 min'}</td>
                <td>
                  <span className="estado-punto" data-estado={vivo(ahora, c.ultimoMinuto, c.error)} title={c.error ?? undefined}>
                    <i aria-hidden="true" />
                    <span className="elipsis">{c.error ?? (c.conectado ? 'Conectado' : 'Conectando')}</span>
                  </span>
                </td>
                <td className="der num">{c.ultimoMinuto === null ? '—' : `hace ${hace(ahora - c.ultimoMinuto)}`}</td>
                <td className="der num">{numero(c.minutos)}</td>
                <td className="der num">{c.huecos === undefined ? '—' : numero(c.huecos)}</td>
                <td className="der num">{c.tarde === undefined ? '—' : numero(c.tarde)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="tabla-scroll">
        <table className="tabla">
          <caption className="dim">OI por casa</caption>
          <thead>
            <tr>
              <th scope="col">Casa</th>
              <th scope="col">Toma</th>
              <th scope="col">Estado</th>
              <th scope="col" className="der">Última foto</th>
              <th scope="col" className="der">Última historia</th>
            </tr>
          </thead>
          <tbody>
            {f.oi.map((o) => (
              <tr key={o.venue}>
                <th scope="row">{o.nombre}</th>
                <td className="dim">{[o.foto && 'Foto 1 min', o.historia && 'Historia 5 min'].filter(Boolean).join(' · ')}</td>
                <td>
                  <span className="estado-punto" data-estado={vivo(ahora, o.ultimo, o.error, o.foto ? 3 * 60_000 : 15 * 60_000)} title={o.error ?? undefined}>
                    <i aria-hidden="true" />
                    <span className="elipsis">{o.error ?? 'Bien'}</span>
                  </span>
                </td>
                <td className="der num">{o.ultimo === null ? '—' : `hace ${hace(ahora - o.ultimo)}`}</td>
                <td className="der num">{o.ultHist === null ? '—' : `hace ${hace(ahora - o.ultHist)}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="dim pie">
        Cola {numero(f.cola)} filas · {numero(f.descartadas)} descartadas · relleno de {numero(f.rellenoDias)} días al arrancar.
      </p>
      {avisos.length > 0 && (
        <ol className="eventos corto" aria-label="Últimos avisos del flujo, el más nuevo arriba">
          {avisos.map((a, i) => (
            <li key={`${a.t}-${i}`} data-nivel={a.nivel}>
              <time className="num" dateTime={new Date(a.t).toISOString()}>{horaSeg(a.t)}</time>
              <span className="origen">{a.casa ?? 'Flujo'}</span>
              <span className="texto">
                {a.nivel !== 'info' && <b>{a.nivel === 'error' ? 'Error' : 'Aviso'} · </b>}
                {a.texto}
              </span>
              <span />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export function Registro() {
  const { data: s } = useApi<Status>('/status', 5000);
  const [apuntes, setApuntes] = useState<Apunte[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cargado, setCargado] = useState(false);
  const [filtro, setFiltro] = useState<Filtro>('todo');
  const [pausa, setPausa] = useState(false);
  const ultimo = useRef(0);

  useEffect(() => {
    if (pausa) return;
    let vivo = true;
    let reloj: ReturnType<typeof setTimeout>;
    const pide = async () => {
      try {
        const r = await api<{ ultimo: number; apuntes: Apunte[] }>(`/status/registro?desde=${ultimo.current}`);
        if (!vivo) return;
        // El servidor se reinició: sus ids vuelven a empezar.
        if (r.ultimo < ultimo.current) {
          ultimo.current = 0;
          setApuntes([]);
        } else {
          ultimo.current = r.ultimo;
          if (r.apuntes.length) setApuntes((prev) => [...r.apuntes.slice().reverse(), ...prev].slice(0, TOPE));
        }
        setError(null);
      } catch (e) {
        if (vivo) setError((e as Error).message);
      } finally {
        if (vivo) {
          setCargado(true);
          reloj = setTimeout(pide, CADA_MS);
        }
      }
    };
    void pide();
    return () => {
      vivo = false;
      clearTimeout(reloj);
    };
  }, [pausa]);

  const cuentas = useMemo(() => {
    const c = {} as Record<Filtro, number>;
    for (const f of FILTROS) c[f.id] = apuntes.filter((a) => pasa(a, f.id)).length;
    return c;
  }, [apuntes]);
  const visibles = useMemo(() => apuntes.filter((a) => pasa(a, filtro)), [apuntes, filtro]);

  return (
    <>
      <div className="titulo-pagina">
        <h1>Registro</h1>
        <button type="button" className="btn fantasma" aria-pressed={pausa} onClick={() => setPausa((p) => !p)}>
          {pausa ? 'Seguir' : 'Pausar'}
        </button>
      </div>

      {s ? <Fuente s={s} /> : <Esqueleto alto="4.5rem" etiqueta="Cargando de dónde llega la información" />}

      {s?.flujo && <EstadoFlujo f={s.flujo} ahora={s.ahora} />}

      <section className="tarjeta registro" aria-labelledby="t-registro">
        <header>
          <h2 id="t-registro">Eventos</h2>
          <div className="segmentado" role="group" aria-label="Filtrar eventos">
            {FILTROS.map((f) => (
              <button key={f.id} type="button" aria-pressed={filtro === f.id} onClick={() => setFiltro(f.id)}>
                {f.nombre} <span className="num dim">{cuentas[f.id]}</span>
              </button>
            ))}
          </div>
        </header>
        {error && (
          <p className="aviso error" role="alert">
            No se pudo leer el registro: {error}
          </p>
        )}
        {!cargado ? (
          <Esqueleto alto="20rem" etiqueta="Cargando el registro" />
        ) : visibles.length === 0 ? (
          <p className="dim">{apuntes.length ? 'Nada con este filtro.' : 'Aún no hay eventos. El grabador apunta aquí cada foto, reconexión y escritura.'}</p>
        ) : (
          <ol className="eventos" role="log" aria-live="off" aria-label="Eventos del grabador, el más nuevo arriba">
            {visibles.map((a) => (
              <li key={a.id} data-nivel={a.nivel}>
                <time className="num" dateTime={new Date(a.t).toISOString()}>
                  {horaSeg(a.t)}
                </time>
                <span className="origen" data-origen={a.origen}>
                  {ORIGEN[a.origen]}
                </span>
                <span className="texto">
                  {a.nivel !== 'info' && <b>{a.nivel === 'error' ? 'Error' : 'Aviso'} · </b>}
                  {a.symbol && <span className="dim">{a.symbol} · </span>}
                  {a.texto}
                </span>
                <span className="num ms">{a.ms !== null ? `${numero(a.ms)} ms` : ''}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
