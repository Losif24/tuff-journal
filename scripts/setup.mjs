// Prepara los archivos de configuración locales a partir de los ejemplos.
// No pisa nada que ya exista.  Después: `npm run secretos`.

import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const copias = [
  ['apps/api/.env.example', 'apps/api/.env'],
  ['apps/web/.env.local.example', 'apps/web/.env.local'],
  ['apps/web/.dev.vars.example', 'apps/web/.dev.vars'],
];

for (const [de, a] of copias) {
  const destino = join(raiz, a);
  if (existsSync(destino)) {
    console.log(`  ya existe  ${a}`);
    continue;
  }
  copyFileSync(join(raiz, de), destino);
  console.log(`  creado     ${a}`);
}
mkdirSync(join(raiz, 'apps/api/data'), { recursive: true });

console.log('\nSiguiente paso:  npm run secretos   (usuario, contraseña y tokens)');
