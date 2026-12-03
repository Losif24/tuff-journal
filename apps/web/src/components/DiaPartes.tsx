import type { DiaJournal, Nota } from '@/lib/types';
import { hora, numero, pct, precio, usd } from '@/lib/format';
import { Kpis } from './Kpis';

// Piezas de un día del journal que usan la lista y la ficha.

export function textoFuente(d: DiaJournal): string {
  if (d.fuente === 'libro') return `libro grabado · ${numero(d.cobertura * 100)} % del día`;
  if (d.fuente === 'archivo') return 'archivo de Binance';
  return 'sin datos de libro';
}

export function KpisDia({ d }: { d: DiaJournal }) {
  const tono = (v: number | null) => ((v ?? 0) > 0 ? ('up' as const) : (v ?? 0) < 0 ? ('down' as const) : undefined);
  return (
    <Kpis
      etiqueta={`Cifras del ${d.day}`}
      items={[
        { nombre: 'Apertura', valor: precio(d.o) },
        { nombre: 'Cierre', valor: precio(d.c) },
        { nombre: 'Cambio', valor: pct(d.cambioPct), tono: tono(d.cambioPct) },
        { nombre: 'Rango', valor: pct(d.rangoPct, 2, false) },
        { nombre: 'Compras a −1 %', valor: usd(d.liqB), unidad: 'US$', tono: 'up' },
        { nombre: 'Ventas a +1 %', valor: usd(d.liqA), unidad: 'US$', tono: 'down' },
        {
          nombre: 'Desequilibrio',
          valor: d.imb === null ? '—' : pct(d.imb * 100, 1),
          tono: tono(d.imb),
          titulo: 'Compras menos ventas a ±1 %, sobre el total (media del día)',
        },
        { nombre: 'Spread medio', valor: precio(d.spread) },
        { nombre: 'Máximo', valor: precio(d.h) },
        { nombre: 'Mínimo', valor: precio(d.l) },
        { nombre: 'Grabado', valor: numero(d.minutos), unidad: 'min' },
        { nombre: 'Cobertura', valor: numero(d.cobertura * 100), unidad: '%' },
      ]}
    />
  );
}

export function TablaMuros({ d }: { d: DiaJournal }) {
  const filas = Math.max(d.muros.b.length, d.muros.a.length);
  if (!filas) {
    return <p className="dim">{d.fuente === 'archivo' ? 'El archivo de Binance no trae muros: sólo hay muros en días grabados.' : 'Sin muros este día.'}</p>;
  }
  return (
    <table className="tabla">
      <caption className="sr">Los muros que más dólares tuvieron de media en el día</caption>
      <thead>
        <tr>
          <th scope="col">#</th>
          <th scope="col" className="der">Compras · precio</th>
          <th scope="col" className="der">US$ medio</th>
          <th scope="col" className="der">Ventas · precio</th>
          <th scope="col" className="der">US$ medio</th>
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: filas }, (_, i) => {
          const b = d.muros.b[i];
          const a = d.muros.a[i];
          return (
            <tr key={i}>
              <td className="dim">{i + 1}</td>
              <td className="der up">{b ? precio(b.precio) : '—'}</td>
              <td className="der">{b ? usd(b.usd) : '—'}</td>
              <td className="der down">{a ? precio(a.precio) : '—'}</td>
              <td className="der">{a ? usd(a.usd) : '—'}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

// Línea de precio del día (cada 5 min) con tus notas marcadas.
export function LineaDia({ serie, notas, alto = 140 }: { serie: [number, number][]; notas: Nota[]; alto?: number }) {
  if (serie.length < 2) return <p className="dim">Sin línea de precio para este día.</p>;
  const W = 1000;
  const H = alto;
  const t0 = serie[0][0];
  const t1 = serie[serie.length - 1][0];
  let lo = Infinity;
  let hi = -Infinity;
  for (const [, p] of serie) {
    lo = Math.min(lo, p);
    hi = Math.max(hi, p);
  }
  const pad = (hi - lo) * 0.08 || hi * 0.001;
  lo -= pad;
  hi += pad;
  const x = (t: number) => ((t - t0) / Math.max(1, t1 - t0)) * W;
  const y = (p: number) => H - ((p - lo) / (hi - lo)) * H;
  const d = serie.map(([t, p], i) => `${i ? 'L' : 'M'}${x(t).toFixed(1)},${y(p).toFixed(1)}`).join('');
  const sube = serie[serie.length - 1][1] >= serie[0][1];
  const marcas = notas.filter((n) => n.at !== null && n.at >= t0 && n.at <= t1);
  return (
    <figure style={{ margin: 0, display: 'grid', gap: '0.25rem' }}>
      <div style={{ position: 'relative' }}>
        <svg
          viewBox={`0 0 ${W} ${H}`}
          preserveAspectRatio="none"
          width="100%"
          height={H}
          role="img"
          aria-label={`Precio del día de ${precio(serie[0][1])} a ${precio(serie[serie.length - 1][1])}${marcas.length ? `, con ${marcas.length} notas marcadas` : ''}`}
          style={{ display: 'block' }}
        >
          <path d={d} fill="none" stroke={sube ? 'var(--bull)' : 'var(--bear)'} strokeWidth={1.75} vectorEffect="non-scaling-stroke" />
        </svg>
        {/* Las marcas van fuera del SVG estirado para que sigan siendo redondas. */}
        {marcas.map((n) => {
          const at = n.at as number;
          const p = n.price ?? serie.reduce((m, s) => (Math.abs(s[0] - at) < Math.abs(m[0] - at) ? s : m))[1];
          return (
            <span
              key={n.id}
              aria-hidden="true"
              title={`${hora(at)} · ${n.body.slice(0, 60)}`}
              style={{
                position: 'absolute',
                left: `${(x(at) / W) * 100}%`,
                top: `${Math.min(100, Math.max(0, (y(p) / H) * 100))}%`,
                width: '0.625rem',
                height: '0.625rem',
                marginLeft: '-0.3125rem',
                marginTop: '-0.3125rem',
                borderRadius: '50%',
                background: 'var(--accent)',
                boxShadow: '0 0 0 2px var(--surface)',
              }}
            />
          );
        })}
      </div>
      <figcaption className="dim num" style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem' }}>
        <span>{hora(t0)}</span>
        <span>
          {precio(lo + pad)} – {precio(hi - pad)}
        </span>
        <span>{hora(t1)}</span>
      </figcaption>
    </figure>
  );
}
