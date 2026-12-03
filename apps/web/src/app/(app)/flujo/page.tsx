import type { Metadata } from 'next';
import { Suspense } from 'react';
import { VistaFlujo } from '@/components/VistaFlujo';
import { Esqueleto } from '@/components/Esqueleto';

export const metadata: Metadata = { title: 'Flujo' };

export default function PaginaFlujo() {
  return (
    <Suspense fallback={<Esqueleto alto="30rem" etiqueta="Cargando" />}>
      <VistaFlujo />
    </Suspense>
  );
}
