// Pide usuario y contraseña, genera los secretos y los escribe en los .env
// locales (que git ignora).  Conserva JWT_SECRET y READ_API_TOKEN si ya
// existen; `npm run secretos -- --todo` los cambia también.

import { randomBytes, scrypt } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const TODO = process.argv.includes('--todo');
const N = 16384;
const R = 8;
const P = 1;

function pregunta(texto, oculta = false) {
  return new Promise((ok) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (oculta) {
      // No repite en pantalla lo que se teclea.
      rl._writeToOutput = (s) => {
        if (s.startsWith(texto)) rl.output.write(texto);
      };
    }
    rl.question(texto, (r) => {
      rl.close();
      if (oculta) process.stdout.write('\n');
      ok(r);
    });
  });
}

function hashDe(clave) {
  const sal = randomBytes(16);
  return new Promise((ok, mal) =>
    scrypt(clave, sal, 64, { N, r: R, p: P, maxmem: 256 * N * R }, (e, k) =>
      e ? mal(e) : ok(`scrypt:${N}:${R}:${P}:${sal.toString('base64')}:${k.toString('base64')}`),
    ),
  );
}

function leeEnv(ruta) {
  const out = {};
  if (!existsSync(ruta)) return out;
  for (const l of readFileSync(ruta, 'utf8').split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(l.trim());
    if (m) out[m[1]] = m[2];
  }
  return out;
}

// Cambia sólo las claves dadas y deja el resto del archivo como estaba.
function escribeEnv(ruta, ejemplo, valores) {
  if (!existsSync(ruta) && ejemplo && existsSync(ejemplo)) copyFileSync(ejemplo, ruta);
  let texto = existsSync(ruta) ? readFileSync(ruta, 'utf8') : '';
  for (const [k, v] of Object.entries(valores)) {
    const re = new RegExp(`^${k}=.*$`, 'm');
    texto = re.test(texto) ? texto.replace(re, () => `${k}=${v}`) : `${texto.replace(/\s*$/, '\n')}${k}=${v}\n`;
  }
  writeFileSync(ruta, texto);
}

const api = join(raiz, 'apps/api/.env');
const antes = leeEnv(api);

console.log('Tuff Journal · secretos\n');
let usuario = '';
while (!/^[A-Za-z0-9._-]{3,32}$/.test(usuario)) {
  usuario = (await pregunta(`Usuario${antes.ADMIN_USER ? ` [${antes.ADMIN_USER}]` : ''}: `)).trim() || antes.ADMIN_USER || '';
  if (!/^[A-Za-z0-9._-]{3,32}$/.test(usuario)) console.log('  De 3 a 32 letras, cifras, punto, guion o guion bajo.');
}
let clave = '';
for (;;) {
  clave = await pregunta('Contraseña (12 caracteres o más): ', true);
  if (clave.length < 12) {
    console.log('  Muy corta.');
    continue;
  }
  if ((await pregunta('Repítela: ', true)) !== clave) {
    console.log('  No coinciden.');
    continue;
  }
  break;
}

const jwt = !TODO && (antes.JWT_SECRET ?? '').length >= 32 ? antes.JWT_SECRET : randomBytes(48).toString('base64url');
const lector = !TODO && (antes.READ_API_TOKEN ?? '').length >= 24 ? antes.READ_API_TOKEN : `rd_${randomBytes(32).toString('base64url')}`;
const hash = await hashDe(clave);

escribeEnv(api, join(raiz, 'apps/api/.env.example'), { ADMIN_USER: usuario, ADMIN_PASSWORD_HASH: hash, JWT_SECRET: jwt, READ_API_TOKEN: lector });
escribeEnv(join(raiz, 'apps/web/.env.local'), join(raiz, 'apps/web/.env.local.example'), { JWT_SECRET: jwt });
escribeEnv(join(raiz, 'apps/web/.dev.vars'), join(raiz, 'apps/web/.dev.vars.example'), { JWT_SECRET: jwt });

console.log(`
Listo.  Escrito en apps/api/.env, apps/web/.env.local y apps/web/.dev.vars.

Token de sólo lectura (READ_API_TOKEN), para tus scripts o programas:
  ${lector}

Para Render: pega estos valores y los de Turso en el panel del servicio (README, paso 7).

Para la web en Cloudflare (pega el JWT_SECRET cuando lo pida):
  cd apps/web && npx wrangler secret put JWT_SECRET
  JWT_SECRET = ${jwt}

No compartas esta salida: quien tenga estos valores entra a tu journal.`);
