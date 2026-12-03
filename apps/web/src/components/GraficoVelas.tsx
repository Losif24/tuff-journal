'use client';

import { useEffect, useRef, useState } from 'react';
import type { Rejilla, Vela } from '@/lib/flujo';
import { diaMes, hora } from '@/lib/format';

// Velas en canvas, en píxeles físicos:
// ranura = ancho / (velas + hueco vivo), separación clamp(16 %, 1–4 px),
// cuerpo 80–92 % impar (tope 23 px), cuerpo mínimo 5 px, mechas = extremos reales.
// Escala = rango visible con 3 % de margen.  El cursor (índice) es común a
// todos los paneles: la línea vertical se ve en todos y la ficha en el que se toca.

export const HUECO_VIVO = 2; // ranuras libres a la derecha de la última vela
const EJE_Y = 68;
const EJE_X = 20;
const ARRIBA = 24; // sitio para la cabecera
const FONDO = '#131316';
const REJILLA = '#26262b';
const TEXTO = '#8b8b94';
const ALZA = '#26a69a';
const BAJA = '#ef5350';

interface Props {
  velas: (Vela | null)[];
  r: Rejilla;
  alto: number;
  titulo: string;
  fmt: (v: number) => string;
  cursor: number | null;
  onCursor: (i: number | null) => void;
  etiqueta: string;
}

