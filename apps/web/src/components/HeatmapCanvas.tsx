'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Heatmap } from '@/lib/types';
import type { ModoPrecio } from '@/lib/modoPrecio';
import { DIA } from '@/lib/tf';
import { decimalesDe, diaMes, fechaHora, hora, precio, usd } from '@/lib/format';

// Gráfico: heatmap del libro con su paleta
// (fondo → color del lado → casi blanco), velas, ejes, pastilla del último
// precio y cruceta.

type RGB = [number, number, number];
const PAL = {
  bg: [15, 15, 17] as RGB,
  bgCss: '#0f0f11',
  rejilla: '#1c1c20',
  rejillaV: 'rgba(28,28,32,0.5)',
  ejeTxt: '#7c7c85',
  tiempoTxt: '#d6d6da',
  ink: [214, 214, 218] as RGB,
  cruz: 'rgba(88,96,112,0.533)',
  bull: [38, 166, 154] as RGB,
  bear: [239, 83, 80] as RGB,
  fuente: "'Segoe UI', system-ui, -apple-system, sans-serif",
};
const css = ([r, g, b]: RGB, a = 1) => (a >= 1 ? `rgb(${r},${g},${b})` : `rgba(${r},${g},${b},${a})`);
const funde = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

// Paleta del heatmap (contraste 1, opacidad 80, corte 10 %).
function tono(lado: RGB, v: number, tope: number): [RGB, number] | null {
  const t = Math.min(1, v / tope);
  const x = Math.round(t ** 0.75 * 255) / 255;
  if (x < 0.1) return null;
  const c = x < 0.75 ? funde(PAL.bg, lado, 0.22 + (0.78 * x) / 0.75) : funde(lado, PAL.ink, ((x - 0.75) / 0.25) * 0.6);
  return [c, 0.55 + 0.45 * x];
}

function percentil(vals: number[], q: number): number {
  if (!vals.length) return 0;
  const s = vals.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1)))];
}

// Cifras del eje: miles con espacio, decimales según el paso.
const fmtCache = new Map<number, Intl.NumberFormat>();
function cifra(p: number, dec: number): string {
  let f = fmtCache.get(dec);
  if (!f) {
    f = new Intl.NumberFormat('es-CO', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    fmtCache.set(dec, f);
  }
  return f.format(p).replace(/\./g, ' ');
}
const decPaso = (paso: number) => (paso >= 1 ? 0 : Math.min(8, Math.ceil(-Math.log10(paso) - 1e-9) + (/(25|5)$/.test(String(paso)) ? 1 : 0)));

function pasoPrecio(rango: number, divisiones: number): number {
  const bruto = rango / Math.max(1, divisiones);
  const e = 10 ** Math.floor(Math.log10(bruto));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * e >= bruto) return m * e;
  return 10 * e;
}

const MIN = 60_000;
const PASOS_T = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720].map((m) => m * MIN);
const PASOS_D = [1, 2, 3, 5, 7, 10, 15];

interface Marca {
  t: number;
  txt: string;
  fuerte: boolean;
}

// Marcas de tiempo como Tuff: escalera de minutos → días → meses, ≥ 64 px
// entre marcas; los cambios de día van en negrita (zona del equipo).
function marcasTiempo(from: number, to: number, pxPorMs: number): Marca[] {
  const hueco = 64 / pxPorMs;
  const out: Marca[] = [];
  const etiqueta = (t: number): Marca => {
    const d = new Date(t);
    if (d.getHours() === 0 && d.getMinutes() === 0) {
      if (d.getDate() === 1) {
        const mes = diaMes(t).split(' ')[1] ?? '';
        return { t, txt: d.getMonth() === 0 ? String(d.getFullYear()) : mes, fuerte: true };
      }
      return { t, txt: String(d.getDate()), fuerte: true };
    }
    return { t, txt: hora(t), fuerte: false };
  };
  const pasoT = PASOS_T.find((p) => p >= hueco);
  if (pasoT) {
    const off = new Date(from).getTimezoneOffset() * MIN;
    for (let t = Math.ceil((from - off) / pasoT) * pasoT + off; t < to; t += pasoT) out.push(etiqueta(t));
    return out;
  }
  const dias = PASOS_D.find((d) => d * DIA >= hueco);
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  if (d.getTime() < from) d.setDate(d.getDate() + 1);
  for (; d.getTime() < to; d.setDate(d.getDate() + 1)) {
    const ok = dias ? (d.getDate() - 1) % dias === 0 && d.getDate() + dias <= 32 : d.getDate() === 1;
    if (ok) out.push(etiqueta(d.getTime()));
  }
  return out;
}

