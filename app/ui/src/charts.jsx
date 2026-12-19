import { useEffect, useRef, useState } from 'react';
import { number } from './format.js';

const LEFT = 44, BOTTOM = 22, TOP = 10;
const HEIGHT = 200;

function useWidth() {
  const ref = useRef(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

// Clean axis steps that cover min..max.
function ticks(min, max, smallest = 0, count = 4) {
  const raw = Math.max((max - min || 1) / count, smallest), power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find((s) => s * power >= raw) * power;
  const list = [];
  for (let i = Math.floor(min / step); ; i += 1) {
    list.push(i * step);
    if (i * step >= max && list.length > 1) return { list, digits: Math.max(0, step % 1 ? (step * 10 % 1 ? 2 : 1) : 0) };
  }
}

// rows: [{ color, label, value }]
const Tip = ({ x, width, title, rows }) => (
  <div role="status" className="absolute top-0 z-10 pointer-events-none bg-surface border border-border rounded shadow-lg px-3 py-2 text-xs whitespace-nowrap"
    style={x > width / 2 ? { right: width - x + 12 } : { left: x + 12 }}>
    <div className="text-text-muted mb-1">{title}</div>
    {rows.map((r) => (
      <div key={r.label} className="flex items-center gap-2">
        {r.color && <span className="w-3 h-0.5" style={{ background: r.color }} />}
        <strong className="tabular-nums">{r.value}</strong><span className="text-text-muted">{r.label}</span>
      </div>
    ))}
  </div>
);

// A mark that can be told apart without its colour.
export const Shape = ({ shape, x, y, r, color }) => (shape === 'square' ? <rect x={x - r * 0.9} y={y - r * 0.9} width={r * 1.8} height={r * 1.8} fill={color} />
  : shape === 'triangle' ? <polygon points={`${x},${y - r} ${x + r},${y + r * 0.8} ${x - r},${y + r * 0.8}`} fill={color} /> : <circle cx={x} cy={y} r={r} fill={color} />);

const Legend = ({ items }) => (
  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-text-muted mb-2">
    {items.map((i) => (
      <span key={i.label} className="flex items-center gap-1.5">
        {i.shape ? <svg width="10" height="10" aria-hidden="true"><Shape shape={i.shape} x={5} y={5} r={4.5} color={i.color} /></svg> : i.dash ? <svg width="18" height="4" aria-hidden="true"><line x1="0" x2="18" y1="2" y2="2" stroke={i.color} strokeWidth="2" strokeDasharray="4 3" /></svg>
          : <span className={i.dot ? 'w-2 h-2 rounded-full' : i.line ? 'w-3 h-0.5' : 'w-2.5 h-2.5 rounded-sm'} style={{ background: i.color }} />}{i.label}
      </span>
    ))}
  </div>
);

function Grid({ scale, y, width, unit, format }) {
  return scale.list.map((v) => (
    <g key={v}>
      <line x1={LEFT} x2={width} y1={y(v)} y2={y(v)} stroke="var(--ia-border)" />
      <text x={LEFT - 6} y={y(v) + 4} textAnchor="end" className="fill-text-muted text-[11px] tabular-nums">{format ? format(v) : number(v, scale.digits)}{unit}</text>
    </g>
  ));
}

// A column: flat on the baseline, rounded at the top.
const column = (x, top, w, h) => {
  const r = Math.min(4, w / 2, h);
  return `M${x},${top + h}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${top + h}Z`;
};

// data: [{ key, label, title, values: { [series.id]: number } }]
// groups: the columns side by side, each a stack of series. dot: one series drawn as a marker.
export function ColumnChart({ data, groups, dot, unit, digits = 1, onOpen, label, details }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);
  const series = [...groups.flat(), ...(dot ? [dot] : [])];
  const total = (d, stack) => stack.reduce((n, s) => n + (d.values[s.id] ?? 0), 0);
  const scale = ticks(0, Math.max(1, ...data.flatMap((d) => [...groups.map((g) => total(d, g)), dot ? d.values[dot.id] ?? 0 : 0])));
  const plot = HEIGHT - TOP - BOTTOM, band = (width - LEFT) / data.length;
  const y = (v) => TOP + plot * (1 - v / scale.list.at(-1));
  const bar = Math.min(24, (band * 0.7 - 2 * (groups.length - 1)) / groups.length);
  const every = Math.ceil(44 / Math.max(band, 1));
  return (
    <>
      {series.length > 1 && <Legend items={series.map((s) => ({ ...s, dot: s === dot }))} />}
      <div ref={ref} className="relative" onPointerLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="group" aria-label={label} className="block">
            <Grid scale={scale} y={y} width={width} unit={unit} />
            {data.map((d, i) => {
              const centre = LEFT + band * (i + 0.5), start = centre - (bar * groups.length + 2 * (groups.length - 1)) / 2;
              return (
                <g key={d.key} tabIndex={0} role={onOpen ? 'button' : 'img'} className={onOpen && 'cursor-pointer'}
                  aria-label={`${d.title}: ${series.map((s) => `${s.label} ${number(d.values[s.id], digits)}${unit}`).join(', ')}`}
                  onPointerEnter={() => setActive(i)} onFocus={() => setActive(i)} onBlur={() => setActive(null)}
                  onClick={onOpen && (() => onOpen(d))} onKeyDown={onOpen && ((e) => e.key === 'Enter' && onOpen(d))}>
                  <rect x={LEFT + band * i} y={TOP} width={band} height={plot} fill="var(--ia-text)" opacity={active === i ? 0.06 : 0} />
                  {groups.map((stack, g) => {
                    let base = 0;
                    const parts = stack.filter((s) => d.values[s.id] > 0);
                    return parts.map((s, n) => {
                      const bottom = y(base) - (n ? 2 : 0), top = y(base += d.values[s.id]);
                      const h = Math.max(bottom - top, 1), x = start + g * (bar + 2);
                      return n === parts.length - 1
                        ? <path key={s.id} d={column(x, bottom - h, bar, h)} fill={s.color} />
                        : <rect key={s.id} x={x} y={bottom - h} width={bar} height={h} fill={s.color} />;
                    });
                  })}
                  {dot && d.values[dot.id] > 0 && <circle cx={centre} cy={y(d.values[dot.id])} r="4.5" fill={dot.color} stroke="var(--ia-surface)" strokeWidth="2" />}
                  {i % every === 0 && <text x={Math.min(centre, width - d.label.length * 3)} y={HEIGHT - 6} textAnchor="middle" className="fill-text-muted text-[11px]">{d.label}</text>}
                </g>
              );
            })}
          </svg>
        )}
        {active != null && data[active] && <Tip x={LEFT + band * (active + 0.5)} width={width} title={data[active].title}
          rows={[...series.map((s) => ({ ...s, value: `${number(data[active].values[s.id], digits)}${unit}` })), ...(details?.(data[active]) ?? [])]} />}
      </div>
      <details className="text-xs mt-2">
        <summary className="text-text-muted cursor-pointer">Show as table</summary>
        <div className="overflow-x-auto"><table className="mt-2 w-full tabular-nums">
          <thead><tr><th className="text-left py-1" />{series.map((s) => <th key={s.id} className="text-right py-1 font-medium">{s.label}</th>)}</tr></thead>
          <tbody>{data.map((d) => <tr key={d.key} className="border-t border-border"><td className="py-1">{d.title}</td>{series.map((s) => <td key={s.id} className="text-right py-1">{number(d.values[s.id], digits)}{unit}</td>)}</tr>)}</tbody>
        </table></div>
      </details>
    </>
  );
}

