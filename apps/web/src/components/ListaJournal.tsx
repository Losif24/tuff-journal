'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, useApi } from '@/lib/api';
import { useSimbolo } from '@/lib/simbolo';
import type { DiaJournal, ListaDias } from '@/lib/types';
import { numero, partesDia, pct } from '@/lib/format';
import { Icono } from './Icono';
import { Esqueleto } from './Esqueleto';
import { KpisDia, TablaMuros, textoFuente } from './DiaPartes';

// Un renglón por día, de hoy hacia atrás.  «+» abre el resumen en el sitio;
// el día completo (línea, notas) está a un toque.

function Dia({ d, abierto, alternar }: { d: DiaJournal; abierto: boolean; alternar: () => void }) {
  const f = partesDia(d.day);
  const cuerpo = `dia-${d.day}`;
  const tono = (d.cambioPct ?? 0) > 0 ? 'up' : (d.cambioPct ?? 0) < 0 ? 'down' : '';
  return (
    <li className="dia" style={{ listStyle: 'none' }}>
      <h3>
        <button type="button" className="dia-boton" aria-expanded={abierto} aria-controls={cuerpo} onClick={alternar}>
          <span className="dia-fecha">
            <b>{f.dia}</b>
            <small>{f.mes}</small>
          </span>
          <span className="dia-resumen">
            <span className="elipsis" style={{ textTransform: 'capitalize' }}>
              {f.semana}
              {d.parcial && <span className="dim"> · en curso</span>}
            </span>
            <span className="linea2 elipsis" title={textoFuente(d)}>
              {textoFuente(d)}
            </span>
          </span>
          <span className="dia-cifras">
            <span className={tono}>{pct(d.cambioPct)}</span>
            <span className="dim" style={{ fontSize: '0.8125rem' }}>
              {numero(d.notas ?? 0)} {(d.notas ?? 0) === 1 ? 'nota' : 'notas'}
            </span>
          </span>
          <span className="mas-menos" aria-hidden="true">
            <Icono nombre={abierto ? 'menos' : 'mas'} />
          </span>
        </button>
      </h3>
      {abierto && (
        <div className="dia-cuerpo" id={cuerpo}>
          <KpisDia d={d} />
          <TablaMuros d={d} />
          <div>
            <Link className="btn" href={`/journal/${d.day}`}>
              Abrir el día y sus notas
            </Link>
          </div>
        </div>
      )}
    </li>
  );
}

export function ListaJournal() {
  const { symbol } = useSimbolo();
  const primera = useApi<ListaDias>(symbol ? `/journal/days?symbol=${symbol}&limit=30` : null, 60_000);
  const [mas, setMas] = useState<DiaJournal[]>([]);
  const [siguiente, setSiguiente] = useState<string | null>(null);
  const [cargandoMas, setCargandoMas] = useState(false);
  const [errorMas, setErrorMas] = useState<string | null>(null);
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set());

  useEffect(() => {
    setMas([]);
    setSiguiente(null);
  }, [symbol]);
  useEffect(() => {
    if (primera.data && !mas.length) setSiguiente(primera.data.siguiente);
  }, [primera.data, mas.length]);

  const dias = [...(primera.data?.items ?? []), ...mas];

  async function cargaMas() {
    if (!symbol || !siguiente) return;
    setCargandoMas(true);
    setErrorMas(null);
    try {
      const r = await api<ListaDias>(`/journal/days?symbol=${symbol}&limit=30&before=${siguiente}`);
      setMas((m) => [...m, ...r.items]);
      setSiguiente(r.siguiente);
    } catch (e) {
      setErrorMas((e as Error).message);
    }
    setCargandoMas(false);
  }

  const alternar = (day: string) =>
    setAbiertos((s) => {
      const n = new Set(s);
      if (n.has(day)) n.delete(day);
      else n.add(day);
      return n;
    });

  return (
    <>
      <div className="titulo-pagina">
        <h1>Journal</h1>
        <span className="dim">{symbol ?? ''}</span>
      </div>
      {primera.error && <p className="aviso error" role="alert">{primera.error}</p>}
      {!primera.data && primera.cargando && (
        <div style={{ display: 'grid', gap: '2px' }}>
          {Array.from({ length: 6 }, (_, i) => (
            <Esqueleto key={i} alto="4rem" etiqueta={i === 0 ? 'Cargando los días' : undefined} />
          ))}
        </div>
      )}
      {primera.data && !dias.length && (
        <div className="vacio tarjeta">
          <p>Aún no hay días con datos.</p>
          <p className="ayuda">En cuanto el grabador cierre su primer tramo de 5 min, hoy aparecerá aquí.</p>
        </div>
      )}
      {dias.length > 0 && (
        <ul className="dias" style={{ margin: 0, padding: 0 }}>
          {dias.map((d) => (
            <Dia key={d.day} d={d} abierto={abiertos.has(d.day)} alternar={() => alternar(d.day)} />
          ))}
        </ul>
      )}
      {errorMas && <p className="aviso error" role="alert">{errorMas}</p>}
      {siguiente && (
        <div>
          <button type="button" className="btn" onClick={cargaMas} disabled={cargandoMas}>
            {cargandoMas ? 'Cargando…' : 'Ver 30 días más'}
          </button>
        </div>
      )}
    </>
  );
}
