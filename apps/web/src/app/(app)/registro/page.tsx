import type { Metadata } from 'next';
import { Registro } from '@/components/Registro';

export const metadata: Metadata = { title: 'Registro' };

export default function PaginaRegistro() {
  return <Registro />;
}
