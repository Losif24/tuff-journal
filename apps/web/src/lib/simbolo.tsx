'use client';

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useApi } from './api';
import type { Simbolos } from './types';

// La moneda elegida, compartida por todas las pantallas y recordada en el equipo.

interface Ctx {
  symbol: string | null;
  symbols: string[];
  cambia: (s: string) => void;
}

const SimboloCtx = createContext<Ctx>({ symbol: null, symbols: [], cambia: () => undefined });
const CLAVE = 'tj:symbol';

export function SimboloProvider({ children }: { children: ReactNode }) {
  const { data } = useApi<Simbolos>('/symbols');
  const [symbol, setSymbol] = useState<string | null>(null);

  useEffect(() => {
    if (!data?.symbols.length) return;
    const guardado = window.localStorage.getItem(CLAVE);
    setSymbol(guardado && data.symbols.includes(guardado) ? guardado : data.symbols[0]);
  }, [data]);

  const cambia = useCallback((s: string) => {
    setSymbol(s);
    window.localStorage.setItem(CLAVE, s);
  }, []);

  return <SimboloCtx.Provider value={{ symbol, symbols: data?.symbols ?? [], cambia }}>{children}</SimboloCtx.Provider>;
}

export const useSimbolo = () => useContext(SimboloCtx);
