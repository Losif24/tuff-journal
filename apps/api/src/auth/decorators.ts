import { SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

// Dos llaves: tu sesión (la web, puede todo) y el token de lectura para
// tus scripts o programas.  @Public abre una ruta sin llave; @SoloUsuario la
// cierra al token de lectura.

export const PUBLICA = 'tj:publica';
export const SOLO_USUARIO = 'tj:soloUsuario';

export const Public = () => SetMetadata(PUBLICA, true);
export const SoloUsuario = () => SetMetadata(SOLO_USUARIO, true);

export type Rol = 'usuario' | 'lector';

export interface PeticionConRol extends Request {
  rol?: Rol;
  usuario?: string;
}
