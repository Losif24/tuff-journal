'use client';

import { useEffect, useRef, useState, type KeyboardEvent } from 'react';

// Fecha en tres casillas (DD / MM / AAAA) sin abrir calendario: al llenar
// una salta a la siguiente; con borrar en una vacía vuelve a la anterior.

interface Props {
  etiqueta: string;
  valor: string | null; // 'AAAA-MM-DD'
  onCambio: (v: string | null) => void;
  error?: string | null;
}

function valida(d: string, m: string, a: string): string | null {
  if (d.length < 1 || m.length < 1 || a.length !== 4) return null;
  const iso = `${a}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const t = new Date(`${iso}T12:00:00Z`);
  return !Number.isNaN(t.getTime()) && t.toISOString().slice(0, 10) === iso ? iso : null;
}

export function CamposFecha({ etiqueta, valor, onCambio, error }: Props) {
  const [d, setD] = useState('');
  const [m, setM] = useState('');
  const [a, setA] = useState('');
  const refs = [useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null), useRef<HTMLInputElement>(null)];
  const id = etiqueta.toLowerCase().replace(/\W+/g, '-');

  useEffect(() => {
    if (!valor) return;
    const [aa, mm, dd] = valor.split('-');
    setA(aa);
    setM(mm);
    setD(dd);
  }, [valor]);

  const cambia = (i: number, bruto: string) => {
    const largo = i === 2 ? 4 : 2;
    const v = bruto.replace(/\D/g, '').slice(0, largo);
    const nd = i === 0 ? v : d;
    const nm = i === 1 ? v : m;
    const na = i === 2 ? v : a;
    if (i === 0) setD(v);
    if (i === 1) setM(v);
    if (i === 2) setA(v);
    if (v.length === largo && i < 2) refs[i + 1].current?.focus();
    onCambio(valida(nd, nm, na));
  };

  const tecla = (i: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !e.currentTarget.value && i > 0) refs[i - 1].current?.focus();
    if (e.key === '/' || e.key === '-') {
      e.preventDefault();
      if (i < 2) refs[i + 1].current?.focus();
    }
  };

  return (
    <div className="campo" role="group" aria-labelledby={`${id}-et`} aria-describedby={error ? `${id}-err` : undefined}>
      <span className="etiqueta" id={`${id}-et`}>
        {etiqueta}
      </span>
      <div className="fecha">
        <input
          ref={refs[0]}
          inputMode="numeric"
          autoComplete="off"
          aria-label="Día"
          placeholder="DD"
          value={d}
          onChange={(e) => cambia(0, e.target.value)}
          onKeyDown={tecla(0)}
          aria-invalid={error ? true : undefined}
        />
        <span aria-hidden="true">/</span>
        <input
          ref={refs[1]}
          inputMode="numeric"
          autoComplete="off"
          aria-label="Mes"
          placeholder="MM"
          value={m}
          onChange={(e) => cambia(1, e.target.value)}
          onKeyDown={tecla(1)}
          aria-invalid={error ? true : undefined}
        />
        <span aria-hidden="true">/</span>
        <input
          ref={refs[2]}
          className="anio"
          inputMode="numeric"
          autoComplete="off"
          aria-label="Año"
          placeholder="AAAA"
          value={a}
          onChange={(e) => cambia(2, e.target.value)}
          onKeyDown={tecla(2)}
          aria-invalid={error ? true : undefined}
        />
      </div>
      {error && (
        <span className="error-campo" id={`${id}-err`}>
          {error}
        </span>
      )}
    </div>
  );
}