export function GraficoVelas({ velas, r, alto, titulo, fmt, cursor, onCursor, etiqueta }: Props) {
  const caja = useRef<HTMLDivElement>(null);
  const lienzo = useRef<HTMLCanvasElement>(null);
  const [ancho, setAncho] = useState(0);
  const [encima, setEncima] = useState(false);

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAncho(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  let min = Infinity;
  let max = -Infinity;
  for (const v of velas) if (v) (min = Math.min(min, v.l)), (max = Math.max(max, v.h));
  const hay = Number.isFinite(min);
  if (!hay) (min = 0), (max = 1);
  if (max === min) (max += Math.abs(max) * 0.001 || 1), (min -= Math.abs(min) * 0.001 || 1);
  const marg = (max - min) * 0.03;
  min -= marg;
  max += marg;

  const anchoX = Math.max(1, ancho - EJE_Y);
  const altoY = Math.max(1, alto - EJE_X - ARRIBA);
  const ranura = anchoX / (r.n + HUECO_VIVO); // px CSS
  const xc = (i: number) => (i + 0.5) * ranura;
  const y = (v: number) => ARRIBA + ((max - v) / (max - min)) * altoY;

  useEffect(() => {
    const cv = lienzo.current;
    if (!cv || !ancho) return;
    const dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(ancho * dpr);
    cv.height = Math.round(alto * dpr);
    const g = cv.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = FONDO;
    g.fillRect(0, 0, cv.width, cv.height);

    // Rejilla y cifras (en px CSS).
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.font = '12px system-ui, sans-serif';
    g.textBaseline = 'middle';
    g.fillStyle = TEXTO;
    g.lineWidth = 1;
    if (hay) {
      const paso = redondo((max - min) / (alto < 180 ? 3 : 5));
      for (let v = Math.ceil(min / paso) * paso; v <= max; v += paso) {
        const py = Math.round(y(v)) + 0.5;
        const esCero = Math.abs(v) < paso / 2;
        g.strokeStyle = esCero ? '#3a3a41' : REJILLA;
        g.setLineDash(esCero ? [] : [2, 4]);
        g.beginPath();
        g.moveTo(0, py);
        g.lineTo(anchoX, py);
        g.stroke();
        g.fillText(fmt(esCero ? 0 : v), anchoX + 8, py);
      }
      g.setLineDash([]);
    }

    // Horas abajo: unas 6 marcas en límites de vela.
    const largo = r.n * r.paso > 26 * 3_600_000;
    g.textBaseline = 'alphabetic';
    g.textAlign = 'center';
    const cada = Math.max(1, Math.round(r.n / 6));
    for (let i = cada; i < r.n - cada / 2; i += cada) {
      const t = r.t0 + i * r.paso;
      g.fillText(largo ? `${diaMes(t)} ${hora(t)}` : hora(t), xc(i), alto - 6);
    }
    g.textAlign = 'start';

    // Velas en píxeles físicos.
    g.setTransform(1, 0, 0, 1, 0, 0);
    const slot = ranura * dpr;
    const sep = Math.min(4, Math.max(1, slot * 0.16));
    const frac = Math.min(0.92, Math.max(0.8, (slot - sep) / slot));
    let cuerpo = Math.max(1, Math.floor(slot * frac));
    if (cuerpo % 2 === 0) cuerpo += 1; // impar: la mecha cae en el centro
    cuerpo = Math.min(23, cuerpo);
    const mecha = Math.max(1, Math.round(dpr));
    const minCuerpo = Math.min(5, Math.max(1, Math.round(altoY * dpr * 0.02)));
    const Y = (v: number) => y(v) * dpr;
    velas.forEach((v, i) => {
      if (!v) return;
      const cx = Math.floor(xc(i) * dpr);
      g.fillStyle = v.c >= v.o ? ALZA : BAJA;
      const yh = Math.round(Y(v.h));
      const yl = Math.round(Y(v.l));
      g.fillRect(cx - Math.floor(mecha / 2), yh, mecha, Math.max(1, yl - yh));
      let a = Math.round(Y(Math.max(v.o, v.c)));
      let b = Math.round(Y(Math.min(v.o, v.c)));
      if (b - a < minCuerpo) {
        const m = (a + b) / 2;
        a = Math.round(m - minCuerpo / 2);
        b = a + minCuerpo;
      }
      g.fillRect(cx - Math.floor(cuerpo / 2), a, cuerpo, b - a);
    });

    // Cursor común.
    if (cursor !== null && cursor < r.n) {
      const px = Math.floor(xc(cursor) * dpr) + 0.5;
      g.strokeStyle = '#5c5c66';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(px, ARRIBA * dpr);
      g.lineTo(px, (ARRIBA + altoY) * dpr);
      g.stroke();
    }
  });

  const mueve = (cx: number) => {
    const rc = caja.current?.getBoundingClientRect();
    if (!rc) return;
    const px = cx - rc.left;
    const i = Math.floor(px / ranura);
    onCursor(px < 0 || px > anchoX || i >= r.n ? null : Math.max(0, i));
  };

  // Cabecera: la vela del cursor o, sin cursor, la última con datos.
  let iv = cursor !== null && velas[cursor] ? cursor : -1;
  if (iv < 0) for (let i = velas.length - 1; i >= 0; i--) if (velas[i]) (iv = i), (i = -1);
  const vc = iv >= 0 ? velas[iv] : null;
  const d = vc ? vc.c - vc.o : 0;
  const ficha = encima && cursor !== null ? velas[cursor] : null;
  const aLaIzq = cursor !== null && xc(cursor) > anchoX / 2;

  return (
    <div
      ref={caja}
      className="velas"
      style={{ height: alto }}
      onPointerMove={(e) => mueve(e.clientX)}
      onPointerDown={(e) => mueve(e.clientX)}
      onPointerEnter={() => setEncima(true)}
      onPointerLeave={() => {
        setEncima(false);
        onCursor(null);
      }}
    >
      <canvas ref={lienzo} role="img" aria-label={etiqueta} style={{ width: '100%', height: alto }} />
      <div className="velas-cab">
        <span className="elipsis">{titulo}</span>
        {vc ? (
          <>
            <b className="num">{fmt(vc.c)}</b>
            <span className="num" data-signo={Math.sign(d)}>
              {d > 0 ? '+' : d < 0 ? '−' : ''}
              {fmt(Math.abs(d))}
            </span>
          </>
        ) : (
          <span className="dim">sin datos en el rango</span>
        )}
      </div>
      {ficha && cursor !== null && (
        <div
          className="lineas-dato"
          style={aLaIzq ? { right: ancho - xc(cursor) + 12 } : { left: xc(cursor) + 12 }}
          aria-hidden="true"
        >
          <time className="num">{`${diaMes(r.t0 + cursor * r.paso)} ${hora(r.t0 + cursor * r.paso)}`}</time>
          {(['Apertura', 'Máximo', 'Mínimo', 'Cierre'] as const).map((n, k) => (
            <div key={n}>
              <span>{n}</span>
              <b className="num">{fmt([ficha.o, ficha.h, ficha.l, ficha.c][k])}</b>
            </div>
          ))}
          <div>
            <span>Cambio</span>
            <b className="num" data-signo={Math.sign(ficha.c - ficha.o)}>
              {ficha.c - ficha.o > 0 ? '+' : ficha.c - ficha.o < 0 ? '−' : ''}
              {fmt(Math.abs(ficha.c - ficha.o))}
            </b>
          </div>
        </div>
      )}
    </div>
  );
}

// 1, 2 o 5 × 10^n: marcas de eje legibles.
function redondo(v: number): number {
  const p = 10 ** Math.floor(Math.log10(v || 1));
  const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 5 ? 5 : 10) * p;
}