// points: [{ day, x (0..1), value, title }]. The line is the average of the last `window` points.
export function TrendChart({ points, window: size = 5, color, unit = '', digits = 0, months, label, lineLabel = `Average of ${size}`, pointLabel = 'Run' }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);
  const averages = points.map((_, i) => {
    const part = points.slice(Math.max(0, i - size + 1), i + 1);
    return part.reduce((n, p) => n + p.value, 0) / part.length;
  });
  const values = points.map((p) => p.value), scale = ticks(Math.min(...values), Math.max(...values), 10 ** -digits);
  const plot = HEIGHT - TOP - BOTTOM, [low, high] = [scale.list[0], scale.list.at(-1)];
  const x = (v) => LEFT + 6 + v * (width - LEFT - 12), y = (v) => TOP + plot * (1 - (v - low) / (high - low));
  const nearest = (e) => {
    const at = e.clientX - e.currentTarget.getBoundingClientRect().left;
    setActive(points.reduce((best, p, i) => (Math.abs(x(p.x) - at) < Math.abs(x(points[best].x) - at) ? i : best), 0));
  };
  const keys = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (step) { e.preventDefault(); setActive((i) => Math.min(points.length - 1, Math.max(0, (i ?? points.length - 1) + step))); }
  };
  const p = active != null && points[active];
  return (
    <>
      <Legend items={[{ label: pointLabel, color: `color-mix(in srgb, ${color} 50%, transparent)`, dot: true }, { label: lineLabel, color, line: true }]} />
      <div ref={ref} className="relative" onPointerLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={`${label}. Use the arrow keys to read the values.`} tabIndex={0} className="block"
            onPointerMove={nearest} onKeyDown={keys} onFocus={() => setActive(points.length - 1)} onBlur={() => setActive(null)}>
            <rect width={width} height={HEIGHT} fill="transparent" />
            <Grid scale={scale} y={y} width={width} unit="" />
            {months.map((m) => <text key={m.x} x={Math.min(x(m.x), width - m.label.length * 3)} y={HEIGHT - 6} textAnchor="middle" className="fill-text-muted text-[11px]">{m.label}</text>)}
            {points.map((q, i) => <circle key={i} cx={x(q.x)} cy={y(q.value)} r="4" fill={color} opacity="0.45" />)}
            <polyline points={points.map((q, i) => `${x(q.x)},${y(averages[i])}`).join(' ')} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
            {p && <><line x1={x(p.x)} x2={x(p.x)} y1={TOP} y2={TOP + plot} stroke="var(--ia-text-muted)" />
              <circle cx={x(p.x)} cy={y(p.value)} r="5" fill={color} stroke="var(--ia-surface)" strokeWidth="2" /></>}
          </svg>
        )}
        {p && <Tip x={x(p.x)} width={width} title={p.title} rows={[
          { label: pointLabel.toLowerCase(), value: `${number(p.value, digits)}${unit}` },
          { label: lineLabel.toLowerCase(), color, value: `${number(averages[active], digits)}${unit}` }]} />}
      </div>
      <details className="text-xs mt-2">
        <summary className="text-text-muted cursor-pointer">Show as table</summary>
        <div className="max-h-60 overflow-y-auto"><table className="mt-2 w-full tabular-nums"><tbody>
          {points.map((q, i) => <tr key={i} className="border-t border-border"><td className="py-1">{q.title}</td><td className="text-right py-1">{number(q.value, digits)}{unit}</td></tr>).reverse()}
        </tbody></table></div>
      </details>
    </>
  );
}

