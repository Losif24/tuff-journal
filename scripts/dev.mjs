// Arranca la API (8080) y la web (3000) a la vez, con la salida de cada
// una marcada.  Ctrl+C las cierra las dos.

import { spawn } from 'node:child_process';

const procesos = [
  ['api', '@tuff-journal/api'],
  ['web', '@tuff-journal/web'],
].map(([nombre, ws]) => {
  const p = spawn(`npm run dev -w ${ws}`, { shell: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, FORCE_COLOR: '1' } });
  const marca = `[${nombre}] `;
  const pasa = (destino) => {
    let resto = '';
    return (trozo) => {
      const lineas = (resto + trozo.toString()).split(/\r?\n/);
      resto = lineas.pop() ?? '';
      for (const l of lineas) destino.write(marca + l + '\n');
    };
  };
  p.stdout.on('data', pasa(process.stdout));
  p.stderr.on('data', pasa(process.stderr));
  p.on('exit', (code) => {
    console.log(`${marca}terminó (código ${code ?? 0})`);
    cierra();
  });
  return p;
});

let cerrando = false;
function cierra() {
  if (cerrando) return;
  cerrando = true;
  for (const p of procesos) {
    if (p.exitCode !== null) continue;
    if (process.platform === 'win32') spawn('taskkill', ['/pid', String(p.pid), '/t', '/f'], { stdio: 'ignore' });
    else p.kill('SIGTERM');
  }
}
process.on('SIGINT', cierra);
process.on('SIGTERM', cierra);

console.log('API en http://localhost:8080/v1/health · web en http://localhost:3000  (Ctrl+C para parar)');
