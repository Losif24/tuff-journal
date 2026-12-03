'use client';

import { useEffect, useState } from 'react';
import type { Vivo, VivoMsg } from './types';

// El libro de ahora, por Server-Sent Events (1 por segundo).  Si se corta,
// vuelve a intentar con espera creciente (1 s → 30 s).  Si el flujo no trae
// nada en 4 s (un proxy que lo acumula), pide la foto cada 2 s como respaldo.

export type Conexion = 'conectando' | 'vivo' | 'sin-libro' | 'cortado';

export function useLive(symbol: string | null): { vivo: Vivo | null; conexion: Conexion } {
  const [vivo, setVivo] = useState<Vivo | null>(null);
  const [conexion, setConexion] = useState<Conexion>('conectando');

  useEffect(() => {
    if (!symbol) return;
    let es: EventSource | null = null;
    let espera = 1000;
    let reloj: number | undefined;
    let cerrado = false;
    let ultimo = Date.now();
    setVivo(null);

    const aplica = (m: VivoMsg) => {
      ultimo = Date.now();
      setVivo(m.vivo);
      setConexion(m.vivo ? 'vivo' : 'sin-libro');
    };
    const respaldo = window.setInterval(() => {
      if (Date.now() - ultimo < 4000) return;
      fetch(`/api/v1/live/snapshot?symbol=${encodeURIComponent(symbol)}`, { cache: 'no-store' })
        .then((r) => (r.ok ? (r.json() as Promise<VivoMsg>) : null))
        .then((m) => {
          if (m && !cerrado) aplica(m);
        })
        .catch(() => undefined);
    }, 2000);
    setConexion('conectando');

    const abre = () => {
      es = new EventSource(`/api/v1/live?symbol=${encodeURIComponent(symbol)}`);
      es.onmessage = (ev) => {
        espera = 1000;
        try {
          aplica(JSON.parse(ev.data) as VivoMsg);
        } catch {
          /* mensaje roto: se ignora */
        }
      };
      es.onerror = () => {
        es?.close();
        if (cerrado) return;
        setConexion('cortado');
        // ¿Caducó la sesión?  Entonces no tiene sentido insistir.
        fetch('/api/v1/auth/me', { cache: 'no-store' }).then((r) => {
          if (r.status === 401) window.location.assign('/login');
        }).catch(() => undefined);
        reloj = window.setTimeout(abre, espera);
        espera = Math.min(30_000, espera * 2);
      };
    };
    abre();
    return () => {
      cerrado = true;
      window.clearTimeout(reloj);
      window.clearInterval(respaldo);
      es?.close();
    };
  }, [symbol]);

  return { vivo, conexion };
}
