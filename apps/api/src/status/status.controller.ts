import { Controller, Get, Query } from '@nestjs/common';
import { ConfigService } from '../config/config.service';
import { DbService } from '../db/db.service';
import { RecorderService } from '../recorder/recorder.service';
import { ArchiveService } from '../archive/archive.service';
import { RollupService } from '../rollup/rollup.service';
import { JournalService } from '../journal/journal.service';
import { FlujoService } from '../flujo/flujo.service';
import { Public } from '../auth/decorators';

export const VERSION = '1.1.0';
const ARRANQUE = Date.now();

@Controller()
export class StatusController {
  constructor(
    private readonly cfg: ConfigService,
    private readonly db: DbService,
    private readonly rec: RecorderService,
    private readonly arch: ArchiveService,
    private readonly rollup: RollupService,
    private readonly journal: JournalService,
    private readonly flujo: FlujoService,
  ) {}

  // Para Docker y para saber si está vivo; no dice nada más.
  @Public()
  @Get('health')
  health() {
    return { ok: true };
  }

  // Registro del grabador: apuntes con id mayor que `desde` (0 = todos).
  @Get('status/registro')
  registro(@Query('desde') desde?: string) {
    const d = Number(desde);
    return { ahora: Date.now(), ...this.rec.registroDesde(Number.isFinite(d) ? d : 0) };
  }

  @Get('status')
  status() {
    const ahora = Date.now();
    return {
      version: VERSION,
      ahora,
      arranque: ARRANQUE,
      segundosEncendido: Math.round((ahora - ARRANQUE) / 1000),
      grabador: this.rec.estado(),
      archivo: this.arch.estado(),
      resumenes: this.rollup.estado(),
      journal: this.journal.estado(),
      flujo: this.flujo.estado(),
      base: this.db.estado(),
      config: {
        symbols: this.cfg.symbols,
        bandPct: this.cfg.bandPct,
        livePct: this.cfg.livePct,
        memoryHours: this.cfg.memoryHours,
        archiveDays: this.cfg.archiveDays,
        journalTz: this.cfg.journalTz,
      },
    };
  }
}
