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
    formatScore: (s) => `${Math.round(s)} strokes`,
    accentColor: '#34d399',
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 96" fill="none">
      <rect x="14" y="16" width="132" height="64" rx="10" stroke="currentColor" stroke-opacity="0.28" stroke-width="2"/>
      <path d="M36 62 L84 26 L124 48" stroke="#34d399" stroke-width="2" stroke-dasharray="5 5"/>
      <polygon points="84,48 94,58 84,68 74,58" fill="#fbbf24" fill-opacity="0.25" stroke="#fbbf24" stroke-width="2"/>
      <circle cx="124" cy="48" r="8" stroke="#34d399" stroke-width="2.5"/>
      <circle cx="124" cy="48" r="3" fill="#34d399"/>
      <circle cx="36" cy="62" r="6" fill="currentColor"/>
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
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 96" fill="none">
      <path d="M40 16 V80 H120 V16" stroke="currentColor" stroke-opacity="0.3" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="40" y1="28" x2="120" y2="28" stroke="#fb7185" stroke-width="1.5" stroke-dasharray="4 4"/>
      <circle cx="62" cy="64" r="11" fill="#38bdf8" fill-opacity="0.25" stroke="#38bdf8" stroke-width="2"/>
      <polygon points="94,48 110,74 78,74" fill="#fbbf24" fill-opacity="0.25" stroke="#fbbf24" stroke-width="2" stroke-linejoin="round"/>
      <polygon points="80,22 87,34 73,34" fill="#a78bfa" fill-opacity="0.3" stroke="#a78bfa" stroke-width="2" stroke-linejoin="round"/>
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
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 96" fill="none">
      <circle cx="80" cy="48" r="24" stroke="#38bdf8" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="4 4"/>
      <circle cx="80" cy="48" r="9" fill="#38bdf8" fill-opacity="0.28" stroke="#38bdf8" stroke-width="2.5"/>
      <circle cx="104" cy="48" r="4" fill="#22d3ee"/>
      <circle cx="56" cy="48" r="4" fill="#22d3ee"/>
      <polygon points="34,26 44,32 34,38" fill="#fb7185" fill-opacity="0.35" stroke="#fb7185" stroke-width="1.8"/>
      <polygon points="126,60 116,66 126,72" fill="#fb7185" fill-opacity="0.35" stroke="#fb7185" stroke-width="1.8"/>
      <rect x="116" y="20" width="12" height="12" transform="rotate(20 122 26)" fill="#fb923c" fill-opacity="0.3" stroke="#fb923c" stroke-width="1.8"/>
    </svg>`,
    load: () => import('../games/orbit-swarm/index'),
  },
  {
    id: 'polyhand',
    title: 'PolyHand',
    genre: 'Card',
    tagline: '36-card geometric deckbuilder with shape/color flushes and rule modifiers.',
    controls: 'Click up to 5 cards to form a hand · Play Hand or Discard · Shop between rounds',
    scoreLabel: 'Best Chips',
    formatScore: formatInteger,
    accentColor: '#a78bfa',
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 96" fill="none">
      <rect x="30" y="22" width="32" height="48" rx="6" transform="rotate(-10 46 46)" fill="#a78bfa" fill-opacity="0.18" stroke="#a78bfa" stroke-width="2"/>
      <rect x="64" y="18" width="32" height="48" rx="6" fill="#38bdf8" fill-opacity="0.2" stroke="#38bdf8" stroke-width="2"/>
      <rect x="98" y="22" width="32" height="48" rx="6" transform="rotate(10 114 46)" fill="#fb7185" fill-opacity="0.18" stroke="#fb7185" stroke-width="2"/>
      <polygon points="80,32 90,42 80,52 70,42" fill="#38bdf8"/>
    </svg>`,
    load: () => import('../games/polyhand/index'),
  },
  {
    id: 'circuit-pulse',
    title: 'Circuit Pulse',
    genre: 'Puzzle',
    tagline: 'Route colored laser beams with mirrors, splitters, and filters across infinite levels.',
    controls: 'Click rotatable tiles to turn 90° · Light every target with matching beam colors',
    scoreLabel: 'Level',
    formatScore: (s) => `Lv. ${Math.round(s)}`,
    accentColor: '#22d3ee',
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 96" fill="none">
      <path d="M24 48 H72 V24 H132" stroke="#22d3ee" stroke-width="3" stroke-linecap="round"/>
      <path d="M72 48 V72 H132" stroke="#f472b6" stroke-width="2.5" stroke-linecap="round" stroke-dasharray="6 4"/>
      <line x1="64" y1="56" x2="80" y2="40" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>
      <rect x="16" y="40" width="14" height="16" rx="3" fill="#22d3ee" fill-opacity="0.3" stroke="#22d3ee" stroke-width="2"/>
      <circle cx="134" cy="24" r="7" fill="#22d3ee" fill-opacity="0.3" stroke="#22d3ee" stroke-width="2"/>
      <circle cx="134" cy="72" r="7" fill="#f472b6" fill-opacity="0.3" stroke="#f472b6" stroke-width="2"/>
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
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 96" fill="none">
      <path d="M38 48 C58 48 58 28 78 28" stroke="#34d399" stroke-width="2.2"/>
      <path d="M38 48 C58 48 58 68 78 68" stroke="#38bdf8" stroke-width="2.2"/>
      <path d="M94 28 C108 28 108 48 122 48" stroke="#a78bfa" stroke-width="2.2"/>
      <path d="M94 68 C108 68 108 48 122 48" stroke="#a78bfa" stroke-width="2.2"/>
      <circle cx="30" cy="48" r="10" fill="#34d399" fill-opacity="0.25" stroke="#34d399" stroke-width="2"/>
      <rect x="76" y="20" width="16" height="16" rx="4" fill="#38bdf8" fill-opacity="0.25" stroke="#38bdf8" stroke-width="2"/>
      <rect x="76" y="60" width="16" height="16" rx="4" fill="#fbbf24" fill-opacity="0.25" stroke="#fbbf24" stroke-width="2"/>
      <polygon points="130,36 142,48 130,60 118,48" fill="#a78bfa" fill-opacity="0.28" stroke="#a78bfa" stroke-width="2"/>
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
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 96" fill="none">
      <polyline points="28,70 76,22 128,62" stroke="#fb7185" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="28" cy="70" r="8" fill="#38bdf8" fill-opacity="0.3" stroke="#38bdf8" stroke-width="2.2"/>
      <polygon points="76,13 85,22 76,31 67,22" fill="#fbbf24" fill-opacity="0.3" stroke="#fbbf24" stroke-width="2"/>
      <polygon points="128,53 137,62 128,71 119,62" fill="#34d399" fill-opacity="0.3" stroke="#34d399" stroke-width="2"/>
      <circle cx="102" cy="36" r="6" stroke="#fb7185" stroke-width="2" stroke-dasharray="3 2"/>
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
