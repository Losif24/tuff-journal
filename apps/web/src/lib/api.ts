'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Todo pasa por /api/v1 (el proxy de la web añade tu sesión).  Si la sesión
// caducó, de vuelta a la entrada.

export class ErrorApi extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(ruta: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/v1${ruta}`, {
    ...init,
    headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}), ...init?.headers },
    cache: 'no-store',
  });
  if (r.status === 401) {
    window.location.assign('/login');
    throw new ErrorApi('La sesión caducó.', 401);
  }
  if (r.status === 204) return undefined as T;
  const j = await r.json().catch(() => null);
  if (!r.ok) {
    const m = j?.message;
    throw new ErrorApi(Array.isArray(m) ? m.join(' ') : String(m ?? `Error ${r.status}`), r.status);
  }
  return j as T;
}

export interface Estado<T> {
  data: T | null;
  error: string | null;
  cargando: boolean;
  recarga: () => void;
}

// Pide `ruta` (null = nada) y la repite cada `cadaMs` si se indica.  Mientras
// recarga conserva lo último para que la pantalla no parpadee.
export function useApi<T>(ruta: string | null, cadaMs = 0): Estado<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(Boolean(ruta));
  const [vuelta, setVuelta] = useState(0);
  const rutaActual = useRef(ruta);

  useEffect(() => {
    if (rutaActual.current !== ruta) {
      rutaActual.current = ruta;
      setData(null);
    }
    if (!ruta) return;
    const ctl = new AbortController();
    setCargando(true);
    api<T>(ruta, { signal: ctl.signal })
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => {
        if ((e as Error).name !== 'AbortError') setError((e as Error).message);
      })
      .finally(() => {
        if (!ctl.signal.aborted) setCargando(false);
      });
    return () => ctl.abort();
  }, [ruta, vuelta]);

  useEffect(() => {
    if (!ruta || !cadaMs) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setVuelta((v) => v + 1);
    }, cadaMs);
    return () => window.clearInterval(id);
  }, [ruta, cadaMs]);

  const recarga = useCallback(() => setVuelta((v) => v + 1), []);
  return { data, error, cargando, recarga };
}
