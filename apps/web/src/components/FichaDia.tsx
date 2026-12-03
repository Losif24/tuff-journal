'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useSimbolo } from '@/lib/simbolo';
import type { DiaJournal, FichaDia as Ficha, Nota } from '@/lib/types';
import { fechaHora, hora, partesDia, precio, sumaDias } from '@/lib/format';
import { Icono } from './Icono';
import { Esqueleto } from './Esqueleto';
import { FormNota } from './FormNota';
import { KpisDia, LineaDia, TablaMuros, textoFuente } from './DiaPartes';

function NotaVista({ n, symbol, onCambio, onBorrada }: { n: Nota; symbol: string; onCambio: (n: Nota) => void; onBorrada: (id: string) => void }) {
  const [editando, setEditando] = useState(false);
  const [confirma, setConfirma] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (editando) {
    return (
      <article className="nota">
        <FormNota
          symbol={symbol}
          day={n.day}
          nota={n}
          onListo={(x) => {
            onCambio(x);
            setEditando(false);
          }}
          onCancelar={() => setEditando(false)}
        />
      </article>
    );
  }
  return (
    <article className="nota">
      <header>
        {n.at !== null && <span>{hora(n.at)}</span>}
        {n.price !== null && <span>a {precio(n.price)}</span>}
        <span title={`Escrita ${fechaHora(n.createdAt)}`}>{n.updatedAt !== n.createdAt ? 'editada' : ''}</span>
        <span style={{ flex: 1 }} />
        <button type="button" className="btn fantasma icono" aria-label="Editar nota" title="Editar" onClick={() => setEditando(true)}>
          <Icono nombre="lapiz" tam={18} />
        </button>
        {confirma ? (
          <>
            <button
              type="button"
              className="btn peligro"
              onClick={async () => {
                try {
                  await api(`/journal/notes/${n.id}`, { method: 'DELETE' });
                  onBorrada(n.id);
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
            >
              Borrar
            </button>
            <button type="button" className="btn fantasma" onClick={() => setConfirma(false)}>
              No
            </button>
          </>
        ) : (
          <button type="button" className="btn fantasma icono" aria-label="Borrar nota" title="Borrar" onClick={() => setConfirma(true)}>
            <Icono nombre="papelera" tam={18} />
          </button>
        )}
      </header>
      <p>{n.body}</p>
      {n.tags.length > 0 && (
        <div className="etiquetas" aria-label="Etiquetas">
          {n.tags.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </div>
      )}
      {error && <p className="error-campo" role="alert">{error}</p>}
    </article>
  );
}

export function FichaDia({ day }: { day: string }) {
  const { symbol } = useSimbolo();
  const { data, error, recarga } = useApi<Ficha>(symbol ? `/journal/days/${day}?symbol=${symbol}` : null, 60_000);
  const [notas, setNotas] = useState<Nota[]>([]);
  const [dia, setDia] = useState<DiaJournal | null>(null);
  const [rehaciendo, setRehaciendo] = useState(false);

  useEffect(() => {
    if (data) {
      setNotas(data.notas);
      setDia(data.dia);
    }
  }, [data]);

  const f = partesDia(day);
  const hoy = new Date();
  const hoyStr = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}-${String(hoy.getDate()).padStart(2, '0')}`;
  const titulo = `${f.semana} ${f.dia} de ${f.mesLargo} de ${f.anio}`;

  return (
    <>
      <div className="titulo-pagina">
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', minWidth: 0 }}>
          <Link className="btn fantasma icono" href={`/journal/${sumaDias(day, -1)}`} aria-label="Día anterior" title="Día anterior">
            <Icono nombre="izq" />
          </Link>
          <h1 className="elipsis" style={{ textTransform: 'capitalize' }} title={titulo}>
            {titulo}
          </h1>
          {day < hoyStr && (
            <Link className="btn fantasma icono" href={`/journal/${sumaDias(day, 1)}`} aria-label="Día siguiente" title="Día siguiente">
              <Icono nombre="der" />
            </Link>
          )}
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
          <Link className="btn" href={`/heatmap?tf=5m&r=fechas&desde=${day}&hasta=${day}`}>
            Ver en el heatmap
          </Link>
          <button
            type="button"
            className="btn fantasma"
            disabled={rehaciendo || !symbol}
            onClick={async () => {
              setRehaciendo(true);
              try {
                setDia(await api<DiaJournal>(`/journal/days/${day}/rebuild?symbol=${symbol}`, { method: 'POST' }));
              } catch {
                /* el error se ve al recargar */
              }
              setRehaciendo(false);
              recarga();
            }}
          >
            {rehaciendo ? 'Recalculando…' : 'Recalcular'}
          </button>
        </div>
      </div>

      {error && <p className="aviso error" role="alert">{error}</p>}

      <section className="tarjeta" aria-labelledby="t-linea">
        <header>
          <h2 id="t-linea">Precio del día</h2>
          {dia && <span className="dim" style={{ fontSize: '0.8125rem' }}>{textoFuente(dia)}</span>}
        </header>
        {data ? <LineaDia serie={data.serie} notas={notas} /> : <Esqueleto alto="140px" etiqueta="Cargando el día" />}
      </section>

      {dia ? <KpisDia d={dia} /> : <Esqueleto alto="9rem" />}

      <section className="tarjeta" aria-labelledby="t-muros">
        <h2 id="t-muros">Muros del día</h2>
        {dia ? <TablaMuros d={dia} /> : <Esqueleto alto="6rem" />}
      </section>

      <section className="tarjeta" aria-labelledby="t-notas">
        <header>
          <h2 id="t-notas">
            {notas.length} {notas.length === 1 ? 'nota' : 'notas'}
          </h2>
        </header>
        {notas.length > 0 && (
          <div className="notas">
            {notas.map((n) => (
              <NotaVista
                key={n.id}
                n={n}
                symbol={symbol ?? ''}
                onCambio={(x) => setNotas((l) => l.map((y) => (y.id === x.id ? x : y)))}
                onBorrada={(id) => setNotas((l) => l.filter((y) => y.id !== id))}
              />
            ))}
          </div>
        )}
        {symbol && (
          <FormNota
            symbol={symbol}
            day={day}
            precioSugerido={dia?.c ?? null}
            onListo={(n) => setNotas((l) => [...l, n].sort((a, b) => (a.at ?? a.createdAt) - (b.at ?? b.createdAt)))}
          />
        )}
      </section>
    </>
  );
}
