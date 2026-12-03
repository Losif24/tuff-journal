// Lo que devuelve la API (apps/api).  Precios en USDT, tiempos en ms.

export interface Heatmap {
  symbol: string;
  tf: string;
  colMs: number;
  from: number;
  to: number;
  cols: number;
  filas: number;
  pLo: number | null;
  pHi: number | null;
  fine: number[];
  coarse: number[];
  mids: (number | null)[]; // cierre
  // Velas: opcionales para leer también respuestas de una API anterior.
  opens?: (number | null)[];
  highs?: (number | null)[];
  lows?: (number | null)[];
  mins: number[];
  tipo: number[];
  scale: { fine: number; coarse: number };
  ahora: number;
}

export interface Vivo {
  t: number;
  mid: number;
  bid: number;
  ask: number;
  spread: number;
  paso: number;
  bids: [number, number][];
  asks: [number, number][];
  liqB: number;
  liqA: number;
  imb: number;
  muros: { b: [number, number][]; a: [number, number][] };
  cubre: { b: number; a: number };
}

export interface VivoMsg {
  symbol: string;
  ahora: number;
  vivo: Vivo | null;
}

export type Fuente = 'libro' | 'archivo' | 'vacío';

export interface Muro {
  precio: number;
  usd: number;
}

export interface DiaJournal {
  symbol: string;
  day: string;
  fuente: Fuente;
  parcial: boolean;
  o: number | null;
  h: number | null;
  l: number | null;
  c: number | null;
  rangoPct: number | null;
  cambioPct: number | null;
  minutos: number;
  cobertura: number;
  spread: number | null;
  liqB: number | null;
  liqA: number | null;
  imb: number | null;
  muros: { b: Muro[]; a: Muro[] };
  actualizado: number;
  notas?: number;
}

export interface Nota {
  id: string;
  symbol: string;
  day: string;
  at: number | null;
  price: number | null;
  body: string;
  tags: string[];
  createdAt: number;
  updatedAt: number;
}

export interface ListaDias {
  items: DiaJournal[];
  siguiente: string | null;
}

export interface FichaDia {
  dia: DiaJournal;
  notas: Nota[];
  serie: [number, number][];
}

export interface Simbolos {
  symbols: string[];
  tfs: string[];
  bandPct: number;
  livePct: number;
}
