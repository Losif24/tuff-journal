import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from './config/config.service';
import { DbModule } from './db/db.service';
import { RecorderService } from './recorder/recorder.service';
import { ArchiveService } from './archive/archive.service';
import { RollupService } from './rollup/rollup.service';
import { JournalService } from './journal/journal.service';
import { JournalController } from './journal/journal.controller';
import { BookService } from './book/book.service';
import { BookController } from './book/book.controller';
import { AuthService } from './auth/auth.service';
import { AuthController } from './auth/auth.controller';
import { AuthGuard } from './auth/auth.guard';
import { FlujoService } from './flujo/flujo.service';
import { FlujoController } from './flujo/flujo.controller';
import { StatusController } from './status/status.controller';

@Module({
  imports: [
    ConfigModule,
    DbModule,
    JwtModule.registerAsync({
      global: true,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (c: ConfigService) => ({
        secret: c.jwtSecret,
        signOptions: { expiresIn: c.jwtHours * 3600, algorithm: 'HS256' },
      }),
    }),
  ],
  controllers: [AuthController, BookController, JournalController, FlujoController, StatusController],
  providers: [
    RecorderService,
    JournalService,
    ArchiveService,
    RollupService,
    BookService,
    FlujoService,
    AuthService,
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AppModule {}
