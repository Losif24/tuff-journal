'use client';

import { useState, type FormEvent } from 'react';

export function FormularioEntrada() {
  const [error, setError] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [verClave, setVerClave] = useState(false);

  async function envia(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const usuario = String(f.get('usuario') ?? '').trim();
    const clave = String(f.get('clave') ?? '');
    if (!usuario || !clave) {
      setError('Escribe usuario y contraseña.');
      return;
    }
    setEnviando(true);
    setError(null);
    try {
      const r = await fetch('/api/session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ usuario, clave }),
      });
      if (r.ok) {
        window.location.assign('/');
        return;
      }
      const j = (await r.json().catch(() => ({}))) as { message?: string };
      setError(j.message ?? 'No se pudo entrar.');
    } catch {
      setError('Sin conexión. Vuelve a probar.');
    }
    setEnviando(false);
  }

  return (
    <form onSubmit={envia} noValidate aria-describedby={error ? 'error-entrada' : undefined}>
      <div style={{ display: 'grid', gap: '0.25rem' }}>
        <h1>
          Tuff <span className="dim" style={{ fontWeight: 400 }}>Journal</span>
        </h1>
        <p className="dim">Acceso privado.</p>
      </div>
      <div className="campo">
        <label htmlFor="usuario">Usuario</label>
        <input
          id="usuario"
          name="usuario"
          className="entrada"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          aria-invalid={error ? true : undefined}
        />
      </div>
      <div className="campo">
        <label htmlFor="clave">Contraseña</label>
        <div className="clave-caja">
          <input
            id="clave"
            name="clave"
            type={verClave ? 'text' : 'password'}
            className="entrada"
            autoComplete="current-password"
            autoCapitalize="none"
            spellCheck={false}
            required
            aria-invalid={error ? true : undefined}
          />
          {/* Ojo: muestra u oculta lo escrito; no envía el formulario. */}
          <button
            type="button"
            className="clave-ojo"
            onClick={() => setVerClave((v) => !v)}
            aria-label={verClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
            aria-pressed={verClave}
            aria-controls="clave"
            title={verClave ? 'Ocultar contraseña' : 'Mostrar contraseña'}
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor"
              strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
              <circle cx="12" cy="12" r="3" />
              {verClave && <path d="M3 3l18 18" />}
            </svg>
          </button>
        </div>
      </div>
      <p id="error-entrada" className="error-campo" role="alert" aria-live="assertive">
        {error ?? ''}
      </p>
      <button type="submit" className="btn primario" disabled={enviando}>
        {enviando ? 'Entrando…' : 'Entrar'}
      </button>
    </form>
  );
}
