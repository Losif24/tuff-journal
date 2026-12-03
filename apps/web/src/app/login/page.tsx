import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { leeSesion } from '@/lib/session';
import { FormularioEntrada } from '@/components/FormularioEntrada';

export const metadata: Metadata = { title: 'Entrar' };
export const dynamic = 'force-dynamic';

export default async function Entrar() {
  if (await leeSesion()) redirect('/');
  return (
    <main className="entrar">
      <FormularioEntrada />
    </main>
  );
}
