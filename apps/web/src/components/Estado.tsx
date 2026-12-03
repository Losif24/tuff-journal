'use client';

import { useApi } from '@/lib/api';
import { fechaHora, hace, numero, pct } from '@/lib/format';
import { Esqueleto } from './Esqueleto';
import { Kpis } from './Kpis';

// Salud del servidor: grabador, base, archivo de Binance y resúmenes.
// Se refresca cada 5 s.  Sirve para saber si el journal se está llenando.

interface Moneda {
  symbol: string;
  listo: boolean;
  ultimoEvento: number | null;
  segundosSinEventos: number | null;
  resyncs: number;
  via: 'directo' | 'relevo' | null;
  error: string | null;
  niveles: number;
  cubre: { b: number; a: number } | null;
  minutosEnMemoria: number;
  tramoAbierto: { t: number; mins: number } | null;
  tramosEscritos: number;
  filasEscritas: number;
}

interface Status {
  version: string;
  ahora: number;
  arranque: number;
  segundosEncendido: number;
  grabador: { activo: boolean; conectado: boolean; desde: number; cola: number; vetoHasta: number | null; relevo: boolean; descartados: number; errorEscritura: string | null; monedas: Moneda[] };
  archivo: {
    dias: number;
    monedas: { symbol: string; hechos: number; pendientes: number; sinArchivo: boolean; error: string | null; ultimaRonda: number | null }[];
  };
  resumenes: { ultimo: number | null; error: string | null; hasta: Record<string, Record<string, number>> };
  journal: { zona: string; hoy: string; error: string | null };
  base: { modo: 'local' | 'replica' | 'remota'; host: string; filasEscritas: number; filasAlMesEstimadas: number; ultimoSync: number | null; errorSync: string | null };
  config: { symbols: string[]; bandPct: number; livePct: number; memoryHours: number; archiveDays: number; journalTz: string };
}

// Plan gratis de Turso: filas escritas al mes.  Si cambias de plan, cambia la cifra.
const LIMITE_MES = 10_000_000;

const MODO: Record<Status['base']['modo'], string> = {
  local: 'Archivo local, sin Turso',
  replica: 'Réplica local sincronizada con Turso',
  remota: 'Directo a Turso, sin réplica',
};

function Punto({ ok, texto }: { ok: boolean | null; texto: string }) {
  return (
    <span className="estado-punto" data-estado={ok === null ? 'conectando' : ok ? 'vivo' : 'cortado'}>
      <i aria-hidden="true" />
      {texto}
    </span>
  );
}

function Fallo({ texto }: { texto: string | null }) {
  return texto ? <p className="aviso error" role="alert">{texto}</p> : null;
}

