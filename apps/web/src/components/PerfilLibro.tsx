'use client';

import type { Vivo } from '@/lib/types';
import { precio, usd } from '@/lib/format';

// El libro de ahora como barras: ventas arriba (rojo), compras abajo (verde),
// el medio en dorado.  Cifra dentro de la barra; los 3 muros más fuertes
// de cada lado, más llenos.  Ancho por `transform` (sin recalcular diseño).

const FILAS = 14;

export function PerfilLibro({ vivo }: { vivo: Vivo }) {
  const asks = vivo.asks.slice(0, FILAS);
  const bids = vivo.bids.slice(0, FILAS);
  const max = Math.max(1, ...asks.map(([p, q]) => p * q), ...bids.map(([p, q]) => p * q));
  const murosA = new Set(vivo.muros.a.map(([p]) => p));
  const murosB = new Set(vivo.muros.b.map(([p]) => p));

  const fila = ([p, q]: [number, number], lado: 'venta' | 'compra', muro: boolean) => {
    const u = p * q;
    return (
      <div className="fila" key={`${lado}${p}`}>
        <span className="px">{precio(p)}</span>
        <div className={`barra ${lado}${muro ? ' muro' : ''}`}>
          <b style={{ transform: `scaleX(${Math.max(0.01, u / max)})` }} />
          <span>
            {usd(u)}
            {muro && <span className="unidad">muro</span>}
          </span>
        </div>
      </div>
    );
  };

  return (
    <div className="perfil" role="group" aria-label="Libro de órdenes ahora: precio y dólares puestos en cada franja">
      {[...asks].reverse().map((r) => fila(r, 'venta', murosA.has(r[0])))}
      <div className="medio">
        <span className="px">{precio(vivo.mid)}</span>
        <span className="dim" style={{ fontWeight: 400, paddingInlineStart: '0.5rem' }}>
          spread {precio(vivo.spread)}
        </span>
      </div>
      {bids.map((r) => fila(r, 'compra', murosB.has(r[0])))}
    </div>
  );
}
