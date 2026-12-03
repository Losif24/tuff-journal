import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Tuff Journal', template: '%s · Tuff Journal' },
  description: 'El libro de órdenes grabado y tu journal de trading.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: '#0f0f11',
  colorScheme: 'dark',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
