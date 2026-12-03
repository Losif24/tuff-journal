import type { ReactNode } from 'react';

export interface Kpi {
  nombre: string;
  valor: ReactNode;
  unidad?: string;
  tono?: 'up' | 'down';
  titulo?: string;
}

// Fila de cifras: el número primero y grande; la unidad, ligera.
export function Kpis({ items, etiqueta }: { items: Kpi[]; etiqueta: string }) {
  return (
    <dl className="kpis" aria-label={etiqueta} style={{ margin: 0 }}>
      {items.map((k) => (
        <div className="kpi" key={k.nombre} title={k.titulo}>
          <dt className="nombre">{k.nombre}</dt>
          <dd className={`valor elipsis${k.tono ? ` ${k.tono}` : ''}`} style={{ margin: 0 }}>
            {k.valor}
            {k.unidad && <span className="unidad">{k.unidad}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}
