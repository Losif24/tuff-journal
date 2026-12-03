import { Global, Injectable, Module } from '@nestjs/common';

// Toda la configuración sale del entorno (.env en local, variables de Render en el servidor).
// Se lee una vez al arrancar; `faltan()` dice qué impide arrancar.

function texto(v: string | undefined, def = ''): string {
  return (v ?? def).trim();
}

// El hash pegado en un panel (Render) puede llegar con comillas, espacios o
// con «ADMIN_PASSWORD_HASH=» delante: se limpia antes de comprobarlo.
function limpiaHash(v: string | undefined): string {
  const h = texto(v)
    .replace(/^ADMIN_PASSWORD_HASH\s*=\s*/, '')
    .replace(/^["'`]+|["'`]+$/g, '')
    .replace(/\s+/g, '');
  // Si al copiar se quedó fuera «scrypt:» (N:r:p:sal:hash), se repone.
  return /^\d+:\d+:\d+:[^:]+:[^:]+$/.test(h) ? `scrypt:${h}` : h;
}

function numero(v: string | undefined, def: number, min: number, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v.trim() !== '' ? Math.min(max, Math.max(min, n)) : def;
}

function lista(v: string | undefined, def: string[], mayus: boolean): string[] {
  const out = (v ?? '')
    .split(',')
    .map((s) => (mayus ? s.trim().toUpperCase() : s.trim()))
    .filter(Boolean);
  return out.length ? [...new Set(out)] : def;
}

@Injectable()
export class ConfigService {
  readonly port = Math.round(numero(process.env.PORT, 8080, 1, 65535));

  readonly tursoUrl = texto(process.env.TURSO_DATABASE_URL, 'file:./data/local.db');
  readonly tursoToken = texto(process.env.TURSO_AUTH_TOKEN) || undefined;
  readonly replicaPath = texto(process.env.REPLICA_PATH);
  readonly replicaSyncSeconds = Math.round(numero(process.env.REPLICA_SYNC_SECONDS, 60, 5, 3600));

  readonly adminUser = texto(process.env.ADMIN_USER);
  readonly adminPasswordHash = limpiaHash(process.env.ADMIN_PASSWORD_HASH);
  readonly jwtSecret = texto(process.env.JWT_SECRET);
  readonly jwtHours = Math.round(numero(process.env.JWT_HOURS, 12, 1, 720));
  readonly readApiToken = texto(process.env.READ_API_TOKEN);

  // Sólo BTCUSDT: así cabe de sobra en el plan gratis de Turso.
  readonly symbols = ['BTCUSDT'];
  readonly bandPct = numero(process.env.BAND_PCT, 5, 0.5, 10);
  readonly livePct = numero(process.env.LIVE_RANGE_PCT, 2, 0.2, 10);
  readonly memoryHours = Math.round(numero(process.env.MEMORY_HOURS, 6, 1, 48));
  readonly archiveDays = Math.round(numero(process.env.ARCHIVE_DAYS, 90, 0, 365));
  readonly journalTz = texto(process.env.JOURNAL_TZ, 'UTC');
  readonly recorderOn = texto(process.env.RECORDER).toLowerCase() !== 'off';
  // CVD y OI por casa (flujo/): FLUJO=off lo apaga; relleno de Binance hacia atrás.
  readonly flujoOn = texto(process.env.FLUJO).toLowerCase() !== 'off';
  readonly flujoRellenoDias = Math.round(numero(process.env.FLUJO_RELLENO_DIAS, 7, 0, 60));

  readonly binanceWs = texto(process.env.BINANCE_WS, 'wss://fstream.binance.com/stream').replace(/\/+$/, '');
  readonly binanceRest = texto(process.env.BINANCE_REST, 'https://fapi.binance.com').replace(/\/+$/, '');
  // Relevo en Vercel (Frankfurt): si Binance veta la IP de la API, la foto del
  // libro se pide por él.  Vacío = sin relevo.
  readonly relevoUrl = texto(process.env.RELEVO_URL).replace(/\/+$/, '');
  readonly relevoToken = texto(process.env.RELEVO_TOKEN);
  readonly corsOrigins = lista(process.env.CORS_ORIGIN, [], false);

  // Lo que falta o está mal para arrancar, en palabras.
  faltan(): string[] {
    const f: string[] = [];
    if (!this.adminUser) f.push('ADMIN_USER (tu usuario)');
    if (!this.adminPasswordHash.startsWith('scrypt:')) {
      // Pista sin revelar el secreto: cuánto mide y cómo empieza (lo bueno: 130, «scrypt:»).
      const h = this.adminPasswordHash;
      f.push(`ADMIN_PASSWORD_HASH (sale de «npm run secretos»; llegó con ${h.length} caracteres, empieza por «${h.slice(0, 7)}»)`);
    }
    if (this.jwtSecret.length < 32) f.push('JWT_SECRET (32 caracteres o más)');
    if (this.readApiToken.length < 24) f.push('READ_API_TOKEN (24 caracteres o más)');
    if (!this.tursoUrl) f.push('TURSO_DATABASE_URL');
    if (!this.tursoUrl.startsWith('file:') && !this.tursoToken) f.push('TURSO_AUTH_TOKEN');
    if (!this.symbols.length) f.push('SYMBOLS (por ejemplo BTCUSDT)');
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: this.journalTz });
    } catch {
      f.push(`JOURNAL_TZ («${this.journalTz}» no es una zona horaria)`);
    }
    return f;
  }
}

@Global()
@Module({ providers: [ConfigService], exports: [ConfigService] })
export class ConfigModule {}
