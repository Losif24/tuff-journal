'use client';

import { useId, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import type { Nota } from '@/lib/types';
import { precio as fmtPrecio } from '@/lib/format';

// Escribir o cambiar una nota.  Sólo el texto es obligatorio; hora y precio
// la marcan sobre la línea del día.  Etiquetas separadas por comas.

interface Props {
  symbol: string;
  day: string;
  nota?: Nota;
  precioSugerido?: number | null;
  onListo: (n: Nota) => void;
  onCancelar?: () => void;
}

function horaDe(t: number | null): string {
  if (t === null) return '';
  const d = new Date(t);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function FormNota({ symbol, day, nota, precioSugerido, onListo, onCancelar }: Props) {
  const id = useId();
  const [texto, setTexto] = useState(nota?.body ?? '');
  const [hora, setHora] = useState(horaDe(nota?.at ?? null));
  const [precio, setPrecio] = useState(nota?.price !== null && nota?.price !== undefined ? String(nota.price) : '');
  const [tags, setTags] = useState(nota?.tags.join(', ') ?? '');
  const [errores, setErrores] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  async function envia(e: FormEvent) {
    e.preventDefault();
    const err: Record<string, string> = {};
    if (!texto.trim()) err.texto = 'Escribe la nota.';
    if (texto.length > 4000) err.texto = 'Máximo 4000 caracteres.';
    let at: number | null = null;
    if (hora) {
      const m = /^(\d{1,2}):(\d{2})$/.exec(hora);
      if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) err.hora = 'Usa HH:MM, por ejemplo 09:30.';
      else at = new Date(`${day}T${m[1].padStart(2, '0')}:${m[2]}:00`).getTime();
    }
    let px: number | null = null;
    if (precio.trim()) {
      px = Number(precio.replace(/\s/g, '').replace(',', '.'));
      if (!Number.isFinite(px) || px <= 0) err.precio = 'Escribe un precio válido.';
    }
    setErrores(err);
    if (Object.keys(err).length) return;
    setGuardando(true);
    setGeneral(null);
    try {
      const cuerpo = { symbol, day, body: texto.trim(), at, price: px, tags };
      const n = nota
        ? await api<Nota>(`/journal/notes/${nota.id}`, { method: 'PATCH', body: JSON.stringify(cuerpo) })
        : await api<Nota>('/journal/notes', { method: 'POST', body: JSON.stringify(cuerpo) });
      if (!nota) {
        setTexto('');
        setHora('');
        setPrecio('');
        setTags('');
      }
      onListo(n);
    } catch (e2) {
      setGeneral((e2 as Error).message);
    }
    setGuardando(false);
  }

  return (
    <form onSubmit={envia} noValidate style={{ display: 'grid', gap: '0.75rem' }}>
      <div className="campo">
        <label htmlFor={`${id}-t`}>{nota ? 'Nota' : 'Nueva nota'}</label>
        <textarea
          id={`${id}-t`}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          maxLength={4000}
          aria-invalid={errores.texto ? true : undefined}
          aria-describedby={`${id}-ta`}
          placeholder="Qué viste, qué hiciste, qué aprendiste."
        />
        <span id={`${id}-ta`} className={errores.texto ? 'error-campo' : 'ayuda num'}>
          {errores.texto ?? `${texto.length} / 4000`}
        </span>
      </div>
      <div style={{ display: 'grid', gap: '0.75rem', gridTemplateColumns: 'repeat(auto-fit, minmax(9rem, 1fr))' }}>
        <div className="campo">
          <label htmlFor={`${id}-h`}>Hora (opcional)</label>
          <input
            id={`${id}-h`}
            className="entrada num"
            inputMode="numeric"
            placeholder="HH:MM"
            value={hora}
            onChange={(e) => setHora(e.target.value.replace(/[^\d:]/g, '').slice(0, 5))}
            aria-invalid={errores.hora ? true : undefined}
            aria-describedby={errores.hora ? `${id}-he` : undefined}
          />
          {errores.hora && <span id={`${id}-he`} className="error-campo">{errores.hora}</span>}
        </div>
        <div className="campo">
          <label htmlFor={`${id}-p`}>Precio (opcional)</label>
          <input
            id={`${id}-p`}
            className="entrada num"
            inputMode="decimal"
            placeholder={precioSugerido ? fmtPrecio(precioSugerido) : ''}
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
            aria-invalid={errores.precio ? true : undefined}
            aria-describedby={errores.precio ? `${id}-pe` : undefined}
          />
          {errores.precio && <span id={`${id}-pe`} className="error-campo">{errores.precio}</span>}
        </div>
        <div className="campo">
          <label htmlFor={`${id}-e`}>Etiquetas</label>
          <input
            id={`${id}-e`}
            className="entrada"
            placeholder="muro, ruptura"
            value={tags}
            onChange={(e) => setTags(e.target.value)}
            autoCapitalize="none"
          />
        </div>
      </div>
      <p className="error-campo" role="alert" aria-live="assertive">
        {general ?? ''}
      </p>
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
        <button type="submit" className="btn primario" disabled={guardando}>
          {guardando ? 'Guardando…' : nota ? 'Guardar cambios' : 'Guardar nota'}
        </button>
        {onCancelar && (
          <button type="button" className="btn fantasma" onClick={onCancelar}>
            Cancelar
          </button>
        )}
      </div>
    </form>
  );
}
