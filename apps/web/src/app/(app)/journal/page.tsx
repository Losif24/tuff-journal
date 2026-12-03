import type { Metadata } from 'next';
import { ListaJournal } from '@/components/ListaJournal';

export const metadata: Metadata = { title: 'Journal' };

export default function PaginaJournal() {
  return <ListaJournal />;
}
