import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '../config/config.service';
import { PUBLICA, SOLO_USUARIO, type PeticionConRol } from './decorators';
import { iguales } from './password';

// Guardia de TODAS las rutas: sin `Authorization: Bearer …` válido no pasa nada.

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly cfg: ConfigService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const donde = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(PUBLICA, donde)) return true;
    const req = ctx.switchToHttp().getRequest<PeticionConRol>();
    const h = String(req.headers.authorization ?? '');
    const token = h.startsWith('Bearer ') ? h.slice(7).trim() : '';
    if (!token) throw new UnauthorizedException('Falta iniciar sesión.');

    if (iguales(token, this.cfg.readApiToken)) {
      req.rol = 'lector';
    } else {
      try {
        const p = await this.jwt.verifyAsync<{ sub?: string }>(token, { algorithms: ['HS256'] });
        if (!p.sub || !iguales(p.sub, this.cfg.adminUser)) throw new Error('otro usuario');
        req.rol = 'usuario';
        req.usuario = p.sub;
      } catch {
        throw new UnauthorizedException('La sesión caducó o no es válida.');
      }
    }
    if (req.rol !== 'usuario' && this.reflector.getAllAndOverride<boolean>(SOLO_USUARIO, donde)) {
      throw new ForbiddenException('El token de lectura sólo puede leer; esto se hace desde la web.');
    }
    return true;
  }
}
