import { Shell } from '@/components/Shell';
import { exigeSesion } from '@/lib/session';

export const dynamic = 'force-dynamic';

// Todo lo de dentro exige sesión: sin ella, a la entrada.
export default async function LayoutPrivado({ children }: { children: React.ReactNode }) {
  const s = await exigeSesion();
  return <Shell usuario={s.usuario}>{children}</Shell>;
}
