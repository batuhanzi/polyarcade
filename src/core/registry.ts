import type { GameMeta } from './types';

function formatCompactRate(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M/s`;
  if (value >= 1_000) return `${(value / 1_000).toFixed(1)}K/s`;
  return `${value % 1 === 0 ? value.toFixed(0) : value.toFixed(1)}/s`;
}

function formatInteger(value: number): string {
  return Math.round(value).toLocaleString('en-US');
}

export const GAMES: readonly GameMeta[] = [
  {
    id: 'vector-putt',
    title: 'Vector Putt',
    genre: 'Physics',
    tagline: '9-hole geometric mini-golf with bumpers, sand traps, and warp portals.',
    controls: 'Drag anywhere to aim & shoot · Drag back or right-click to cancel · R to reset hole',
    scoreLabel: 'Strokes',
    lowerIsBetter: true,
    formatScore: (s) => String(Math.round(s)),
    accentColor: '#34d399',
    sessionLength: '3–5 min',
    controlHints: [
      { keys: 'Drag', action: 'Aim & shoot slingshot putt' },
      { keys: 'R-Click', action: 'Cancel shot (or drag back to start)' },
      { keys: 'R', action: 'Reset current hole' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <rect x="14" y="14" width="152" height="72" rx="12" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.24" stroke-width="2"/>
      <rect x="20" y="20" width="140" height="60" rx="8" stroke="currentColor" stroke-opacity="0.1" stroke-width="1"/>
      <path class="thumb-anim-dash" d="M40 66 L90 26 L138 50" stroke="#34d399" stroke-width="2.2" stroke-dasharray="5 5" stroke-linecap="round"/>
      <polygon class="thumb-anim-pulse" points="90,48 102,60 90,72 78,60" fill="#fbbf24" fill-opacity="0.22" stroke="#fbbf24" stroke-width="2" stroke-linejoin="round"/>
      <circle cx="138" cy="50" r="9" fill="#34d399" fill-opacity="0.16" stroke="#34d399" stroke-width="2.2"/>
      <circle cx="138" cy="50" r="3.5" fill="#34d399"/>
      <path class="thumb-anim-flag" d="M138 41 V24 L151 29 L138 34" stroke="#34d399" stroke-width="1.8" fill="#34d399" fill-opacity="0.28" stroke-linejoin="round"/>
      <circle class="thumb-anim-ball" cx="40" cy="66" r="6.5" fill="currentColor"/>
    </svg>`,
    load: () => import('../games/vector-putt/index'),
  },
  {
    id: 'geo-merge',
    title: 'Geo Merge',
    genre: 'Physics',
    tagline: 'Drop and merge 8 geometric tiers from Dot to Star with chain multipliers.',
    controls: 'Move pointer or A/D to aim · Click or Space to drop',
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#fbbf24',
    sessionLength: '3–8 min',
    controlHints: [
      { keys: 'Mouse / A D', action: 'Position dropper horizontally' },
      { keys: 'Click / Space', action: 'Drop next polygon into well' },
      { keys: 'R', action: 'Restart well' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <path d="M44 14 V84 H136 V14" stroke="currentColor" stroke-opacity="0.3" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      <line x1="46" y1="30" x2="134" y2="30" stroke="#fb7185" stroke-opacity="0.85" stroke-width="1.6" stroke-dasharray="4 4"/>
      <line x1="90" y1="22" x2="90" y2="66" stroke="#a78bfa" stroke-opacity="0.35" stroke-width="1.4" stroke-dasharray="3 4"/>
      <circle cx="67" cy="67" r="12" fill="#38bdf8" fill-opacity="0.24" stroke="#38bdf8" stroke-width="2"/>
      <polygon points="108,47 126,78 90,78" fill="#fbbf24" fill-opacity="0.24" stroke="#fbbf24" stroke-width="2" stroke-linejoin="round"/>
      <polygon class="thumb-anim-drop" points="90,15 99,29 81,29" fill="#a78bfa" fill-opacity="0.32" stroke="#a78bfa" stroke-width="2" stroke-linejoin="round"/>
      <circle class="thumb-anim-pulse" cx="108" cy="66" r="18" stroke="#fbbf24" stroke-opacity="0.32" stroke-width="1.4"/>
    </svg>`,
    load: () => import('../games/geo-merge/index'),
  },
  {
    id: 'orbit-swarm',
    title: 'Orbit Swarm',
    genre: 'Arcade',
    tagline: 'Endless geometric bullet-heaven survivor with auto-weapons and 3-card drafts.',
    controls: 'WASD / Arrows to move · Toggle mouse-follow in HUD · Auto-fires weapons',
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#38bdf8',
    sessionLength: '5+ min',
    controlHints: [
      { keys: 'W A S D / ↑↓←→', action: 'Pilot ship through swarm' },
      { keys: 'Mouse Follow', action: 'Toggle one-handed steering in HUD' },
      { keys: '1 / 2 / 3', action: 'Pick level-up upgrade card' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <circle cx="90" cy="50" r="27" stroke="#38bdf8" stroke-opacity="0.38" stroke-width="1.5" stroke-dasharray="4 4"/>
      <g class="thumb-anim-orbit">
        <circle cx="117" cy="50" r="4.5" fill="#22d3ee"/>
        <circle cx="63" cy="50" r="4.5" fill="#22d3ee"/>
        <circle cx="90" cy="23" r="3.5" fill="#38bdf8"/>
      </g>
      <circle class="thumb-anim-pulse" cx="90" cy="50" r="10" fill="#38bdf8" fill-opacity="0.28" stroke="#38bdf8" stroke-width="2.4"/>
      <polygon points="36,26 48,33 36,40" fill="#fb7185" fill-opacity="0.32" stroke="#fb7185" stroke-width="1.8" stroke-linejoin="round"/>
      <polygon points="144,62 132,69 144,76" fill="#fb7185" fill-opacity="0.32" stroke="#fb7185" stroke-width="1.8" stroke-linejoin="round"/>
      <rect x="130" y="18" width="13" height="13" rx="2" transform="rotate(20 136 24)" fill="#fb923c" fill-opacity="0.28" stroke="#fb923c" stroke-width="1.8"/>
      <polygon points="42,74 49,64 56,74 49,84" fill="#a78bfa" fill-opacity="0.28" stroke="#a78bfa" stroke-width="1.8"/>
    </svg>`,
    load: () => import('../games/orbit-swarm/index'),
  },
  {
    id: 'polyhand',
    title: 'PolyHand',
    genre: 'Card',
    tagline: '36-card geometric deckbuilder with shape/color flushes and rule modifiers.',
    controls: 'Click up to 5 cards to form a hand · Play Hand or Discard · Shop between rounds',
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#a78bfa',
    sessionLength: '5–10 min',
    controlHints: [
      { keys: 'Click Cards', action: 'Select up to 5 cards to score' },
      { keys: 'Play / Discard', action: 'Score selected hand or redraw' },
      { keys: 'Sort Pills', action: 'Order hand by value, shape, or color' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <g class="thumb-anim-card-l">
        <rect x="34" y="24" width="36" height="52" rx="7" transform="rotate(-11 52 50)" fill="#a78bfa" fill-opacity="0.18" stroke="#a78bfa" stroke-width="2"/>
        <circle cx="51" cy="50" r="6" fill="#a78bfa" fill-opacity="0.75"/>
      </g>
      <g class="thumb-anim-card-c">
        <rect x="72" y="18" width="36" height="52" rx="7" fill="#38bdf8" fill-opacity="0.22" stroke="#38bdf8" stroke-width="2.2"/>
        <polygon points="90,34 100,44 90,54 80,44" fill="#38bdf8"/>
      </g>
      <g class="thumb-anim-card-r">
        <rect x="110" y="24" width="36" height="52" rx="7" transform="rotate(11 128 50)" fill="#fb7185" fill-opacity="0.18" stroke="#fb7185" stroke-width="2"/>
        <polygon points="128,42 135,55 121,55" fill="#fb7185" fill-opacity="0.8"/>
      </g>
    </svg>`,
    load: () => import('../games/polyhand/index'),
  },
  {
    id: 'circuit-pulse',
    title: 'Circuit Pulse',
    genre: 'Puzzle',
    tagline: 'Route colored laser beams with mirrors, splitters, and filters across infinite levels.',
    controls: 'Click rotatable tiles to turn 90° · Light every target with matching beam colors',
    scoreLabel: 'Cleared',
    formatScore: (s) => (s > 0 ? `Lv. ${Math.round(s)}` : '0'),
    accentColor: '#22d3ee',
    sessionLength: '2–5 min',
    controlHints: [
      { keys: 'Click Tile', action: 'Rotate mirror or splitter 90°' },
      { keys: 'Match Colors', action: 'Route colored beams to matching targets' },
      { keys: 'R', action: 'Reset current puzzle' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <path class="thumb-anim-dash" d="M30 50 H84 V24 H146" stroke="#22d3ee" stroke-width="3" stroke-linecap="round" stroke-dasharray="10 5"/>
      <path class="thumb-anim-dash" d="M84 50 V76 H146" stroke="#f472b6" stroke-width="2.6" stroke-linecap="round" stroke-dasharray="7 5"/>
      <rect x="72" y="38" width="24" height="24" rx="5" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.6"/>
      <line class="thumb-anim-mirror" x1="76" y1="58" x2="92" y2="42" stroke="currentColor" stroke-width="3.2" stroke-linecap="round"/>
      <rect x="18" y="41" width="16" height="18" rx="4" fill="#22d3ee" fill-opacity="0.28" stroke="#22d3ee" stroke-width="2"/>
      <circle class="thumb-anim-pulse" cx="148" cy="24" r="8" fill="#22d3ee" fill-opacity="0.26" stroke="#22d3ee" stroke-width="2.2"/>
      <circle class="thumb-anim-pulse" cx="148" cy="76" r="8" fill="#f472b6" fill-opacity="0.26" stroke="#f472b6" stroke-width="2.2"/>
    </svg>`,
    load: () => import('../games/circuit-pulse/index'),
  },
  {
    id: 'node-flow',
    title: 'Node Flow',
    genre: 'Idle',
    tagline: 'Minimalist graph automation factory with amplifiers, splitters, and prestige.',
    controls: 'Select a node to place · Drag or click nodes to wire · Right-click or Eraser to refund',
    scoreLabel: 'Peak Flow',
    allowBackgroundProgress: true,
    formatScore: formatCompactRate,
    accentColor: '#34d399',
    sessionLength: 'Idle',
    controlHints: [
      { keys: 'Click Grid', action: 'Place selected node' },
      { keys: 'Drag / Click→Click', action: 'Connect directed wire (no loops)' },
      { keys: 'R-Click / Del', action: 'Remove node or wire (100% refund)' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <path class="thumb-anim-dash" d="M44 50 C66 50 66 28 88 28" stroke="#34d399" stroke-width="2.2" stroke-dasharray="6 4"/>
      <path class="thumb-anim-dash" d="M44 50 C66 50 66 72 88 72" stroke="#38bdf8" stroke-width="2.2" stroke-dasharray="6 4"/>
      <path class="thumb-anim-dash" d="M104 28 C120 28 120 50 134 50" stroke="#a78bfa" stroke-width="2.2" stroke-dasharray="6 4"/>
      <path class="thumb-anim-dash" d="M104 72 C120 72 120 50 134 50" stroke="#a78bfa" stroke-width="2.2" stroke-dasharray="6 4"/>
      <circle class="thumb-anim-pulse" cx="34" cy="50" r="11" fill="#34d399" fill-opacity="0.24" stroke="#34d399" stroke-width="2.2"/>
      <rect x="86" y="20" width="17" height="17" rx="4" fill="#38bdf8" fill-opacity="0.24" stroke="#38bdf8" stroke-width="2"/>
      <rect x="86" y="63" width="17" height="17" rx="4" fill="#fbbf24" fill-opacity="0.24" stroke="#fbbf24" stroke-width="2"/>
      <polygon class="thumb-anim-pulse" points="144,37 157,50 144,63 131,50" fill="#a78bfa" fill-opacity="0.28" stroke="#a78bfa" stroke-width="2.2" stroke-linejoin="round"/>
    </svg>`,
    load: () => import('../games/node-flow/index'),
  },
  {
    id: 'ricochet-dash',
    title: 'Ricochet Dash',
    genre: 'Arcade',
    tagline: '60-second slingshot vector dash with slow-mo aim and high-voltage target chains.',
    controls: 'Hold & drag to aim in slow-motion · Release to dash · Chain targets for bonus time',
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#fb7185',
    sessionLength: '60 sec',
    controlHints: [
      { keys: 'Hold & Drag', action: 'Slow-motion aim (1.5s cap)' },
      { keys: 'Release', action: 'Launch high-speed ricochet dash' },
      { keys: '×3+ Chain', action: 'Slice targets in one dash for +time' },
      { keys: 'R / Esc', action: 'Restart run / Pause' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <polyline class="thumb-anim-dash" points="32,74 86,24 142,64" stroke="#fb7185" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="8 5"/>
      <circle class="thumb-anim-ball" cx="32" cy="74" r="8.5" fill="#38bdf8" fill-opacity="0.28" stroke="#38bdf8" stroke-width="2.2"/>
      <polygon class="thumb-anim-pulse" points="86,13 96,24 86,35 76,24" fill="#fbbf24" fill-opacity="0.28" stroke="#fbbf24" stroke-width="2"/>
      <polygon class="thumb-anim-pulse" points="142,53 152,64 142,75 132,64" fill="#34d399" fill-opacity="0.28" stroke="#34d399" stroke-width="2"/>
      <circle cx="114" cy="40" r="6.5" stroke="#fb7185" stroke-width="2" stroke-dasharray="3 2.5"/>
    </svg>`,
    load: () => import('../games/ricochet-dash/index'),
  },
];

export function getGameById(id: string): GameMeta | undefined {
  return GAMES.find((g) => g.id === id);
}

export function formatGameScore(meta: GameMeta, score: number | null): string {
  if (score === null || !Number.isFinite(score)) return '—';
  return meta.formatScore ? meta.formatScore(score) : formatInteger(score);
}

export function formatBestWithUnit(meta: GameMeta, score: number | null): string {
  if (score === null || !Number.isFinite(score)) return '—';
  if (meta.id === 'vector-putt') {
    const n = Math.round(score);
    return `${n} ${n === 1 ? 'stroke' : 'strokes'}`;
  }
  return formatGameScore(meta, score);
}
