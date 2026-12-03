import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '../config/config.service';
import { HORA, MIN } from '../common/tf';
import { iguales, verifica } from './password';

// Un solo usuario (el del .env).  Freno: 5 fallos en 15 min por IP y 20 en
// total; al pasarse, 15 min sin poder probar.

const VENTANA = 15 * MIN;

@Injectable()
export class AuthService {
  private readonly fallos = new Map<string, number[]>();

  constructor(
    private readonly cfg: ConfigService,
    private readonly jwt: JwtService,
  ) {}

  private cuenta(k: string, ahora: number): number {
    const v = (this.fallos.get(k) ?? []).filter((t) => ahora - t < VENTANA);
    if (v.length) this.fallos.set(k, v);
    else this.fallos.delete(k);
    return v.length;
  }

  private falla(k: string, ahora: number): void {
    this.fallos.set(k, [...(this.fallos.get(k) ?? []), ahora]);
  }

  async entra(usuario: string, clave: string, ip: string) {
    const ahora = Date.now();
    const kIp = `ip:${ip || '?'}`;
    if (this.cuenta(kIp, ahora) >= 5 || this.cuenta('todos', ahora) >= 20) {
      throw new HttpException('Demasiados intentos. Espera 15 min y vuelve a probar.', HttpStatus.TOO_MANY_REQUESTS);
    }
    // La contraseña se comprueba siempre: así tarda lo mismo con usuario malo.
    const claveOk = await verifica(clave, this.cfg.adminPasswordHash);
    const usuarioOk = iguales(usuario.trim(), this.cfg.adminUser);
    if (!claveOk || !usuarioOk) {
      this.falla(kIp, ahora);
      this.falla('todos', ahora);
      throw new UnauthorizedException('Usuario o contraseña incorrectos.');
    }
    this.fallos.delete(kIp);
    const token = await this.jwt.signAsync({ sub: this.cfg.adminUser });
    return { token, usuario: this.cfg.adminUser, caduca: ahora + this.cfg.jwtHours * HORA };
  }
}
