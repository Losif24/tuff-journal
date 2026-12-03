'use client';

import type { ModoPrecio } from '@/lib/modoPrecio';

// Línea o velas sobre el heatmap.  Icono + texto: el texto dice qué hace.
export function SelectorPrecio({ modo, onCambio }: { modo: ModoPrecio; onCambio: (m: ModoPrecio) => void }) {
  return (
    <div className="segmentado selector-precio" role="group" aria-label="Cómo se ve el precio">
      <button type="button" aria-pressed={modo === 'velas'} onClick={() => onCambio('velas')}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="currentColor">
          <rect x="3" y="5" width="3" height="6" />
          <rect x="4" y="2" width="1" height="12" />
          <rect x="10" y="3" width="3" height="7" />
          <rect x="11" y="1" width="1" height="13" />
        </svg>
        Velas
      </button>
      <button type="button" aria-pressed={modo === 'linea'} onClick={() => onCambio('linea')}>
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor"
          strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M1.5 12 6 7l3 3 5.5-6.5" />
        </svg>
        Línea
      </button>
    </div>
  );
}
