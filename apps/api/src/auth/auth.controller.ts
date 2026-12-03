import { BadRequestException, Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { AuthService } from './auth.service';
import { Public, type PeticionConRol } from './decorators';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  // La web reenvía la IP real del visitante en `x-tj-client-ip`.
  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() body: { usuario?: unknown; clave?: unknown }, @Req() req: PeticionConRol) {
    const usuario = typeof body?.usuario === 'string' ? body.usuario : '';
    const clave = typeof body?.clave === 'string' ? body.clave : '';
    if (!usuario || !clave) throw new BadRequestException('Escribe usuario y contraseña.');
    if (usuario.length > 128 || clave.length > 512) throw new BadRequestException('Usuario o contraseña demasiado largos.');
    const ip = String(req.headers['x-tj-client-ip'] ?? req.ip ?? '');
    return this.auth.entra(usuario, clave, ip);
  }

  @Get('me')
  me(@Req() req: PeticionConRol) {
    return { usuario: req.usuario ?? null, rol: req.rol ?? null };
  }
}