interface Vela {
  c0: number;
  n: number;
  o: number;
  h: number;
  l: number;
  cl: number;
}

// Si la columna sólo trae el medio (archivo, minutos), abre en el cierre
// anterior: así la vela tiene cuerpo.  Bajo 4 px de ranura, k columnas = 1 vela.
function agrupaVelas(data: Heatmap, cw: number): Vela[] {
  const k = Math.max(1, Math.ceil(4 / Math.max(0.01, cw)));
  const out: Vela[] = [];
  let prev: number | null = null;
  for (let c0 = 0; c0 < data.cols; c0 += k) {
    let v: Vela | null = null;
    for (let c = c0; c < Math.min(data.cols, c0 + k); c++) {
      const cl = data.mids[c];
      if (cl === null) continue;
      const hi = data.highs?.[c] ?? null;
      const lo = data.lows?.[c] ?? null;
      const real = data.opens?.[c] != null && hi !== null && lo !== null && hi !== lo;
      const o = real ? (data.opens![c] as number) : (prev ?? cl);
      const h = Math.max(real ? (hi as number) : cl, o, cl);
      const l = Math.min(real ? (lo as number) : cl, o, cl);
      prev = cl;
      if (!v) v = { c0, n: k, o, h, l, cl };
      else {
        v.h = Math.max(v.h, h);
        v.l = Math.min(v.l, l);
        v.cl = cl;
      }
    }
    if (v) out.push(v);
  }
  return out;
}

// Cuerpo ≈80 % de la ranura (100 % hasta 4 px), hueco de 1 px como mínimo.
function anchoCuerpo(ranura: number): number {
  const frac = 1 - (0.2 * Math.atan(Math.max(ranura, 4) - 4)) / (Math.PI / 2);
  const w = Math.floor(ranura * frac);
  return Math.max(1, ranura >= 3 ? Math.min(w, Math.floor(ranura) - 1) : w);
}

// Pastilla con esquinas redondeadas sólo a la izquierda (radio 2).
function pastilla(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, [2, 0, 0, 2]);
  ctx.fill();
}

let medidor: CanvasRenderingContext2D | null = null;
function mide(txt: string, font: string): number {
  if (!medidor) medidor = document.createElement('canvas').getContext('2d');
  if (!medidor) return txt.length * 7;
  medidor.font = font;
  return medidor.measureText(txt).width;
}

interface Cursor {
  c: number;
  f: number;
}

