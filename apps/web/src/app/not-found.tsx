import Link from 'next/link';

export default function NoEncontrada() {
  return (
    <main className="entrar">
      <div className="vacio">
        <h1>Esta página no existe</h1>
        <p>Revisa la dirección o vuelve al panel.</p>
        <Link className="btn primario" href="/">
          Ir al panel
        </Link>
      </div>
    </main>
  );
}