export function Estado() {
  const { data: s, error } = useApi<Status>('/status', 5000);

  if (!s) {
    return (
      <>
        <div className="titulo-pagina">
          <h1>Estado</h1>
        </div>
        {error ? <p className="aviso error" role="alert">{error}</p> : <Esqueleto alto="20rem" etiqueta="Cargando el estado del servidor" />}
      </>
    );
  }

  const g = s.grabador;
  const usoMes = s.base.filasAlMesEstimadas / LIMITE_MES;

  return (
    <>
      <div className="titulo-pagina">
        <h1>Estado</h1>
        <Punto ok={g.activo ? g.conectado : null} texto={!g.activo ? 'Grabador apagado' : g.conectado ? 'Grabando el libro' : 'Sin conexión con Binance'} />
      </div>
      {error && <p className="aviso error" role="alert">Último intento: {error}</p>}

      <Kpis
        etiqueta="Resumen del servidor"
        items={[
          { nombre: 'Encendido', valor: hace(s.segundosEncendido * 1000), titulo: `Desde ${fechaHora(s.arranque)}` },
          { nombre: 'Monedas', valor: numero(s.config.symbols.length), titulo: s.config.symbols.join(', ') },
          { nombre: 'Filas escritas', valor: numero(s.base.filasEscritas), titulo: 'Desde que arrancó el servidor' },
          {
            nombre: 'Al mes (estimado)',
            valor: numero(s.base.filasAlMesEstimadas),
            tono: usoMes > 0.9 ? 'down' : undefined,
            titulo: `${pct(usoMes * 100, 0, false)} del plan gratis de Turso`,
          },
          { nombre: 'En cola', valor: numero(g.cola), unidad: 'filas' },
          { nombre: 'Versión', valor: s.version },
        ]}
      />

      <section className="tarjeta" aria-labelledby="t-grabador">
        <header>
          <h2 id="t-grabador">Grabador del libro</h2>
          <span className="dim" style={{ fontSize: '0.8125rem' }}>
            Graba ±{numero(s.config.bandPct)} % del precio en cubos de 5 pb · memoria {numero(s.config.memoryHours)} h
          </span>
        </header>
        <Fallo texto={g.errorEscritura} />
        {g.vetoHasta && (
          <p className="aviso">
            Binance veta la IP del servidor hasta el {fechaHora(g.vetoHasta)}. {g.relevo ? 'Mientras tanto la foto se pide al relevo de Vercel.' : 'Si ya hay libro, sigue grabando con la foto anterior.'}
          </p>
        )}
        {g.descartados > 0 && <p className="aviso">Se descartaron {numero(g.descartados)} filas porque la cola se llenó.</p>}
        <div style={{ overflowX: 'auto' }}>
          <table className="tabla">
            <caption className="sr">Estado del grabador por moneda</caption>
            <thead>
              <tr>
                <th scope="col">Moneda</th>
                <th scope="col">Libro</th>
                <th scope="col" className="der">Último dato</th>
                <th scope="col" className="der">Niveles</th>
                <th scope="col" className="der">Cubre</th>
                <th scope="col" className="der">Min. en memoria</th>
                <th scope="col" className="der">Tramos</th>
                <th scope="col" className="der">Filas</th>
                <th scope="col" className="der">Resyncs</th>
              </tr>
            </thead>
            <tbody>
              {g.monedas.map((m) => (
                <tr key={m.symbol}>
                  <th scope="row">{m.symbol}</th>
                  <td>
                    <Punto ok={m.listo ? true : m.error ? false : null} texto={m.listo ? (m.via === 'relevo' ? 'Al día (por el relevo)' : 'Al día') : m.error ? 'Error' : 'Sincronizando'} />
                  </td>
                  <td className="der">{m.segundosSinEventos === null ? '—' : `hace ${hace(m.segundosSinEventos * 1000)}`}</td>
                  <td className="der">{numero(m.niveles)}</td>
                  <td className="der">{m.cubre === null ? '—' : `−${numero(Math.max(0, m.cubre.b), 1)} / +${numero(Math.max(0, m.cubre.a), 1)} %`}</td>
                  <td className="der">{numero(m.minutosEnMemoria)}</td>
                  <td className="der">{numero(m.tramosEscritos)}</td>
                  <td className="der">{numero(m.filasEscritas)}</td>
                  <td className="der">{numero(m.resyncs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {g.monedas.map((m) =>
          !m.error ? null : m.listo ? (
            <p key={m.symbol} className="aviso">{`${m.symbol}: ${m.error}`}</p>
          ) : (
            <Fallo key={m.symbol} texto={`${m.symbol}: ${m.error}`} />
          ),
        )}
      </section>

      <section className="tarjeta" aria-labelledby="t-base">
        <header>
          <h2 id="t-base">Base de datos</h2>
          <Punto ok={s.base.errorSync ? false : s.base.modo === 'local' ? null : true} texto={MODO[s.base.modo]} />
        </header>
        <Kpis
          etiqueta="Base de datos"
          items={[
            { nombre: 'Servidor', valor: s.base.host, titulo: s.base.host },
            ...(s.base.modo === 'replica'
              ? [{ nombre: 'Último sync', valor: s.base.ultimoSync ? `hace ${hace(s.ahora - s.base.ultimoSync)}` : '—' }]
              : []),
            { nombre: 'Uso del plan gratis', valor: numero(usoMes * 100), unidad: '%', tono: usoMes > 0.9 ? 'down' : undefined },
          ]}
        />
        <div
          role="meter"
          aria-label="Filas al mes frente al plan gratis de Turso"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(Math.min(100, usoMes * 100))}
          style={{ height: '0.5rem', borderRadius: '0.25rem', background: 'var(--surface-2)', overflow: 'hidden' }}
        >
          <div
            style={{
              height: '100%',
              width: '100%',
              transformOrigin: 'left',
              transform: `scaleX(${Math.min(1, usoMes)})`,
              background: usoMes > 0.9 ? 'var(--bear)' : 'var(--ink-dim)',
            }}
          />
        </div>
        <p className="dim" style={{ fontSize: '0.8125rem' }}>
          Estimado con el ritmo desde el arranque. El plan gratis cubre {numero(LIMITE_MES)} filas escritas al mes; si te pasas, baja BAND_PCT.
        </p>
        <Fallo texto={s.base.errorSync} />
      </section>

      <section className="tarjeta" aria-labelledby="t-archivo">
        <header>
          <h2 id="t-archivo">Archivo de Binance</h2>
          <span className="dim" style={{ fontSize: '0.8125rem' }}>
            Últimos {numero(s.archivo.dias)} días
          </span>
        </header>
        <table className="tabla">
          <caption className="sr">Días del archivo público de Binance ya guardados</caption>
          <thead>
            <tr>
              <th scope="col">Moneda</th>
              <th scope="col" className="der">Días guardados</th>
              <th scope="col" className="der">Pendientes</th>
              <th scope="col" className="der">Última ronda</th>
            </tr>
          </thead>
          <tbody>
            {s.archivo.monedas.map((m) => (
              <tr key={m.symbol}>
                <th scope="row">{m.symbol}</th>
                <td className="der">{numero(m.hechos)}</td>
                <td className="der">{m.sinArchivo ? 'Binance no lo publica' : numero(m.pendientes)}</td>
                <td className="der">{m.ultimaRonda ? `hace ${hace(s.ahora - m.ultimaRonda)}` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {s.archivo.monedas.map((m) => (m.error ? <Fallo key={m.symbol} texto={`${m.symbol}: ${m.error}`} /> : null))}
      </section>

      <section className="tarjeta" aria-labelledby="t-resumen">
        <header>
          <h2 id="t-resumen">Resúmenes y journal</h2>
          <span className="dim" style={{ fontSize: '0.8125rem' }}>
            {s.resumenes.ultimo ? `Última pasada hace ${hace(s.ahora - s.resumenes.ultimo)}` : 'Aún sin pasada'}
          </span>
        </header>
        <Kpis
          etiqueta="Journal"
          items={[
            { nombre: 'Hoy en el journal', valor: s.journal.hoy },
            { nombre: 'Zona horaria', valor: s.journal.zona, titulo: s.journal.zona },
          ]}
        />
        {Object.keys(s.resumenes.hasta).length > 0 && (
          <table className="tabla">
            <caption className="sr">Hasta dónde están resumidas las temporalidades largas</caption>
            <thead>
              <tr>
                <th scope="col">Moneda</th>
                {['15m', '1h', '4h', '1d'].map((tf) => (
                  <th key={tf} scope="col" className="der">
                    {tf}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(s.resumenes.hasta).map(([sym, tfs]) => (
                <tr key={sym}>
                  <th scope="row">{sym}</th>
                  {['15m', '1h', '4h', '1d'].map((tf) => (
                    <td key={tf} className="der">
                      {tfs[tf] ? fechaHora(tfs[tf]) : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Fallo texto={s.resumenes.error} />
        <Fallo texto={s.journal.error} />
      </section>
    </>
  );
}
