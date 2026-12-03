'use client';

import { useCallback, useEffect, useState } from 'react';

// Cómo se pinta el precio sobre el heatmap: línea de cierres o velas.
// Se recuerda en este navegador y se sincroniza entre pestañas.

export type ModoPrecio = 'linea' | 'velas';

const CLAVE = 'tj.modoPrecio';
const EVENTO = 'tj:modoPrecio';

function lee(): ModoPrecio {
  try {
    return localStorage.getItem(CLAVE) === 'linea' ? 'linea' : 'velas';
  } catch {
    return 'velas';
  }
}

export function useModoPrecio(): [ModoPrecio, (m: ModoPrecio) => void] {
  const [modo, setModo] = useState<ModoPrecio>('velas');

  useEffect(() => {
    setModo(lee());
    const sync = () => setModo(lee());
    window.addEventListener('storage', sync);
    window.addEventListener(EVENTO, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(EVENTO, sync);
    };
  }, []);

  const pon = useCallback((m: ModoPrecio) => {
    setModo(m);
    try {
      localStorage.setItem(CLAVE, m);
    } catch {
      /* modo privado: vale sólo para esta visita */
    }
    window.dispatchEvent(new Event(EVENTO));
  }, []);

  return [modo, pon];
}
