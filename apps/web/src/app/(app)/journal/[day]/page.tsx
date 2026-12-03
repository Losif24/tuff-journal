import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { FichaDia } from '@/components/FichaDia';

export const metadata: Metadata = { title: 'Día del journal' };

export default async function PaginaDia({ params }: { params: Promise<{ day: string }> }) {
  const { day } = await params;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) notFound();
  return <FichaDia day={day} />;
}