export function HeatmapCanvas({
  data,
  alto,
  etiqueta,
  modo = 'velas',
}: {
  data: Heatmap;
  alto: number;
  etiqueta: string;
  modo?: ModoPrecio;
}) {
  const caja = useRef<HTMLDivElement>(null);
  const base = useRef<HTMLCanvasElement>(null);
  const capa = useRef<HTMLCanvasElement>(null);
  const [ancho, setAncho] = useState(0);
  const [cursor, setCursor] = useState<Cursor | null>(null);
  const [globo, setGlobo] = useState<{ x: number; y: number } | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());

  // Celdas por (columna, fila): compras, ventas y si vienen del archivo.
  const mapa = useMemo(() => {
    const n = data.cols * data.filas;
    const bid = new Float64Array(n);
    const ask = new Float64Array(n);
    const grueso = new Uint8Array(n);
    const carga = (arr: number[], g: number) => {
      for (let i = 0; i < arr.length; i += 4) {
        const idx = arr[i] * data.filas + arr[i + 2];
        if (idx < 0 || idx >= n) continue;
        if (arr[i + 1]) ask[idx] = arr[i + 3];
        else bid[idx] = arr[i + 3];
        grueso[idx] = g;
      }
    };
    carga(data.coarse, 1);
    carga(data.fine, 0);
    const vf: number[] = [];
    const vg: number[] = [];
    for (let i = 0; i < n; i++) {
      const v = Math.max(bid[i], ask[i]);
      if (v > 0) (grueso[i] ? vg : vf).push(v);
    }
    return { bid, ask, grueso, topeF: percentil(vf, 0.94), topeG: percentil(vg, 0.94) };
  }, [data]);

  useEffect(() => {
    const el = caja.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setAncho(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Último cierre y dirección de la última vela.
  const ultimo = useMemo(() => {
    for (let c = data.mids.length - 1; c >= 0; c--) {
      const m = data.mids[c];
      if (m === null) continue;
      let o = data.opens?.[c] ?? null;
      if (o === null || data.highs?.[c] === data.lows?.[c]) {
        o = m;
        for (let k = c - 1; k >= 0; k--) if (data.mids[k] !== null) { o = data.mids[k]; break; }
      }
      return { p: m, c, sube: m >= (o as number) };
    }
    return null;
  }, [data]);

  const geo = useMemo(() => {
    const medida = Math.min(ancho || 800, 2 * alto);
    const pt = medida < 420 ? 7 : medida < 900 ? 8 : medida < 1500 ? 9 : 10;
    const fpx = Math.round((pt * 4) / 3);
    const font = `${fpx}px ${PAL.fuente}`;
    const fontB = `600 ${fpx}px ${PAL.fuente}`;
    const ejeX = Math.round(Math.min(26, Math.max(16, alto / 7)));
    const plotH = Math.max(10, alto - ejeX - 2);
    const lo = data.pLo ?? 0;
    const hi = data.pHi ?? 1;
    const paso = pasoPrecio(hi - lo, Math.min(16, Math.max(2, Math.floor(plotH / 42))));
    const dec = decPaso(paso);
    const ticks: number[] = [];
    for (let p = Math.ceil(lo / paso) * paso; p <= hi; p += paso) ticks.push(p);
    let w = 0;
    for (const p of ticks) w = Math.max(w, mide(cifra(p, dec), font));
    if (ultimo) w = Math.max(w, mide(cifra(ultimo.p, decimalesDe(ultimo.p)), fontB));
    const ejeY = Math.max(48, Math.ceil(w) + 14);
    const plotW = Math.max(10, (ancho || 0) - ejeY);
    return {
      plotW,
      plotH,
      ejeY,
      ejeX,
      font,
      fontB,
      fontT: `${fpx}px ${PAL.fuente}`,
      fontTB: `600 ${fpx}px ${PAL.fuente}`,
      fontChico: `${Math.round((7 * 4) / 3)}px ${PAL.fuente}`,
      cw: plotW / Math.max(1, data.cols),
      rh: plotH / Math.max(1, data.filas),
      lo,
      hi,
      ticks,
      dec,
      y: (p: number) => plotH - ((p - lo) / (hi - lo)) * plotH,
    };
  }, [ancho, alto, data, ultimo]);

  // Cuenta atrás de la vela viva: sólo si la última columna es el ahora.
  const finVela = data.from + data.cols * data.colMs;
  const viva = ahora < finVela && ahora >= finVela - data.colMs;
  useEffect(() => {
    if (Date.now() >= finVela) return;
    const id = window.setInterval(() => setAhora(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [finVela]);

  // ── Capa fija: rejilla, heatmap, precio y ejes ─────────────────────────
  useEffect(() => {
    const cv = base.current;
    if (!cv || !ancho) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(ancho * dpr);
    cv.height = Math.round(alto * dpr);
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = PAL.bgCss;
    ctx.fillRect(0, 0, ancho, alto);
    if (data.pLo === null || data.pHi === null) return;
    const { plotW, plotH, cw, y } = geo;
    const marcas = marcasTiempo(data.from, data.from + data.cols * data.colMs, cw / data.colMs);
    const xDe = (t: number) => ((t - data.from) / data.colMs + 0.5) * cw;

    // Rejilla: horizontales en cada cifra, verticales en cada marca de tiempo.
    ctx.fillStyle = PAL.rejilla;
    for (const p of geo.ticks) {
      const yy = Math.round(y(p));
      if (yy > 0 && yy < plotH) ctx.fillRect(0, yy, plotW, 1);
    }
    ctx.fillStyle = PAL.rejillaV;
    for (const m of marcas) {
      const x = Math.round(xDe(m.t));
      if (x > 0 && x < plotW) ctx.fillRect(x, 0, 1, plotH);
    }

    // Heatmap: una imagen de cols × filas escalada sin suavizado (sin juntas).
    const { bid, ask, grueso, topeF, topeG } = mapa;
    const img = new ImageData(Math.max(1, data.cols), Math.max(1, data.filas));
    for (let c = 0; c < data.cols; c++) {
      for (let f = 0; f < data.filas; f++) {
        const i = c * data.filas + f;
        const b = bid[i];
        const a = ask[i];
        if (!(b > 0 || a > 0)) continue;
        const g = grueso[i] === 1;
        const r = tono(a > b ? PAL.bear : PAL.bull, Math.max(a, b), g ? topeG : topeF);
        if (!r) continue;
        const o = ((data.filas - 1 - f) * data.cols + c) * 4;
        img.data[o] = r[0][0];
        img.data[o + 1] = r[0][1];
        img.data[o + 2] = r[0][2];
        img.data[o + 3] = Math.round(r[1] * (g ? 0.55 : 1) * 255);
      }
    }
    const off = document.createElement('canvas');
    off.width = img.width;
    off.height = img.height;
    off.getContext('2d')?.putImageData(img, 0, 0);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, plotW, plotH);
    ctx.clip();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(off, 0, 0, plotW, plotH);

    if (modo === 'linea') {
      ctx.lineJoin = 'round';
      ctx.beginPath();
      let abierta = false;
      data.mids.forEach((m, c) => {
        if (m === null) {
          abierta = false;
          return;
        }
        const x = (c + 0.5) * cw;
        if (!abierta) ctx.moveTo(x, y(m));
        else ctx.lineTo(x, y(m));
        abierta = true;
      });
      ctx.strokeStyle = PAL.bgCss;
      ctx.lineWidth = 3.5;
      ctx.stroke();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      // Velas en píxeles FÍSICOS: mecha de 1 px del color del cuerpo; borde
      // oscurecido (×0,72) cuando el cuerpo pasa de 7 px, como en Tuff.
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      const Y = (p: number) => Math.round(y(p) * dpr);
      const velas = agrupaVelas(data, cw);
      const ranura = (velas[0]?.n ?? 1) * cw * dpr;
      const bw = anchoCuerpo(ranura);
      const mw = Math.max(1, Math.round(dpr));
      const borde = bw / dpr >= 7;
      for (const v of velas) {
        const xc = Math.round((v.c0 + v.n / 2) * cw * dpr);
        const x0 = xc - Math.floor(bw / 2);
        const xm = xc - Math.floor(mw / 2);
        const yh = Y(v.h);
        const yl = Y(v.l);
        const yt = Math.min(Y(v.o), Y(v.cl));
        const bh = Math.max(mw, Math.max(Y(v.o), Y(v.cl)) - yt);
        const lado = v.cl >= v.o ? PAL.bull : PAL.bear;
        ctx.fillStyle = css(lado);
        ctx.fillRect(xm, yh, mw, Math.max(mw, yl - yh));
        ctx.fillRect(x0, yt, bw, bh);
        if (borde && bh > 2 * mw) {
          ctx.strokeStyle = css(funde([0, 0, 0], lado, 0.72));
          ctx.lineWidth = mw;
          ctx.strokeRect(x0 + mw / 2, yt + mw / 2, bw - mw, bh - mw);
        }
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    // Línea del último precio: discontinua {6,4}, color de la última vela.
    if (ultimo) {
      const yy = Math.round(y(ultimo.p)) + 0.5;
      if (yy > 0 && yy < plotH) {
        ctx.strokeStyle = css(ultimo.sube ? PAL.bull : PAL.bear);
        ctx.lineWidth = 1;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(0, yy);
        ctx.lineTo(plotW, yy);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();

    // Eje de precios: sin marcas; se calla junto a la pastilla viva.
    ctx.font = geo.font;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = PAL.ejeTxt;
    const yUlt = ultimo ? y(ultimo.p) : null;
    for (const p of geo.ticks) {
      const yy = y(p);
      if (yy < 7 || yy > plotH - 7) continue;
      if (yUlt !== null && Math.abs(yy - yUlt) < 9 + 8) continue;
      ctx.fillText(cifra(p, geo.dec), plotW + 7, yy);
    }

    // Eje de tiempo: cifras centradas en su marca; los días en negrita.
    ctx.textAlign = 'center';
    ctx.fillStyle = PAL.tiempoTxt;
    const yT = plotH + 2 + geo.ejeX / 2;
    for (const m of marcas) {
      const x = xDe(m.t);
      if (x < 16 || x > plotW - 16) continue;
      ctx.font = m.fuerte ? geo.fontTB : geo.fontT;
      ctx.fillText(m.txt, x, yT);
    }
    ctx.textAlign = 'left';
  }, [data, ancho, alto, geo, modo, mapa, ultimo]);

  // ── Capa móvil: pastilla del último precio, cuenta atrás y cruceta ─────
  useEffect(() => {
    const cv = capa.current;
    if (!cv || !ancho) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== Math.round(ancho * dpr) || cv.height !== Math.round(alto * dpr)) {
      cv.width = Math.round(ancho * dpr);
      cv.height = Math.round(alto * dpr);
    }
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, ancho, alto);
    if (data.pLo === null) return;
    const { plotW, plotH, ejeY, y } = geo;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';

    if (ultimo) {
      const alt = viva ? 18 + 13 : 18;
      const yy = Math.round(Math.min(plotH - alt + 9, Math.max(9, y(ultimo.p))));
      ctx.fillStyle = css(ultimo.sube ? PAL.bull : PAL.bear);
      pastilla(ctx, plotW + 1, yy - 9, ejeY - 2, alt);
      ctx.fillStyle = '#ffffff';
      ctx.font = geo.fontB;
      ctx.fillText(cifra(ultimo.p, decimalesDe(ultimo.p)), plotW + ejeY / 2, yy + 0.5);
      if (viva) {
        const s = Math.max(0, Math.floor((finVela - ahora) / 1000));
        const hh = Math.floor(s / 3600);
        const mm = Math.floor((s % 3600) / 60);
        const ss = s % 60;
        const dd = (n: number) => String(n).padStart(2, '0');
        ctx.font = geo.fontChico;
        ctx.fillText(hh ? `${dd(hh)}:${dd(mm)}:${dd(ss)}` : `${dd(mm)}:${dd(ss)}`, plotW + ejeY / 2, yy + 9 + 6.5);
      }
    }

    if (globo) {
      const x = Math.round(globo.x) + 0.5;
      const yy = Math.round(globo.y) + 0.5;
      ctx.strokeStyle = PAL.cruz;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 2]);
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.lineTo(plotW, yy);
      ctx.moveTo(x, 0);
      ctx.lineTo(x, plotH);
      ctx.stroke();
      ctx.setLineDash([]);
      // Fichas en los ejes.
      const p = geo.lo + ((plotH - globo.y) / plotH) * (geo.hi - geo.lo);
      ctx.fillStyle = PAL.cruz;
      pastilla(ctx, plotW + 1, yy - 9.5, ejeY - 2, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = geo.fontB;
      ctx.fillText(cifra(p, decimalesDe(p)), plotW + ejeY / 2, yy);
      const t = data.from + Math.floor(globo.x / geo.cw) * data.colMs;
      const txt = data.colMs >= DIA ? diaMes(t) : `${diaMes(t)} ${hora(t)}`;
      ctx.font = geo.fontChico;
      const w = mide(txt, geo.fontChico) + 12;
      const cx = Math.min(plotW - w / 2, Math.max(w / 2, x));
      ctx.fillStyle = PAL.cruz;
      ctx.fillRect(Math.round(cx - w / 2), plotH + 2, Math.round(w), geo.ejeX);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(txt, cx, plotH + 2 + geo.ejeX / 2);
    }
    ctx.textAlign = 'left';
  }, [globo, geo, ancho, alto, data, ultimo, viva, ahora, finVela]);

  const hayDatos = data.pLo !== null && (data.fine.length > 0 || data.coarse.length > 0 || data.mids.some((m) => m !== null));

  const info = useMemo(() => {
    if (!cursor || data.pLo === null || data.pHi === null) return null;
    const { c, f } = cursor;
    const banda = (data.pHi - data.pLo) / data.filas;
    const p = data.pLo + (f + 0.5) * banda;
    const i = c * data.filas + f;
    const compra = mapa.bid[i] ?? 0;
    const venta = mapa.ask[i] ?? 0;
    const fuente = data.tipo[c] === 1 ? 'Libro grabado' : data.tipo[c] === 2 ? 'Archivo de Binance' : 'Sin datos';
    const cierre = data.mids[c];
    const o = data.opens?.[c] ?? null;
    const h = data.highs?.[c] ?? null;
    const l = data.lows?.[c] ?? null;
    const ohlc = cierre !== null && o !== null && h !== null && l !== null && h !== l ? { o, h, l } : null;
    return { t: data.from + c * data.colMs, p, compra, venta, fuente, cierre, ohlc };
  }, [cursor, data, mapa]);

  function desdePuntero(e: PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - r.left;
    const yy = e.clientY - r.top;
    if (x < 0 || x >= geo.plotW || yy < 0 || yy >= geo.plotH) {
      setCursor(null);
      setGlobo(null);
      return;
    }
    setCursor({ c: Math.floor(x / geo.cw), f: Math.floor((geo.plotH - yy) / geo.rh) });
    setGlobo({ x, y: yy });
  }

  function teclado(e: KeyboardEvent<HTMLCanvasElement>) {
    const actual = cursor ?? { c: data.cols - 1, f: Math.floor(data.filas / 2) };
    const salto = e.shiftKey ? 10 : 1;
    let { c, f } = actual;
    if (e.key === 'ArrowLeft') c -= salto;
    else if (e.key === 'ArrowRight') c += salto;
    else if (e.key === 'ArrowUp') f += salto;
    else if (e.key === 'ArrowDown') f -= salto;
    else if (e.key === 'Home') c = 0;
    else if (e.key === 'End') c = data.cols - 1;
    else if (e.key === 'Escape') {
      setCursor(null);
      setGlobo(null);
      return;
    } else return;
    e.preventDefault();
    c = Math.max(0, Math.min(data.cols - 1, c));
    f = Math.max(0, Math.min(data.filas - 1, f));
    setCursor({ c, f });
    setGlobo({ x: (c + 0.5) * geo.cw, y: geo.plotH - (f + 0.5) * geo.rh });
  }

  const lectura = info
    ? `${fechaHora(info.t)}. Precio ${precio(info.p)}. Compras ${usd(info.compra)} dólares, ventas ${usd(info.venta)} dólares. ${info.fuente}.`
    : '';

  return (
    <div ref={caja} className="heatmap" style={{ height: alto }}>
      <canvas ref={base} aria-hidden="true" />
      <canvas
        ref={capa}
        tabIndex={0}
        role="img"
        aria-label={`${etiqueta}. Flechas para recorrer celdas, Mayús para saltar de 10, Esc para salir.`}
        onPointerMove={desdePuntero}
        onPointerDown={desdePuntero}
        onPointerLeave={() => {
          setCursor(null);
          setGlobo(null);
        }}
        onKeyDown={teclado}
        onBlur={() => {
          setCursor(null);
          setGlobo(null);
        }}
        style={{ pointerEvents: 'auto', cursor: 'crosshair' }}
      />
      {!hayDatos && (
        <div className="vacio" style={{ position: 'absolute', inset: 0 }}>
          <p>Todavía no hay libro grabado en este rango.</p>
          <p className="ayuda">El grabador escribe un tramo cada 5 min; el archivo de Binance llega al día siguiente.</p>
        </div>
      )}
      {info && globo && (
        <div
          className="globo"
          style={{
            left: globo.x + 200 < geo.plotW ? globo.x + 14 : Math.max(8, globo.x - 190),
            top: Math.min(Math.max(8, globo.y + 14), Math.max(8, geo.plotH - 170)),
          }}
        >
          <strong>{fechaHora(info.t)}</strong>
          {modo === 'velas' && info.ohlc && (
            <>
              <div>
                <span className="dim">Apertura</span>
                <span>{precio(info.ohlc.o)}</span>
              </div>
              <div>
                <span className="dim">Máximo</span>
                <span>{precio(info.ohlc.h)}</span>
              </div>
              <div>
                <span className="dim">Mínimo</span>
                <span>{precio(info.ohlc.l)}</span>
              </div>
            </>
          )}
          <div>
            <span className="dim">Cierre</span>
            <span>{precio(info.cierre)}</span>
          </div>
          <div>
            <span className="dim">Compras en {precio(info.p)}</span>
            <span className="up">
              {usd(info.compra)}
              <span className="unidad">US$</span>
            </span>
          </div>
          <div>
            <span className="dim">Ventas en {precio(info.p)}</span>
            <span className="down">
              {usd(info.venta)}
              <span className="unidad">US$</span>
            </span>
          </div>
          <span className="dim">{info.fuente}</span>
        </div>
      )}
      <p className="sr" aria-live="polite">
        {lectura}
      </p>
    </div>
  );
}
