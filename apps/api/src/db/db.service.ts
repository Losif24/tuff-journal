import { Global, Injectable, Logger, Module, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { createClient, type Client, type InArgs, type InStatement } from '@libsql/client';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { ConfigService } from '../config/config.service';
import { mensaje } from '../common/parse';
import { COLUMNAS, ESQUEMA } from './schema';

// Turso con réplica embebida: las escrituras van a la base de Turso y las
// lecturas salen del archivo local (rápidas y sin gastar cupo de lecturas).
//   · local   → TURSO_DATABASE_URL=file:...  (sin Turso, para probar)
//   · replica → REPLICA_PATH puesto           (lo normal en el servidor)
//   · remota  → sin réplica: cada lectura cuenta en Turso
export type ModoDb = 'local' | 'replica' | 'remota';

@Injectable()
export class DbService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger('Base');
  private cliente!: Client;
  readonly modo: ModoDb;
  private filas = 0;
  private readonly desde = Date.now();
  private ultimoSync = 0;
  private errorSync: string | null = null;

  constructor(private readonly cfg: ConfigService) {
    this.modo = cfg.tursoUrl.startsWith('file:') ? 'local' : cfg.replicaPath ? 'replica' : 'remota';
  }

  async onModuleInit(): Promise<void> {
    const c = this.cfg;
    if (this.modo === 'local') {
      mkdirSync(dirname(resolve(c.tursoUrl.slice('file:'.length))), { recursive: true });
      this.cliente = createClient({ url: c.tursoUrl });
    } else if (this.modo === 'replica') {
      mkdirSync(dirname(resolve(c.replicaPath)), { recursive: true });
      this.cliente = createClient({
        url: `file:${c.replicaPath}`,
        syncUrl: c.tursoUrl,
        authToken: c.tursoToken,
        syncInterval: c.replicaSyncSeconds,
      });
      await this.sync();
    } else {
      this.cliente = createClient({ url: c.tursoUrl, authToken: c.tursoToken });
    }
    await this.cliente.batch(ESQUEMA, 'write');
    for (const [tabla, cols] of Object.entries(COLUMNAS)) {
      const hay = new Set((await this.cliente.execute(`PRAGMA table_info(${tabla})`)).rows.map((r) => String(r.name)));
      for (const c of cols) if (!hay.has(c.split(' ')[0])) await this.cliente.execute(`ALTER TABLE ${tabla} ADD COLUMN ${c}`);
    }
    await this.sync();
    this.log.log(`Base lista (${this.modo})`);
  }

  onApplicationShutdown(): void {
    this.cliente?.close();
  }

  async filasDe<T>(sql: string, args: InArgs = []): Promise<T[]> {
    const r = await this.cliente.execute({ sql, args });
    return r.rows as unknown as T[];
  }

  async ejecuta(sql: string, args: InArgs = []): Promise<number> {
    const r = await this.cliente.execute({ sql, args });
    this.filas += r.rowsAffected;
    return r.rowsAffected;
  }

  // Varias sentencias en una transacción (todo o nada).
  async lote(sentencias: InStatement[]): Promise<number> {
    if (!sentencias.length) return 0;
    const rs = await this.cliente.batch(sentencias, 'write');
    const n = rs.reduce((s, r) => s + r.rowsAffected, 0);
    this.filas += n;
    return n;
  }

  async sync(): Promise<void> {
    if (this.modo !== 'replica') return;
    try {
      await this.cliente.sync();
      this.ultimoSync = Date.now();
      this.errorSync = null;
    } catch (e) {
      this.errorSync = mensaje(e);
      this.log.warn(`Sincronizar la réplica falló: ${this.errorSync}`);
    }
  }

  estado() {
    const horas = Math.max(1 / 60, (Date.now() - this.desde) / 3_600_000);
    let host = this.cfg.tursoUrl;
    try {
      host = this.modo === 'local' ? 'archivo local' : new URL(this.cfg.tursoUrl).host;
    } catch {
      /* se deja tal cual */
    }
    return {
      modo: this.modo,
      host,
      filasEscritas: this.filas,
      filasAlMesEstimadas: Math.round((this.filas / horas) * 24 * 30),
      ultimoSync: this.ultimoSync || null,
      errorSync: this.errorSync,
    };
  }
}

@Global()
@Module({ providers: [DbService], exports: [DbService] })
export class DbModule {}
