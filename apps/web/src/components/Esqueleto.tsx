// Hueco con la forma de lo que viene, para que nada salte al cargar.

export function Esqueleto({ alto = '1rem', ancho = '100%', etiqueta }: { alto?: string; ancho?: string; etiqueta?: string }) {
  return (
    <div
      className="esqueleto"
      style={{ height: alto, width: ancho }}
      role={etiqueta ? 'status' : undefined}
      aria-label={etiqueta}
      aria-hidden={etiqueta ? undefined : true}
    />
  );
}
