import type { Metadata } from 'next';
import { Suspense } from 'react';
import { VistaHeatmap } from '@/components/VistaHeatmap';
import { Esqueleto } from '@/components/Esqueleto';

export const metadata: Metadata = { title: 'Heatmap' };

export default function PaginaHeatmap() {
  return (
    <Suspense fallback={<Esqueleto alto="30rem" etiqueta="Cargando" />}>
      <VistaHeatmap />
    </Suspense>
  );
}
