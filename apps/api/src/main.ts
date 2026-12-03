import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ConfigService } from './config/config.service';

// En local se lee apps/api/.env; en Docker, el mismo .env llega como entorno.
if (existsSync('.env')) process.loadEnvFile('.env');

async function arranca(): Promise<void> {
  const faltan = new ConfigService().faltan();
  if (faltan.length) {
    console.error(`\nNo puedo arrancar. Revisa el .env:\n  · ${faltan.join('\n  · ')}\n`);
    process.exit(1);
  }
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: ['log', 'warn', 'error'] });
  app.setGlobalPrefix('v1');
  app.enableShutdownHooks();
  app.set('trust proxy', true); // detrás del proxy de Render / del túnel
  app.disable('x-powered-by');
  const cfg = app.get(ConfigService);
  if (cfg.corsOrigins.length) app.enableCors({ origin: cfg.corsOrigins });
  await app.listen(cfg.port, '0.0.0.0');
  console.log(`API lista en http://localhost:${cfg.port}/v1  ·  monedas: ${cfg.symbols.join(', ')}`);
}

void arranca();
