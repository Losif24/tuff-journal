import type { Metadata } from 'next';
import { Estado } from '@/components/Estado';

export const metadata: Metadata = { title: 'Estado' };

export default function PaginaEstado() {
  return <Estado />;
}
