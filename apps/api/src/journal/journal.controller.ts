import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, BadRequestException } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { SoloUsuario } from '../auth/decorators';
import { decimal, dia, entero, etiquetas, simbolo, textoLargo } from '../common/parse';
import { JournalService } from './journal.service';

const ID_RE = /^[0-9a-f-]{36}$/i;

function id(v: string): string {
  if (!ID_RE.test(v)) throw new BadRequestException('Identificador de nota no válido.');
  return v;
}

@Controller('journal')
export class JournalController {
  constructor(
    private readonly cfg: ConfigService,
    private readonly journal: JournalService,
  ) {}

  @Get('days')
  dias(@Query() q: Record<string, string | undefined>) {
    return this.journal.dias(
      simbolo(q.symbol, this.cfg.symbols),
      q.before ? dia(q.before, 'before') : null,
      entero(q.limit, 'limit', 30, 1, 90),
    );
  }

  @Get('days/:day')
  async uno(@Param('day') d: string, @Query('symbol') s?: string) {
    const symbol = simbolo(s, this.cfg.symbols);
    const day = dia(d);
    const [ficha, notas, serie] = await Promise.all([
      this.journal.dia(symbol, day),
      this.journal.notasDe(symbol, day),
      this.journal.serie(symbol, day),
    ]);
    return { dia: ficha, notas, serie };
  }

  @SoloUsuario()
  @Post('days/:day/rebuild')
  rehace(@Param('day') d: string, @Query('symbol') s?: string) {
    return this.journal.reconstruye(simbolo(s, this.cfg.symbols), dia(d));
  }

  @SoloUsuario()
  @Post('notes')
  crea(@Body() b: Record<string, unknown>) {
    return this.journal.creaNota({
      symbol: simbolo(b?.symbol, this.cfg.symbols),
      day: dia(b?.day),
      at: b?.at === undefined || b?.at === null || b?.at === '' ? null : entero(b.at, 'hora', null, 0, 9e15),
      price: decimal(b?.price, 'precio', null, 0, 1e12),
      body: textoLargo(b?.body, 'nota', 4000),
      tags: etiquetas(b?.tags),
    });
  }

  @SoloUsuario()
  @Patch('notes/:id')
  cambia(@Param('id') i: string, @Body() b: Record<string, unknown>) {
    return this.journal.cambiaNota(id(i), {
      body: b?.body !== undefined ? textoLargo(b.body, 'nota', 4000) : undefined,
      tags: b?.tags !== undefined ? etiquetas(b.tags) : undefined,
      price: b?.price !== undefined ? decimal(b.price, 'precio', null, 0, 1e12) : undefined,
      at: b?.at !== undefined ? (b.at === null || b.at === '' ? null : entero(b.at, 'hora', null, 0, 9e15)) : undefined,
    });
  }

  @SoloUsuario()
  @Delete('notes/:id')
  @HttpCode(204)
  async borra(@Param('id') i: string): Promise<void> {
    await this.journal.borraNota(id(i));
  }
}
