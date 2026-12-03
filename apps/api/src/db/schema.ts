// Tablas de Turso.  `book_hist` y `depth_archive` tienen una forma
// fija y simple, así sus filas se pueden exportar tal cual.

export const ESQUEMA: string[] = [
  // El libro grabado: tramos de 5 min, cubos de 5 pb del precio (precio = centro).
  // suma = Σ de lo puesto al cierre de cada minuto (en monedas); mins = minutos con libro.
  `CREATE TABLE IF NOT EXISTS book_hist (
     symbol TEXT NOT NULL, t INTEGER NOT NULL, side INTEGER NOT NULL,
     price REAL NOT NULL, suma REAL NOT NULL, mins INTEGER NOT NULL,
     PRIMARY KEY (symbol, t, side, price)) WITHOUT ROWID`,

  // Lo mismo resumido a 15m, 1h, 4h y 1d (mins = minutos con libro del tramo).
  `CREATE TABLE IF NOT EXISTS book_tf (
     symbol TEXT NOT NULL, tf TEXT NOT NULL, t INTEGER NOT NULL, side INTEGER NOT NULL,
     price REAL NOT NULL, suma REAL NOT NULL, mins INTEGER NOT NULL,
     PRIMARY KEY (symbol, tf, t, side, price)) WITHOUT ROWID`,

  // Un renglón por tramo de 5 min: el medio (apertura, máx, mín, cierre),
  // spread medio y liquidez a ±1 % en USD.  Es la línea de precio de la web.
  `CREATE TABLE IF NOT EXISTS book_tramo (
     symbol TEXT NOT NULL, t INTEGER NOT NULL,
     o REAL, h REAL, l REAL, c REAL, spread REAL, liq_b REAL, liq_a REAL,
     mins INTEGER NOT NULL,
     PRIMARY KEY (symbol, t)) WITHOUT ROWID`,

  // Archivo público de Binance (bookDepth): USD acumulado a ±0,2/1/2/3/4/5 %.
  `CREATE TABLE IF NOT EXISTS depth_archive (
     symbol TEXT NOT NULL, ts INTEGER NOT NULL, mid REAL,
     b02 REAL, b1 REAL, b2 REAL, b3 REAL, b4 REAL, b5 REAL,
     a02 REAL, a1 REAL, a2 REAL, a3 REAL, a4 REAL, a5 REAL,
     PRIMARY KEY (symbol, ts)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS depth_archive_days (
     symbol TEXT NOT NULL, day INTEGER NOT NULL, rows INTEGER NOT NULL,
     PRIMARY KEY (symbol, day)) WITHOUT ROWID`,

  // Journal: el resumen de cada día (JSON) y tus notas.
  `CREATE TABLE IF NOT EXISTS journal_days (
     symbol TEXT NOT NULL, day TEXT NOT NULL, data TEXT NOT NULL, updated_at INTEGER NOT NULL,
     PRIMARY KEY (symbol, day)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS journal_notes (
     id TEXT PRIMARY KEY, symbol TEXT NOT NULL, day TEXT NOT NULL,
     at INTEGER, price REAL, body TEXT NOT NULL, tags TEXT NOT NULL DEFAULT '',
     created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS journal_notes_dia ON journal_notes(symbol, day)`,

  // CVD por casa (flujo/): minutos de 1 min en USD (bar_ms 60000,
  // delta = buy − sell) y todo el detalle del
  // minuto: operaciones, BTC, precio (o/h/l/c), la mayor operación y el USD de
  // las medianas (10 000–100 000 $) y las ballenas (≥ 100 000 $) por lado.
  // fuente: 1 = cinta (operación a operación), 0 = velas de Binance (sin
  // n_buy/n_sell, max_*, med_*, big_*).  Aquí symbol = «BTCUSDT».
  `CREATE TABLE IF NOT EXISTS venue_cvd (
     symbol TEXT NOT NULL, venue TEXT NOT NULL, bar_ms INTEGER NOT NULL, ts INTEGER NOT NULL,
     buy REAL NOT NULL, sell REAL NOT NULL, delta REAL NOT NULL,
     n INTEGER, n_buy INTEGER, n_sell INTEGER, q_buy REAL, q_sell REAL,
     o REAL, h REAL, l REAL, c REAL, max_buy REAL, max_sell REAL,
     med_buy REAL, med_sell REAL, big_buy REAL, big_sell REAL, fuente INTEGER,
     PRIMARY KEY (symbol, venue, bar_ms, ts)) WITHOUT ROWID`,

  // Interés abierto por casa (venue: 0 Binance … 7 Lighter):
  // oi en USD, oi_coin en BTC, mark = precio usado, funding = tasa del momento.
  `CREATE TABLE IF NOT EXISTS venue_oi (
     symbol TEXT NOT NULL, venue INTEGER NOT NULL, ts INTEGER NOT NULL, oi REAL NOT NULL,
     oi_coin REAL, mark REAL, funding REAL,
     PRIMARY KEY (symbol, venue, ts)) WITHOUT ROWID`,
];

// Columnas que se añadieron después: a una base ya creada se le suman al arrancar.
export const COLUMNAS: Record<string, string[]> = {
  venue_cvd: ['n INTEGER', 'n_buy INTEGER', 'n_sell INTEGER', 'q_buy REAL', 'q_sell REAL', 'o REAL', 'h REAL', 'l REAL', 'c REAL',
    'max_buy REAL', 'max_sell REAL', 'med_buy REAL', 'med_sell REAL', 'big_buy REAL', 'big_sell REAL', 'fuente INTEGER'],
  venue_oi: ['oi_coin REAL', 'mark REAL', 'funding REAL'],
};
