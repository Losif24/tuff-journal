import { BadRequestException, Controller, Get, MessageEvent, Query, Sse } from '@nestjs/common';
import { Observable, interval, map, startWith } from 'rxjs';
import { ConfigService } from '../config/config.service';
import { DIA, TFS } from '../common/tf';
import { decimal, entero, simbolo } from '../common/parse';
import { BookService } from './book.service';

@Controller()
export class BookController {
  constructor(
    private readonly cfg: ConfigService,
    private readonly book: BookService,
  ) {}

  @Get('symbols')
  symbols() {
    return { symbols: this.cfg.symbols, tfs: TFS, bandPct: this.cfg.bandPct, livePct: this.cfg.livePct };
  }

  // GET /v1/heatmap?symbol=BTCUSDT&tf=1h&from=…&to=…&filas=140&zoom=1
  @Get('heatmap')
  heatmap(@Query() q: Record<string, string | undefined>) {
    const pmin = decimal(q.pmin, 'pmin', null, 0, 1e12);
    const pmax = decimal(q.pmax, 'pmax', null, 0, 1e12);
    return this.book.heatmap({
      symbol: simbolo(q.symbol, this.cfg.symbols),
      tf: String(q.tf ?? '1h'),
      from: q.from ? entero(q.from, 'from', null, 0, 9e15) : null,
      to: q.to ? entero(q.to, 'to', null, 0, 9e15) : null,
      filas: entero(q.filas, 'filas', 140, 20, 400),
      zoom: decimal(q.zoom, 'zoom', 1, 0, 20) ?? 1,
      pmin,
      pmax,
    });
  }

  // Para clientes externos (token de lectura): GET /v1/book/hist?symbol&from&to[&after=t:lado:precio][&limit][&abierto=1]
  @Get('book/hist')
  hist(@Query() q: Record<string, string | undefined>) {
    const to = entero(q.to, 'to', Date.now(), 0, 9e15);
    const from = entero(q.from, 'from', to - DIA, 0, 9e15);
    if (from >= to) throw new BadRequestException('«from» debe ser menor que «to».');
    return this.book.hist(
      simbolo(q.symbol, this.cfg.symbols),
      from,
      to,
      q.after ? String(q.after) : null,
      entero(q.limit, 'limit', 20_000, 100, 50_000),
      q.abierto === '1',
    );
  }

  @Get('live/snapshot')
  snapshot(@Query('symbol') s?: string) {
    return this.book.vivo(simbolo(s, this.cfg.symbols));
  }

  // El libro de ahora, una vez por segundo (Server-Sent Events).
  @Sse('live')
  live(@Query('symbol') s?: string): Observable<MessageEvent> {
    const sym = simbolo(s, this.cfg.symbols);
    return interval(1000).pipe(
      startWith(0),
      map(() => ({ data: this.book.vivo(sym) })),
    );
  }
}
