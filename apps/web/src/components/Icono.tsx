// Iconos de trazo (currentColor, 1,75 px a peso 500).  Un solo juego.

const RUTAS: Record<string, string> = {
  panel: 'M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z',
  heatmap: 'M4 19V5M4 19h16M8 16v-5M12 16V8M16 16v-3M20 16V6',
  flujo: 'M3 17l5-6 4 3 8-9M3 21h18',
  journal: 'M6 3h11a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6zM6 3v18M10 8h5M10 12h5',
  estado: 'M3 12h4l3-8 4 16 3-8h4',
  registro: 'M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01',
  salir: 'M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10',
  mas: 'M12 5v14M5 12h14',
  menos: 'M5 12h14',
  izq: 'M15 5l-7 7 7 7',
  der: 'M9 5l7 7-7 7',
  recarga: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
  lapiz: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  papelera: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};

export function Icono({ nombre, tam = 20 }: { nombre: keyof typeof RUTAS | string; tam?: number }) {
  return (
    <svg
      width={tam}
      height={tam}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d={RUTAS[nombre] ?? ''} />
    </svg>
  );
}
