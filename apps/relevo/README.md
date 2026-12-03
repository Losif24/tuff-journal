# Relevo (Vercel, Frankfurt)

Es opcional. Binance a veces bloquea la IP de Render. Mientras dura el bloqueo, el servidor pide los mismos datos a este relevo, que sale por otra IP.

| Función | Qué pasa por ella |
| --- | --- |
| `api/libro.js` | La foto del libro de órdenes |
| `api/fapi.js` | Velas, OI, funding e historia de OI de Binance futuros (CVD y OI de /flujo) |

Sólo deja pasar peticiones con la cabecera `x-tj-relevo` igual a `RELEVO_TOKEN`. Sin ella responde `401`.

## Desplegar después de un cambio

En la terminal, dentro de la carpeta del proyecto:

```powershell
npm run deploy:relevo
```

Tarda menos de 1 minuto. La primera vez, Vercel pide iniciar sesión: escribe `npx vercel login` y vuelve a lanzarlo.

El servidor (Render) se actualiza solo con `git push`. La web se despliega con `npm run deploy:web`.

## Comprobar que está arriba

```powershell
curl.exe -s https://TU-RELEVO.vercel.app/api/fapi?ruta=x
curl.exe -s https://TU-RELEVO.vercel.app/api/libro
```

Las 2 deben responder `{"error":"firma"}`: la función existe y pide la clave. Si sale `404`, falta desplegar.

En la web, **Estado** (o `/v1/status` → `flujo.fapi`) dice si el servidor va **directo** o **por el relevo**.

## Primera vez

1. `npx vercel login`.
2. En `apps/relevo`: `npx vercel link` (crea un proyecto, por ejemplo `tuff-journal-relevo`).
3. En Vercel → proyecto → **Settings → Environment Variables**: `RELEVO_TOKEN`, de 32 caracteres o más (sirve `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`).
4. En Render → **Environment**: `RELEVO_URL` = `https://TU-RELEVO.vercel.app` y el mismo `RELEVO_TOKEN`.
5. `npm run deploy:relevo`.

La región (Frankfurt, `fra1`) y el tiempo máximo de cada función están en `vercel.json`.
