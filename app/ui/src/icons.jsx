// Simple line icons, drawn for this app.
const PATHS = {
  running: <><circle cx="15" cy="4.5" r="1.8" /><path d="M7 9.5l4-2 3.5 2-3 4.5 3.5 2.5-1 5M11.500 14l-2 3.500H5M14.500 9.500l2 2.500h3" /></>,
  cycling: <><circle cx="5.500" cy="16.500" r="3.500" /><circle cx="18.500" cy="16.500" r="3.500" /><path d="M5.500 16.500l4-7h5.500l3.500 7M9.500 9.500l3.500 7h-7.500M13 5.500h2l1 4" /></>,
  strength: <path d="M3 10v4M6 7v10M6 12h12M18 7v10M21 10v4" />,
  walking: <><circle cx="13" cy="4.500" r="1.800" /><path d="M12.500 8l-1.500 6 3 3 1 4.500M11 14l-3 7M12.500 8l-4 2.500-.5 3M12.500 8l2.500 3.500 3 1" /></>,
  other: <><circle cx="12" cy="12" r="8" /><path d="M12 8v4l3 2" /></>,
  coach: <><path d="M4 5.5h16v10.500H11l-4.500 3.500v-3.500H4z" /><path d="M7.500 11h2l1.500-2.500 2 4 1.200-1.500h2.300" /></>,
  status: <path d="M4 20v-4M9 20v-8M14 20V9M19 20V4M3 9l5-4 4 2 5-5" />,
  load: <><path d="M4 16a8 8 0 1 1 16 0" /><path d="M12 16l4-5" /></>,
  focus: <><circle cx="12" cy="7" r="3.200" /><circle cx="7" cy="16" r="3.200" /><circle cx="17" cy="16" r="3.200" /></>,
  hrv: <><path d="M12 20S3.500 14.500 3.500 8.800A4.500 4.500 0 0 1 12 6.800a4.500 4.500 0 0 1 8.500 2C20.500 14.500 12 20 12 20z" /><path d="M6.500 11.500h3l1.500-3 2 5.500 1.500-2.500h3" /></>,
  heart: <path d="M12 20S3.500 14.500 3.500 8.800A4.500 4.500 0 0 1 12 6.800a4.500 4.500 0 0 1 8.500 2C20.500 14.500 12 20 12 20z" />,
  sleep: <path d="M20 14.500A8.500 8.500 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500zM14 4h5l-5 6h5" />,
  battery: <><rect x="3" y="7" width="16" height="10" rx="2" /><path d="M22 10.500v3M11.500 9l-2 3h3l-2 3" /></>,
  steps: <><path d="M8 4c2 0 2.800 2 2.500 4.500L10 12H6.500L5.800 8.500C5.300 6 6 4 8 4zM6.800 14.500h3v1a1.500 1.500 0 0 1-3 0z" /><path d="M16 7c2 0 2.700 2 2.200 4.500L17.500 15H14l-.5-3.500C13.200 9 14 7 16 7zM14.200 17.500h3v1a1.500 1.500 0 0 1-3 0z" /></>,
  intensity: <><circle cx="13" cy="13.500" r="7" /><path d="M13 13.500V9.500M11 3.500h4M2 10h3M1.500 14H4M2 18h3" /></>,
  weight: <><rect x="4" y="4" width="16" height="16" rx="3" /><path d="M8 9a6 6 0 0 1 8 0l-2 2.500h-4z" /></>,
  plan: <><rect x="4" y="5" width="16" height="15" rx="2" /><path d="M4 10h16M8.500 3v4M15.500 3v4M9 15l2 2 4-4" /></>,
};
const SPORTS = { running: 'running', cycling: 'cycling', walking: 'walking', runs: 'running', rides: 'cycling', walks: 'walking', workouts: 'strength', strength: 'strength', yoga: 'strength', pilates: 'strength' };
export const sportIcon = (sport) => SPORTS[sport] ?? 'other';
const COLORS = { running: 'var(--effort-high)', cycling: 'var(--mark-good)', walking: 'var(--chart-1)', strength: 'var(--effort-high)' };
export const sportColor = (sport) => COLORS[sportIcon(sport)] ?? 'var(--ia-text-muted)';

export const Icon = ({ name, color, className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true" className={`shrink-0 ${className}`} fill="none" stroke={color ?? 'currentColor'} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{PATHS[name]}</svg>
);