// data: [{ key, label, title, values: { [line.id]: number | null }, band: [low, high] | null }], one per day, gaps included.
// A line has `color`, and may have `dots`, `dash`, or `mark(d)`: a shape per day instead of a line, { label, color, shape }.
// A day without a label gets none on the axis. Lines up with a ColumnChart of the same days.
// format(value) replaces the number, axis(value) the one at the side; onActive(index or null) follows the reader.
export function LineChart({ data, lines, band, unit = '', digits = 0, label, table = true, zero, format, axis = format, onActive }) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState(null);
  const show = format ?? ((v) => `${number(v, digits)}${unit}`);
  useEffect(() => { onActive?.(active); }, [active]);
  const values = data.flatMap((d) => [...lines.map((l) => d.values[l.id]), ...(band && d.band ? d.band : [])]).filter((v) => v != null);
  const scale = ticks(Math.min(...values, ...(zero ? [0] : [])), Math.max(...values), 10 ** -digits);
  const plot = HEIGHT - TOP - BOTTOM, [low, high] = [scale.list[0], scale.list.at(-1)], step = (width - LEFT) / data.length;
  const x = (i) => LEFT + step * (i + 0.5), y = (v) => TOP + plot * (1 - (v - low) / (high - low));
  // Stretches of days without a gap, as lists of indexes.
  const stretches = (has) => data.reduce((list, d, i) => {
    if (!has(d)) return list;
    if (i && has(data[i - 1])) list.at(-1).push(i); else list.push([i]);
    return list;
  }, []);
  let lastLabel = -Infinity;
  const labels = data.map((d, i) => ({ i, text: d.label })).filter((l) => l.text && x(l.i) - lastLabel >= 48 && (lastLabel = x(l.i)));
  const clamp = (i) => Math.min(data.length - 1, Math.max(0, i));
  const keys = (e) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (move) { e.preventDefault(); setActive((i) => clamp((i ?? data.length - 1) + move)); }
  };
  const d = active != null && data[active];
  const range = (r) => (r ? `${number(r[0], digits)}–${number(r[1], digits)}${unit}` : '–');
  return (
    <>
      <Legend items={[...lines.flatMap((l) => (l.mark ? [...new Map(data.filter((d) => d.values[l.id] != null).map((d) => [l.mark(d).label, l.mark(d)])).values()] : [{ ...l, line: true }])), ...(band ? [band] : [])]} />
      <div ref={ref} className="relative" onPointerLeave={() => setActive(null)}>
        {width > 0 && (
          <svg width={width} height={HEIGHT} role="img" aria-label={`${label}. Use the arrow keys to read the values.`} tabIndex={0} className="block"
            onPointerMove={(e) => setActive(clamp(Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - LEFT) / step)))}
            onKeyDown={keys} onFocus={() => setActive(data.length - 1)} onBlur={() => setActive(null)}>
            <rect width={width} height={HEIGHT} fill="transparent" />
            {band && stretches((v) => v.band).map((part) => (
              <polygon key={part[0]} fill={band.color} points={[...part.map((i) => [i, 1]), ...[...part].reverse().map((i) => [i, 0])]
                .flatMap(([i, side]) => (part.length > 1 ? [`${x(i)},${y(data[i].band[side])}`]
                  : [-1, 1].map((s) => `${x(i) + (side ? s : -s) * step / 2},${y(data[i].band[side])}`))).join(' ')} />
            ))}
            <Grid scale={scale} y={y} width={width} unit="" format={axis} />
            {labels.map((l) => <text key={l.i} x={Math.min(x(l.i), width - l.text.length * 3)} y={HEIGHT - 6} textAnchor="middle" className="fill-text-muted text-[11px]">{l.text}</text>)}
            {lines.filter((l) => !l.mark).map((l) => stretches((v) => v.values[l.id] != null).map((part) => (
              <g key={`${l.id} ${part[0]}`}>
                <polyline points={part.map((i) => `${x(i)},${y(data[i].values[l.id])}`).join(' ')} fill="none" stroke={l.color} strokeWidth="2" strokeLinejoin="round" strokeLinecap={l.dash ? 'butt' : 'round'} strokeDasharray={l.dash ? '4 3' : undefined} />
                {(l.dots || part.length === 1) && part.map((i) => <circle key={i} cx={x(i)} cy={y(data[i].values[l.id])} r="4" fill={l.color} stroke="var(--ia-surface)" strokeWidth="1.5" />)}
              </g>
            )))}
            {lines.filter((l) => l.mark).map((l) => data.map((v, i) => v.values[l.id] != null && (
              <Shape key={`${l.id} ${v.key}`} {...l.mark(v)} x={x(i)} y={y(v.values[l.id])} r={Math.min(6, Math.max(2, step * 0.38))} />
            )))}
            {d && <><line x1={x(active)} x2={x(active)} y1={TOP} y2={TOP + plot} stroke="var(--ia-text-muted)" />
              {lines.map((l) => d.values[l.id] != null && <circle key={l.id} cx={x(active)} cy={y(d.values[l.id])} r="5" fill={l.color} stroke="var(--ia-surface)" strokeWidth="2" />)}</>}
          </svg>
        )}
        {d && <Tip x={x(active)} width={width} title={d.title} rows={[...lines.map((l) => ({ ...l, ...(l.mark && d.values[l.id] != null && { color: l.mark(d).color, label: `${l.label}, ${l.mark(d).label.toLowerCase()}` }), value: d.values[l.id] == null ? '–' : show(d.values[l.id]) })),
          ...(band ? [{ label: band.label, value: range(d.band) }] : [])]} />}
      </div>
      {table && <details className="text-xs mt-2">
        <summary className="text-text-muted cursor-pointer">Show as table</summary>
        <div className="max-h-60 overflow-auto"><table className="mt-2 w-full tabular-nums">
          <thead><tr><th className="text-left py-1" />{[...lines, ...(band ? [band] : [])].map((l) => <th key={l.label} className="text-right py-1 pl-2 font-medium">{l.label}</th>)}</tr></thead>
          <tbody>{data.map((r) => <tr key={r.key} className="border-t border-border"><td className="py-1">{r.title}</td>
            {lines.map((l) => <td key={l.id} className="text-right py-1">{r.values[l.id] == null ? '–' : format ? format(r.values[l.id]) : number(r.values[l.id], digits)}</td>)}{band && <td className="text-right py-1">{range(r.band)}</td>}</tr>).reverse()}</tbody>
        </table></div>
      </details>}
    </>
  );
}
