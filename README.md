# Tuff Journal

Graba el libro de órdenes de BTCUSDT (futuros de Binance) las 24 horas y lo muestra en una web privada junto a tus notas de trading. También guarda el CVD y el OI de varios exchanges.

Es gratis. Cada persona monta su propia copia con planes gratuitos y sus datos no pasan por nadie más.

## Cómo funciona

```
Binance ──► Servidor (Render) ──► Base de datos (Turso)
                 │
                 └──► Web (Cloudflare)
```

| Pieza | Dónde | Coste |
| --- | --- | --- |
| Servidor | Render, región Frankfurt | gratis |
| Base de datos | Turso | gratis |
| Web | Cloudflare Workers | gratis |
| Despertador cada 5 min | cron-job.org | gratis |

El servidor va en Frankfurt porque Binance bloquea las IP de Estados Unidos (error `451`).

## Instalación

Necesitas Node 22 o mayor y Git. En Windows:

```powershell
winget install OpenJS.NodeJS.LTS
winget install Git.Git
```

En macOS, `brew install node git`. Cierra la terminal y ábrela otra vez antes de seguir.

Crea cuenta en [Turso](https://turso.tech), [Render](https://render.com), [Cloudflare](https://dash.cloudflare.com/sign-up) y [cron-job.org](https://cron-job.org).

### 1. Copia del código

Haz fork de este repositorio y clónalo:

```powershell
git clone https://github.com/tu-usuario/tuff-journal
cd tuff-journal
npm run setup
npm run secretos
```

`secretos` pide un usuario y una contraseña (no se ve al escribirla) y genera `ADMIN_USER`, `ADMIN_PASSWORD_HASH`, `JWT_SECRET` y `READ_API_TOKEN` en `apps/api/.env`. Guárdalos en tu gestor de contraseñas. Los `.env` nunca se suben al repositorio.

Para probar en local, deja en `apps/api/.env`:

```ini
TURSO_DATABASE_URL=file:./data/local.db
TURSO_AUTH_TOKEN=
REPLICA_PATH=
```

y ejecuta `npm run dev`. La web abre en <http://localhost:3000>. El primer bloque del heatmap tarda unos 5 minutos.

### 2. Turso

Crea una base en una región de Europa. Copia su URL (`libsql://…`) y crea un token. Son `TURSO_DATABASE_URL` y `TURSO_AUTH_TOKEN`. Las tablas se crean solas.

### 3. Render

New → Blueprint → elige tu fork. Render lee `render.yaml` y pide estos valores:

`TURSO_DATABASE_URL`, `TURSO_AUTH_TOKEN`, `ADMIN_USER`, `ADMIN_PASSWORD_HASH`, `JWT_SECRET`, `READ_API_TOKEN`

Cambia `JOURNAL_TZ` a tu zona horaria (`Europe/Madrid`, `America/Mexico_City`…). Marca cuándo empieza y termina cada día del journal.

Al terminar tendrás una dirección `https://….onrender.com`. Si `/v1/health` responde `{"ok":true}`, está funcionando.

### 4. cron-job.org

Render apaga el servidor tras 15 minutos sin visitas. Crea una tarea que visite `https://….onrender.com/v1/health` cada 5 minutos. Las 750 horas gratis al mes alcanzan para tenerlo siempre encendido.

### 5. Cloudflare

Pon la dirección de Render en `apps/web/wrangler.jsonc`:

```jsonc
"API_URL": "https://TU-API.onrender.com"
```

Y despliega:

```powershell
cd apps/web
npx wrangler login
npx wrangler secret put JWT_SECRET
cd ../..
npm run deploy:web
```

El `JWT_SECRET` tiene que ser el mismo que pusiste en Render.

## Uso

| Página | Para qué |
| --- | --- |
| Panel | El libro ahora y los muros más grandes |
| Heatmap | El libro en el tiempo, con velas o línea |
| Flujo | CVD y OI por exchange en 6 h, 12 h, 1 d o 3 d |
| Journal | Notas con hora, precio y etiquetas, y el resumen de cada día |
| Estado | Conexión con Binance, lo guardado y el uso de Turso |
| Registro | Huecos y errores del grabador |

Los días anteriores a tu servidor salen del archivo público de Binance. Traen liquidez pero no muros.

## Leer los datos desde un script

`READ_API_TOKEN` sólo puede leer:

```powershell
curl.exe -H "Authorization: Bearer TU_TOKEN" "https://TU-API.onrender.com/v1/status"
```

| Ruta | Devuelve |
| --- | --- |
| `/v1/status` | Estado del servidor |
| `/v1/book/hist?symbol=BTCUSDT&from=…&to=…` | Libro en tramos de 5 min (ms) |
| `/v1/cvd/hist`, `/v1/oi/hist` | CVD y OI por exchange, por minuto |
| `/v1/cvd/venues` | Lista de exchanges del CVD |

## Variables del servidor

| Variable | Por defecto | Qué hace |
| --- | --- | --- |
| `REPLICA_PATH` | vacío | Copia local de la base para leer más rápido |
| `JWT_HOURS` | `12` | Horas que dura la sesión |
| `BAND_PCT` | `5` | % de libro que se graba a cada lado del precio |
| `LIVE_RANGE_PCT` | `2` | % de libro que se ve en vivo |
| `MEMORY_HOURS` | `6` | Horas de detalle por minuto en memoria |
| `ARCHIVE_DAYS` | `90` | Días que se bajan del archivo de Binance |
| `JOURNAL_TZ` | `UTC` | Zona horaria del journal |
| `RECORDER` | encendido | `off` para no grabar |
| `FLUJO` | encendido | `off` para no grabar CVD y OI |
| `FLUJO_RELLENO_DIAS` | `7` | Días de CVD y OI que se rellenan al empezar |
| `RELEVO_URL`, `RELEVO_TOKEN` | vacío | Relevo opcional si Binance bloquea la IP de Render ([apps/relevo](apps/relevo/README.md)) |

BTCUSDT usa unos 3,2 millones de filas al mes en Turso, dentro de su plan gratis. La página Estado avisa al pasar del 90 %.

## Problemas comunes

| Síntoma | Solución |
| --- | --- |
| «No puedo arrancar. Revisa el .env» | Falta una variable o está mal copiada |
| `/v1/health` tarda un minuto | El servidor estaba dormido; revisa la tarea de cron-job.org |
| Huecos de 15 min o más | Igual: el servidor se durmió |
| Error `451` en los logs | El servidor no está en Frankfurt |
| La web vuelve siempre a «Entrar» | El `JWT_SECRET` de Cloudflare y el de Render no coinciden |
| «Demasiados intentos» | 5 contraseñas fallidas; espera 15 minutos |

## Licencia

MIT. Lo que muestra son datos de mercado, no consejos de inversión.
