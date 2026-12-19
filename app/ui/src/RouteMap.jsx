// The route of an activity. Drawn here, without a map behind it, until you ask for one: the tiles
// come from openstreetmap.org, which then sees roughly where you trained.
import { useEffect, useRef, useState } from 'react';

const HEIGHT = 320, PAD = 18, TILE = 256;
// Web Mercator, as a share of the world.
const project = ([lat, lon]) => { const s = Math.sin((lat * Math.PI) / 180); return [(lon + 180) / 360, 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)]; };

export function RouteMap({ route, at }) {
  const ref = useRef(null), [width, setWidth] = useState(0), [tiles, setTiles] = useState(() => localStorage.getItem('map') === 'on');
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => setWidth(Math.floor(e.contentRect.width)));
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, []);
  const points = route.map(project), xs = points.map((p) => p[0]), ys = points.map((p) => p[1]);
  const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const fit = Math.min((width - 2 * PAD) / Math.max(right - left, 1e-7), (HEIGHT - 2 * PAD) / Math.max(bottom - top, 1e-7));
  const zoom = Math.max(1, Math.min(17, Math.floor(Math.log2(fit / TILE)))), scale = tiles ? TILE * 2 ** zoom : fit;
  const x0 = ((left + right) / 2) * scale - width / 2, y0 = ((top + bottom) / 2) * scale - HEIGHT / 2;
  const place = ([x, y]) => [x * scale - x0, y * scale - y0];
  const line = points.map((p) => place(p).map((v) => v.toFixed(1)).join(',')).join(' '), ends = [points[0], points.at(-1)].map(place), here = at && place(project(at));
  const range = (from, size) => Array.from({ length: Math.floor((from + size) / TILE) - Math.floor(from / TILE) + 1 }, (_, i) => Math.floor(from / TILE) + i);
  const toggle = () => { localStorage.setItem('map', tiles ? 'off' : 'on'); setTiles(!tiles); };
  return (
    <div>
      <div ref={ref} className="relative overflow-hidden rounded-lg bg-surface-raised" style={{ height: HEIGHT }}>
        {width > 0 && tiles && range(x0, width).flatMap((x) => range(y0, HEIGHT).filter((y) => y >= 0 && y < 2 ** zoom).map((y) => (
          <img key={`${zoom} ${x} ${y}`} src={`https://tile.openstreetmap.org/${zoom}/${x}/${y}.png`} alt="" width={TILE} height={TILE} className="absolute max-w-none dark:brightness-75" style={{ left: x * TILE - x0, top: y * TILE - y0 }} />)))}
        {width > 0 && <svg width={width} height={HEIGHT} role="img" aria-label="Route of the activity" className="absolute inset-0">
          <polyline points={line} fill="none" stroke="var(--ia-surface)" strokeWidth="6" strokeLinejoin="round" strokeLinecap="round" />
          <polyline points={line} fill="none" stroke="var(--chart-1)" strokeWidth="3" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={ends[0][0]} cy={ends[0][1]} r="6" fill="var(--mark-good)" stroke="#fff" strokeWidth="2"><title>Start</title></circle>
          <rect x={ends[1][0] - 5} y={ends[1][1] - 5} width="10" height="10" fill="var(--mark-bad)" stroke="#fff" strokeWidth="2"><title>Finish</title></rect>
          {here && <circle cx={here[0]} cy={here[1]} r="7" fill="var(--chart-2)" stroke="#fff" strokeWidth="2.5" />}
        </svg>}
        {tiles && <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer" className="absolute bottom-0 right-0 bg-white/80 text-black text-[11px] px-1">© OpenStreetMap contributors</a>}
      </div>
      <p className="text-xs text-text-muted mt-2"><button type="button" onClick={toggle} className="text-primary dark:text-info hover:underline">{tiles ? 'Hide the map' : 'Show a map behind it'}</button>{!tiles && '. It is loaded from openstreetmap.org, which then sees roughly where you trained and the address of this site.'}</p>
    </div>
  );
}
