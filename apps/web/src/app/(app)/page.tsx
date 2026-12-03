import type { Metadata } from 'next';
import { Panel } from '@/components/Panel';

export const metadata: Metadata = { title: 'Panel' };

export default function PaginaPanel() {
  return <Panel />;
}
