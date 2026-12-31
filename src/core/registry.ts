import { formatFixed, formatInteger, getLang } from './i18n';
import { GAMES_TR } from './registry-tr';
import { t } from './texts';
import type { GameGenre, GameMeta } from './types';

export const CANONICAL_GENRES: readonly GameGenre[] = [
  'Arcade',
  'Physics',
  'Puzzle',
  'Card',
  'Board',
  'Quiz',
  'Idle',
];

const COMPACT_RATE_TIERS: readonly [number, string][] = [
  [1e18, 'Qi'],
  [1e15, 'Qa'],
  [1e12, 'T'],
  [1e9, 'B'],
  [1e6, 'M'],
  [1e3, 'K'],
];

export function formatCompactRate(value: number): string {
  if (!Number.isFinite(value)) return t('{n}/s', { n: 0 });
  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';
  if (abs >= 1e21) {
    return t('{n}/s', { n: `${sign}${abs.toExponential(1).replace('+', '')}` });
  }
  for (const [threshold, suffix] of COMPACT_RATE_TIERS) {
    if (abs >= threshold) {
      return t('{n}/s', { n: `${sign}${formatFixed(abs / threshold, 1)}${suffix}` });
    }
  }
  return t('{n}/s', { n: `${sign}${formatFixed(abs, abs % 1 === 0 ? 0 : 1)}` });
}

/** Board games: the best score is the highest level beaten */
function formatLevel(level: number): string {
  return level > 0 ? t('Level {n}', { n: Math.round(level) }) : '—';
}

const describeFlagBests = (state: unknown): string | null => {
  const best = (state as { best?: { classic?: unknown; reverse?: unknown } } | null)?.best;
  const classic = Number(best?.classic) || 0;
  const reverse = Number(best?.reverse) || 0;
  if (classic && reverse) return `${t('Classic')}\u00a0${classic} · ${t('Reverse')}\u00a0${reverse}`;
  const only = classic || reverse;
  const mode = t(classic ? 'Classic' : 'Reverse');
  return only ? `${t(only === 1 ? '{n} flag' : '{n} flags', { n: only })} (${mode})` : null;
};

export const GAMES: readonly GameMeta[] = [
  // =========================================================================
  // ARCADE (4)
  // =========================================================================
  {
    id: 'orbit-swarm',
    title: 'Orbit Swarm',
    genre: 'Arcade',
    tagline: 'Endless geometric bullet-heaven survivor with auto-weapons, 3-card drafts and weapon evolutions.',
    controls: 'WASD / Arrows to move · Toggle mouse-follow in HUD · Auto-fires weapons · Max a weapon and get its passive to Lv.3 to evolve it',
    touchControls:
      'Hold and drag to steer · Weapons fire by themselves · Pick an upgrade card at each level, with one reroll per run · Max a weapon and get its passive to Lv.3 to evolve it',
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#38bdf8',
    sessionLength: '5+ min',
    controlHints: [
      { keys: 'W A S D / ↑↓←→', action: 'Pilot ship through swarm' },
      { keys: 'Mouse Follow', action: 'Toggle one-handed steering in HUD' },
      { keys: '1 / 2 / 3', action: 'Pick level-up upgrade card' },
      { keys: '4', action: 'Reroll the cards, once per run' },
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
    id: 'ricochet-dash',
    title: 'Ricochet Dash',
    genre: 'Arcade',
    tagline: '60-second slingshot vector dash with slow-mo aim and high-voltage target chains.',
    controls: 'Hold & drag to aim in slow-motion · Release to dash · Chain targets for bonus time',
    touchControls:
      'Hold and drag to aim in slow motion · Let go to dash · Hit several targets in one dash for bonus time',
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
  {
    id: 'prism-breaker',
    title: 'Prism Breaker',
    genre: 'Arcade',
    tagline: 'Shatter multi-HP geometric prism waves with multi-ball, piercing, and laser capsules.',
    controls: 'Mouse or A/D / Arrows to steer paddle · Drag to aim, release to launch (or Space) · Catch power-ups',
    touchControls:
      'Slide the paddle to move it · Touch above it to aim, let go to launch · Tap to fire lasers · Catch power-ups',
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#f472b6',
    sessionLength: '3–5 min',
    controlHints: [
      { keys: 'Mouse / A D', action: 'Steer curved deflector paddle' },
      { keys: 'Click / Space', action: 'Launch ball / fire laser pulse' },
      { keys: 'Capsules', action: 'Catch falling power-ups' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <rect x="26" y="16" width="28" height="12" rx="3" fill="#f472b6" fill-opacity="0.3" stroke="#f472b6" stroke-width="1.8"/>
      <rect x="60" y="16" width="28" height="12" rx="3" fill="#a78bfa" fill-opacity="0.3" stroke="#a78bfa" stroke-width="1.8"/>
      <rect x="94" y="16" width="28" height="12" rx="3" fill="#38bdf8" fill-opacity="0.3" stroke="#38bdf8" stroke-width="1.8"/>
      <rect x="128" y="16" width="28" height="12" rx="3" fill="#34d399" fill-opacity="0.3" stroke="#34d399" stroke-width="1.8"/>
      <rect x="43" y="33" width="28" height="12" rx="3" fill="#fbbf24" fill-opacity="0.28" stroke="#fbbf24" stroke-width="1.8"/>
      <rect x="111" y="33" width="28" height="12" rx="3" fill="#fb7185" fill-opacity="0.28" stroke="#fb7185" stroke-width="1.8"/>
      <polyline class="thumb-anim-dash" points="90,78 72,56 96,35" stroke="#f472b6" stroke-width="2" stroke-dasharray="4 4" stroke-linecap="round"/>
      <circle class="thumb-anim-ball" cx="72" cy="56" r="5.5" fill="currentColor" stroke="#f472b6" stroke-width="1.6"/>
      <rect class="thumb-anim-drop" x="121" y="51" width="12" height="18" rx="6" fill="#22d3ee" fill-opacity="0.28" stroke="#22d3ee" stroke-width="1.8"/>
      <rect x="64" y="80" width="52" height="8" rx="4" fill="#f472b6" fill-opacity="0.3" stroke="#f472b6" stroke-width="2"/>
    </svg>`,
    load: () => import('../games/prism-breaker/index'),
  },

  {
    id: 'car-park',
    title: 'Car Park',
    genre: 'Arcade',
    tagline: 'Drive, reverse and squeeze into the marked space: 60 car parks with a van, a trailer, traffic and ice.',
    controls: '↑ ↓ / W S to drive and reverse · ← → / A D to steer · Space for the handbrake · L for the level list',
    touchControls: 'Hold ▲ or ▼ to drive and reverse · Hold ◀ or ▶ to steer · Stop inside the marked bay',
    scoreLabel: 'Stars',
    formatScore: (n) => `${Math.round(n)}/180`,
    accentColor: '#fbbf24',
    sessionLength: '1–2 min',
    controlHints: [
      { keys: '↑ ↓ / W S', action: 'Drive, brake and reverse' },
      { keys: '← → / A D', action: 'Steer' },
      { keys: 'Space', action: 'Handbrake: stop faster' },
      { keys: 'L', action: 'Level list' },
      { keys: 'Enter', action: 'Next level, or try again' },
      { keys: 'R', action: 'Restart the level' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <path d="M32 14V50M62 14V50M92 14V50M122 14V50M152 14V50M32 14H152" stroke="currentColor" stroke-opacity="0.35" stroke-width="2" stroke-linecap="round"/>
      <rect x="38" y="19" width="18" height="29" rx="5" fill="#38bdf8" fill-opacity="0.26" stroke="#38bdf8" stroke-width="2"/>
      <rect x="68" y="19" width="18" height="29" rx="5" fill="#a78bfa" fill-opacity="0.26" stroke="#a78bfa" stroke-width="2"/>
      <rect x="128" y="19" width="18" height="29" rx="5" fill="#fb7185" fill-opacity="0.26" stroke="#fb7185" stroke-width="2"/>
      <rect class="thumb-anim-pulse" x="95" y="17" width="24" height="33" rx="3" fill="#34d399" fill-opacity="0.26" stroke="#34d399" stroke-width="2"/>
      <path class="thumb-anim-dash" d="M62 78H84Q107 78 107 56" stroke="#fbbf24" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round"/>
      <rect x="28" y="69" width="30" height="18" rx="5" fill="#fbbf24" fill-opacity="0.35" stroke="#fbbf24" stroke-width="2.2"/>
      <path d="M48 72.5V83.5" stroke="#fbbf24" stroke-width="2.4" stroke-linecap="round"/>
    </svg>`,
    load: () => import('../games/car-park/index'),
  },

  // =========================================================================
  // PHYSICS (3)
  // =========================================================================
  {
    id: 'vector-putt',
    title: 'Vector Putt',
    genre: 'Physics',
    tagline: '9-hole geometric mini-golf with bumpers, sand traps, and warp portals.',
    controls: 'Drag anywhere to aim & shoot · Return to the start or right-click to cancel · R to restart the round, or the hole in practice',
    touchControls:
      'Drag back anywhere to aim · Let go to putt · Return to the start to cancel · Tap Practice to play a single hole',
    scoreLabel: 'Strokes',
    lowerIsBetter: true,
    formatScore: (s) => String(Math.round(s)),
    accentColor: '#34d399',
    sessionLength: '3–5 min',
    controlHints: [
      { keys: 'Drag', action: 'Aim & shoot slingshot putt' },
      { keys: 'R-Click', action: 'Cancel shot (or drag back to start)' },
      { keys: 'R', action: 'Restart round from hole 1 (in practice: the hole)' },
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
    touchControls:
      'Drag to aim · Let go to drop · Match two equal shapes to merge them',
    rules: [
      'Drop a shape onto an equal one: they merge into the next bigger shape.',
      'If the new shape touches its equal right away, that is a chain: ×2, ×3, up to ×6 points.',
      'Big shapes are worth far more than small ones, so plan where they grow.',
      'The game ends when a shape stays above the line at the top for 2 seconds.',
    ],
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
    id: 'gravity-flip',
    title: 'Gravity Flip',
    genre: 'Physics',
    tagline: 'Invert gravity through 12 precision chambers and race your personal-best ghost.',
    controls: 'A/D or Arrows to run · Space / W / Click to invert gravity · L to practise a chamber · R to restart',
    touchControls:
      'Hold ◀ or ▶ to run · Tap the chamber to flip gravity · Practice replays one chamber',
    scoreLabel: 'Time',
    lowerIsBetter: true,
    formatScore: (s) => t('{n}s', { n: formatFixed(s, 1) }),
    accentColor: '#22d3ee',
    sessionLength: '2–5 min',
    controlHints: [
      { keys: 'A D / ← →', action: 'Run along floor or ceiling' },
      { keys: 'Space / W / Click', action: 'Invert gravity (or use flip orbs)' },
      { keys: 'L', action: 'Practise a chamber you have reached' },
      { keys: 'R', action: 'Restart the run (or the practice chamber)' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <line x1="18" y1="20" x2="162" y2="20" stroke="currentColor" stroke-opacity="0.32" stroke-width="2.5" stroke-linecap="round"/>
      <line x1="18" y1="80" x2="162" y2="80" stroke="currentColor" stroke-opacity="0.32" stroke-width="2.5" stroke-linecap="round"/>
      <polygon points="74,80 80,68 86,80" fill="#fb7185" fill-opacity="0.35" stroke="#fb7185" stroke-width="1.6"/>
      <polygon points="88,80 94,68 100,80" fill="#fb7185" fill-opacity="0.35" stroke="#fb7185" stroke-width="1.6"/>
      <polygon points="106,20 112,32 118,20" fill="#fb7185" fill-opacity="0.35" stroke="#fb7185" stroke-width="1.6"/>
      <path class="thumb-anim-dash" d="M36 70 H62 V30 H122 V66 H144" stroke="#22d3ee" stroke-width="2" stroke-dasharray="5 4" stroke-linecap="round" stroke-linejoin="round"/>
      <rect class="thumb-anim-drop" x="55" y="23" width="14" height="14" rx="3" fill="#22d3ee" fill-opacity="0.32" stroke="#22d3ee" stroke-width="2"/>
      <circle class="thumb-anim-pulse" cx="148" cy="64" r="9" fill="#34d399" fill-opacity="0.22" stroke="#34d399" stroke-width="2.2"/>
    </svg>`,
    load: () => import('../games/gravity-flip/index'),
  },

  // =========================================================================
  // PUZZLE (3)
  // =========================================================================
  {
    id: 'circuit-pulse',
    title: 'Circuit Pulse',
    genre: 'Puzzle',
    tagline: 'Route colored laser beams with mirrors, splitters, and filters across infinite levels.',
    controls: 'Click rotatable tiles to turn 90° · Light every target with matching beam colors',
    touchControls:
      'Tap a tile to turn it 90° · Light every target with a beam of its colour',
    scoreLabel: 'Cleared',
    formatScore: (s) => (s > 0 ? t('Lv. {n}', { n: Math.round(s) }) : '0'),
    accentColor: '#22d3ee',
    sessionLength: '2–5 min',
    controlHints: [
      { keys: 'Click Tile', action: 'Rotate mirror or splitter 90°' },
      { keys: 'Match Colors', action: 'Route colored beams to matching targets' },
      { keys: 'R-Click', action: 'Rotate the other way' },
      { keys: 'Z / R', action: 'Undo turn (move still counts) / Reset current puzzle' },
      { keys: '[ / ]', action: 'Previous / next level' },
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
    id: 'hex-shift',
    title: 'Hex Shift',
    genre: 'Puzzle',
    tagline: 'Slide and merge powers of 2 across a 6-axis flat-top honeycomb toward 2048.',
    controls: 'Q W E / A S D or click outer chevrons to slide · Z to Undo',
    touchControls:
      'Swipe or tap an arrow to slide · Equal tiles merge',
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#fb923c',
    sessionLength: '3–8 min',
    controlHints: [
      { keys: 'Q W E / A S D', action: 'Slide honeycomb along 6 hex axes' },
      { keys: 'Drag / Chevrons', action: 'Swipe or click rim arrows to slide' },
      { keys: 'Z / R', action: 'Undo last slide / New game' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <polygon points="72,30 82,16 98,16 108,30 98,44 82,44" fill="#38bdf8" fill-opacity="0.22" stroke="#38bdf8" stroke-width="1.8"/>
      <polygon class="thumb-anim-pulse" points="72,50 82,36 98,36 108,50 98,64 82,64" fill="#fb923c" fill-opacity="0.34" stroke="#fb923c" stroke-width="2.2"/>
      <polygon points="72,70 82,56 98,56 108,70 98,84 82,84" fill="#a78bfa" fill-opacity="0.2" stroke="#a78bfa" stroke-width="1.8"/>
      <polygon class="thumb-anim-ball" points="46,40 56,26 72,26 82,40 72,54 56,54" fill="#fbbf24" fill-opacity="0.26" stroke="#fbbf24" stroke-width="1.8"/>
      <polygon points="46,60 56,46 72,46 82,60 72,74 56,74" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.26" stroke-width="1.6"/>
      <polygon points="98,40 108,26 124,26 134,40 124,54 108,54" fill="#34d399" fill-opacity="0.24" stroke="#34d399" stroke-width="1.8"/>
      <polygon points="98,60 108,46 124,46 134,60 124,74 108,74" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.26" stroke-width="1.6"/>
    </svg>`,
    load: () => import('../games/hex-shift/index'),
  },
  {
    id: 'tile-tactics',
    title: 'Tile Tactics',
    genre: 'Puzzle',
    tagline: 'Outsmart telegraphed enemy strikes on a 5×5 grid by pushing foes into pits and each other.',
    controls: 'Select a Warden · Click blue tiles to move or amber tiles to push/swap · End Turn',
    touchControls:
      'Tap a Warden to select it · Tap a blue tile to move · Tap an amber tile to see the result, again to do it · End Turn when done',
    rules: [
      'Protect the cores in the bottom row. Arrows show where each enemy will hit next.',
      'Every turn, each Warden can move once and use its ability once.',
      'Striker pushes an enemy and hits it. Aegis shoves an enemy, or shields a friend. Shifter swaps places with anyone in a straight line.',
      'Pushing into a pit defeats an enemy at once. Pushing into a wall or another enemy hurts it.',
      'Moving an enemy also moves its arrow, so you can make enemies hit each other.',
    ],
    scoreLabel: 'Waves',
    formatScore: formatInteger,
    accentColor: '#a78bfa',
    sessionLength: '4–6 min',
    controlHints: [
      { keys: 'Click Warden', action: 'Select Striker, Aegis, or Shifter' },
      { keys: 'Click Highlight', action: 'Move, push into pit, or swap tiles' },
      { keys: '1 / 2 / 3', action: 'Pick a Warden, or an upgrade' },
      { keys: 'Z / Space', action: 'Undo turn / End turn' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <rect x="44" y="14" width="28" height="22" rx="4" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5"/>
      <rect x="76" y="14" width="28" height="22" rx="4" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5"/>
      <rect x="108" y="14" width="28" height="22" rx="4" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-opacity="0.4" stroke-width="1.5"/>
      <rect x="44" y="40" width="28" height="22" rx="4" fill="#38bdf8" fill-opacity="0.14" stroke="#38bdf8" stroke-width="1.6"/>
      <rect x="76" y="40" width="28" height="22" rx="4" fill="#fb7185" fill-opacity="0.16" stroke="#fb7185" stroke-width="1.6"/>
      <rect x="108" y="40" width="28" height="22" rx="4" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5"/>
      <rect x="44" y="66" width="28" height="22" rx="4" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5"/>
      <rect x="76" y="66" width="28" height="22" rx="4" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5"/>
      <rect x="108" y="66" width="28" height="22" rx="4" fill="currentColor" fill-opacity="0.05" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5"/>
      <polygon class="thumb-anim-ball" points="58,44 65,57 51,57" fill="#a78bfa" stroke="#a78bfa" stroke-width="1.6" stroke-linejoin="round"/>
      <polygon class="thumb-anim-pulse" points="90,44 97,51 90,58 83,51" fill="#fb7185" stroke="#fb7185" stroke-width="1.6"/>
      <path class="thumb-anim-dash" d="M68 51 H118" stroke="#fbbf24" stroke-width="2.2" stroke-dasharray="4 3" stroke-linecap="round"/>
    </svg>`,
    load: () => import('../games/tile-tactics/index'),
  },

  // =========================================================================
  // CARD (3)
  // =========================================================================
  {
    id: 'polyhand',
    title: 'PolyHand',
    genre: 'Card',
    tagline: '36-card geometric deckbuilder with shape/color flushes and rule modifiers.',
    controls: 'Click up to 5 cards to form a hand · Play Hand or Discard · Click the deck count to see what is left · Shop between rounds',
    touchControls:
      'Tap up to 5 cards to form a hand · Play Hand or Discard · Tap a modifier to see what it does · Tap the deck count to see what is left',
    rules: [
      'Play up to 5 cards as a hand. Its chips times its mult is added to your round score.',
      'Reach the target before you run out of hands. Discards swap cards you do not want.',
      'Between rounds, buy modifiers that raise your score.',
      'Rounds 4 and 8 are boss rounds with one extra rule. The shop shows which boss comes next.',
    ],
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#a78bfa',
    sessionLength: '5–10 min',
    controlHints: [
      { keys: 'Click Cards', action: 'Select up to 5 cards to score' },
      { keys: 'Play / Discard', action: 'Score selected hand or redraw' },
      { keys: '1–8 / Enter / D', action: 'Select card / Play / Discard' },
      { keys: 'V', action: 'See which cards are left in the deck' },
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
    id: 'grid-duel',
    title: 'Grid Duel',
    genre: 'Card',
    tagline: '3×3 directional card battler with Equal/Plus combo flips across a 5-match Gauntlet.',
    controls: 'Click a card in hand · Hover board cells to preview flips · Click to place',
    touchControls:
      'Tap a card in your hand · Tap an open cell to see the result, again to place it · Higher touching numbers capture cards',
    rules: [
      'Each card has four numbers. When you place one, its numbers meet those of the cards beside it.',
      'A higher number captures the enemy card it touches.',
      'Equal: match the numbers of two or more neighbours to capture them.',
      'Plus: touch two or more neighbours with the same sum to capture them.',
      'Cards captured by Equal or Plus go on to capture others: a Combo. The most cards at the end wins.',
    ],
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#38bdf8',
    sessionLength: '2–4 min',
    controlHints: [
      { keys: 'Click Card / 1–5', action: 'Select card from your hand' },
      { keys: 'Hover Cell', action: 'Preview edge matchups & combo flips' },
      { keys: 'Click Cell', action: 'Place card to capture adjacent foes' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <rect x="46" y="14" width="26" height="22" rx="4" fill="#38bdf8" fill-opacity="0.26" stroke="#38bdf8" stroke-width="1.8"/>
      <rect x="77" y="14" width="26" height="22" rx="4" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.26" stroke-width="1.5"/>
      <rect x="108" y="14" width="26" height="22" rx="4" fill="#fb7185" fill-opacity="0.26" stroke="#fb7185" stroke-width="1.8"/>
      <rect x="46" y="40" width="26" height="22" rx="4" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.26" stroke-width="1.5"/>
      <rect class="thumb-anim-pulse" x="77" y="40" width="26" height="22" rx="4" fill="#38bdf8" fill-opacity="0.34" stroke="#38bdf8" stroke-width="2.2"/>
      <rect x="108" y="40" width="26" height="22" rx="4" fill="#fb7185" fill-opacity="0.26" stroke="#fb7185" stroke-width="1.8"/>
      <rect x="46" y="66" width="26" height="22" rx="4" fill="#38bdf8" fill-opacity="0.22" stroke="#38bdf8" stroke-width="1.8"/>
      <rect x="77" y="66" width="26" height="22" rx="4" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.26" stroke-width="1.5"/>
      <rect x="108" y="66" width="26" height="22" rx="4" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-opacity="0.26" stroke-width="1.5"/>
      <path class="thumb-anim-dash" d="M90 51 H116" stroke="#34d399" stroke-width="2.2" stroke-dasharray="4 3" stroke-linecap="round"/>
    </svg>`,
    load: () => import('../games/grid-duel/index'),
  },
  {
    id: 'pyramid-pulse',
    title: 'Pyramid Pulse',
    genre: 'Card',
    tagline: 'Clear a 28-card geometric pyramid by pairing exposed cards summing to 10.',
    controls: 'Click two exposed cards totaling 10 (or solo 10) · Click Stock to draw · H Hint · Z Undo',
    touchControls:
      'Tap two exposed cards that total 10 · Tap a 10 by itself · Tap the stock to draw',
    scoreLabel: 'Score',
    formatScore: formatInteger,
    accentColor: '#fbbf24',
    sessionLength: '2–5 min',
    controlHints: [
      { keys: 'Click Cards', action: 'Pair exposed cards summing to 10' },
      { keys: 'Solo 10', action: 'Single-click any exposed 10 to clear' },
      { keys: 'Space / D', action: 'Draw from stock' },
      { keys: 'H / Z', action: 'Highlight valid pair / Undo' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <rect x="78" y="12" width="24" height="30" rx="5" fill="#fbbf24" fill-opacity="0.2" stroke="#fbbf24" stroke-width="1.8"/>
      <rect x="62" y="32" width="24" height="30" rx="5" fill="#a78bfa" fill-opacity="0.2" stroke="#a78bfa" stroke-width="1.8"/>
      <rect x="94" y="32" width="24" height="30" rx="5" fill="#38bdf8" fill-opacity="0.2" stroke="#38bdf8" stroke-width="1.8"/>
      <rect class="thumb-anim-card-l" x="46" y="54" width="24" height="30" rx="5" fill="#34d399" fill-opacity="0.28" stroke="#34d399" stroke-width="2"/>
      <rect class="thumb-anim-card-c" x="78" y="54" width="24" height="30" rx="5" fill="#fbbf24" fill-opacity="0.3" stroke="#fbbf24" stroke-width="2"/>
      <rect class="thumb-anim-card-r" x="110" y="54" width="24" height="30" rx="5" fill="#fb7185" fill-opacity="0.28" stroke="#fb7185" stroke-width="2"/>
    </svg>`,
    load: () => import('../games/pyramid-pulse/index'),
  },

  // =========================================================================
  // BOARD (3)
  // =========================================================================
  {
    id: 'chess',
    title: 'Chess',
    genre: 'Board',
    tagline: 'Classic chess against the computer, with five levels from beginner to expert.',
    controls: 'Tap or drag a piece to move · ← → to look back through the game · Z to take back a move',
    touchControls:
      'Tap a piece, then its square, or drag it · Use the arrows to look back through the game · Take Back undoes your move · The flag resigns',
    scoreLabel: 'Opponent',
    formatScore: formatLevel,
    accentColor: '#fbbf24',
    sessionLength: '10–30 min',
    controlHints: [
      { keys: 'Tap / Drag', action: 'Select a piece, then its square' },
      { keys: '← / →', action: 'Step back and forth through the moves' },
      { keys: 'Z', action: 'Take back your move (makes it a practice game)' },
      { keys: 'Tab, arrows, Enter', action: 'Play from the keyboard' },
      { keys: 'R', action: 'New game: pick a level and colour' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <path d="M46 72h22v16H46z M90 72h22v16H90z M68 56h22v16H68z M112 56h22v16h-22z" fill="currentColor" fill-opacity="0.1"/>
      <rect x="46" y="56" width="88" height="32" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5"/>
      <g stroke-width="2.2" stroke-linejoin="round">
        <path class="thumb-anim-pulse" d="M88.5 12h5v5h5v5h-5v7h-5v-7h-5v-5h5z" fill="#fbbf24" fill-opacity="0.4" stroke="#fbbf24"/>
        <path d="M70 36l9-6 7 1.500 5 6 5-6 7-1.500 9 6-8 26H78z M74 70v-4l4-4h26l4 4v4z" fill="#fbbf24" fill-opacity="0.28" stroke="#fbbf24"/>
        <path d="M53 74l4-9h-3l2-3-3-4 3-5h5l3 5-3 4 2 3h-3l4 9z" fill="#38bdf8" fill-opacity="0.28" stroke="#38bdf8"/>
        <path d="M116 74l1-13-3-3v-7h4v3h3v-3h4v3h3v-3h4v7l-3 3 1 13z" fill="#a78bfa" fill-opacity="0.28" stroke="#a78bfa"/>
      </g>
    </svg>`,
    load: () => import('../games/chess/index'),
  },
  {
    id: 'reversi',
    title: 'Reversi',
    genre: 'Board',
    tagline: 'Trap discs to flip them and own the board, with five computer levels.',
    controls: 'Tap a marked square to place a disc · Hover to see what it turns · ← → to look back through the game',
    touchControls:
      'Tap a marked square to see which discs turn, tap it again to place yours · Use the arrows to look back through the game',
    scoreLabel: 'Opponent',
    formatScore: formatLevel,
    accentColor: '#38bdf8',
    sessionLength: '5–10 min',
    controlHints: [
      { keys: 'Tap', action: 'Place a disc on a marked square' },
      { keys: 'Hover', action: 'See which discs a move turns' },
      { keys: '← / →', action: 'Step back and forth through the moves' },
      { keys: 'Tab, arrows, Enter', action: 'Play from the keyboard' },
      { keys: 'R', action: 'New game: level, colour, single or best of three' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <path d="M50 10h80v80H50z M70 10v80 M90 10v80 M110 10v80 M50 30h80 M50 50h80 M50 70h80" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.5"/>
      <circle cx="60" cy="20" r="7" fill="#fb923c" fill-opacity="0.35" stroke="#fb923c" stroke-width="2.2"/>
      <circle cx="80" cy="40" r="7" fill="#fb923c" fill-opacity="0.35" stroke="#fb923c" stroke-width="2.2"/>
      <circle cx="100" cy="40" r="7" fill="#38bdf8" fill-opacity="0.35" stroke="#38bdf8" stroke-width="2.2"/>
      <circle cx="80" cy="60" r="7" fill="#38bdf8" fill-opacity="0.35" stroke="#38bdf8" stroke-width="2.2"/>
      <circle cx="100" cy="60" r="7" fill="#fb923c" fill-opacity="0.35" stroke="#fb923c" stroke-width="2.2"/>
      <circle cx="120" cy="40" r="7" fill="#38bdf8" fill-opacity="0.35" stroke="#38bdf8" stroke-width="2.2"/>
      <circle cx="60" cy="60" r="7" fill="#38bdf8" fill-opacity="0.35" stroke="#38bdf8" stroke-width="2.2"/>
      <circle class="thumb-anim-pulse" cx="120" cy="80" r="7" fill="#fb923c" fill-opacity="0.35" stroke="#fb923c" stroke-width="2.2"/>
    </svg>`,
    load: () => import('../games/reversi/index'),
  },
  {
    id: 'four-drop',
    title: 'Four Drop',
    genre: 'Board',
    tagline: 'Drop discs and line up four before the computer does, with five levels.',
    controls: 'Tap a column to drop a disc · 1–7 also work · ← → to look back',
    touchControls:
      'Tap a column to drop a disc · Slide off the board to cancel · Use the arrows to look back',
    scoreLabel: 'Opponent',
    formatScore: formatLevel,
    accentColor: '#a78bfa',
    sessionLength: '2–5 min',
    controlHints: [
      { keys: 'Tap / 1–7', action: 'Drop a disc into a column' },
      { keys: '← / →', action: 'Step back and forth through the moves' },
      { keys: 'Tab, arrows, Enter', action: 'Play from the keyboard' },
      { keys: 'R', action: 'New game: level, colour, single or best of three' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <rect x="40" y="18" width="100" height="72" rx="8" fill="currentColor" fill-opacity="0.04" stroke="currentColor" stroke-opacity="0.3" stroke-width="1.8"/>
      <circle cx="54" cy="78" r="6.5" fill="#a78bfa" fill-opacity="0.35" stroke="#a78bfa" stroke-width="2.2"/>
      <circle cx="72" cy="78" r="6.5" fill="#fbbf24" fill-opacity="0.35" stroke="#fbbf24" stroke-width="2.2"/>
      <circle cx="90" cy="78" r="6.5" fill="#fbbf24" fill-opacity="0.35" stroke="#fbbf24" stroke-width="2.2"/>
      <circle cx="108" cy="78" r="6.5" fill="#a78bfa" fill-opacity="0.35" stroke="#a78bfa" stroke-width="2.2"/>
      <circle cx="126" cy="78" r="6.5" fill="#fbbf24" fill-opacity="0.35" stroke="#fbbf24" stroke-width="2.2"/>
      <circle cx="72" cy="60" r="6.5" fill="#a78bfa" fill-opacity="0.35" stroke="#a78bfa" stroke-width="2.2"/>
      <circle cx="90" cy="60" r="6.5" fill="#fbbf24" fill-opacity="0.35" stroke="#fbbf24" stroke-width="2.2"/>
      <circle cx="108" cy="60" r="6.5" fill="#a78bfa" fill-opacity="0.35" stroke="#a78bfa" stroke-width="2.2"/>
      <circle cx="90" cy="42" r="6.5" fill="#a78bfa" fill-opacity="0.35" stroke="#a78bfa" stroke-width="2.2"/>
      <circle cx="108" cy="42" r="6.5" fill="#fbbf24" fill-opacity="0.35" stroke="#fbbf24" stroke-width="2.2"/>
      <circle cx="54" cy="60" r="6.5" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.4"/>
      <circle cx="126" cy="60" r="6.5" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.4"/>
      <circle cx="54" cy="42" r="6.5" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.4"/>
      <circle cx="72" cy="42" r="6.5" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.4"/>
      <circle cx="126" cy="42" r="6.5" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.4"/>
      <circle class="thumb-anim-ball" cx="126" cy="9" r="6.5" fill="#fbbf24" fill-opacity="0.35" stroke="#fbbf24" stroke-width="2.2"/>
    </svg>`,
    load: () => import('../games/four-drop/index'),
  },
  // =========================================================================
  // QUIZ (1)
  // =========================================================================
  {
    id: 'flag-guess',
    title: 'Flag Guess',
    genre: 'Quiz',
    tagline: 'Name the flags of 195 countries, from the famous ones to the really tricky ones.',
    controls: 'Tap an answer, or press 1–4 · Three lives · Classic, Reverse and Practice modes',
    touchControls:
      'Tap an answer · Three lives · Classic, Reverse and Practice modes',
    scoreLabel: 'Flags',
    formatScore: formatInteger,
    describeBest: describeFlagBests,
    accentColor: '#34d399',
    sessionLength: '2–10 min',
    controlHints: [
      { keys: 'Tap / 1–4', action: 'Choose an answer' },
      { keys: 'Enter / Space', action: 'Next flag' },
      { keys: 'R', action: 'New game: Classic, Reverse or Practice' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <g stroke-width="2" stroke-linejoin="round">
        <path d="M30 28h16v36H30z" fill="#34d399" fill-opacity="0.4"/>
        <path d="M46 28h16v36H46z" fill="currentColor" fill-opacity="0.08"/>
        <path d="M62 28h16v36H62z" fill="#fb7185" fill-opacity="0.4"/>
        <rect x="30" y="28" width="48" height="36" rx="3" stroke="currentColor" stroke-opacity="0.35"/>
        <path d="M102 28h48v12h-48z" fill="#38bdf8" fill-opacity="0.4"/>
        <path d="M102 40h48v12h-48z" fill="#fbbf24" fill-opacity="0.4"/>
        <path d="M102 52h48v12h-48z" fill="#a78bfa" fill-opacity="0.4"/>
        <rect x="102" y="28" width="48" height="36" rx="3" stroke="currentColor" stroke-opacity="0.35"/>
        <rect x="30" y="74" width="48" height="10" rx="5" stroke="currentColor" stroke-opacity="0.25"/>
        <rect class="thumb-anim-pulse" x="102" y="74" width="48" height="10" rx="5" fill="#34d399" fill-opacity="0.3" stroke="#34d399"/>
      </g>
      <path d="M121 79l4 3 7-6" stroke="#34d399" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M85 41q0-6 5-6t5 5q0 4-5 7v3" stroke="currentColor" stroke-opacity="0.5" stroke-width="2.4" stroke-linecap="round"/>
      <circle cx="90" cy="56" r="1.8" fill="currentColor" fill-opacity="0.5"/>
    </svg>`,
    load: () => import('../games/flag-guess/index'),
  },
  // =========================================================================
  // IDLE (3)
  // =========================================================================
  {
    id: 'node-flow',
    title: 'Node Flow',
    genre: 'Idle',
    tagline: 'Minimalist graph automation factory with amplifiers, splitters, contracts and prestige.',
    controls: 'Select a node to place · Drag or click nodes to wire · Right-click or Eraser to refund',
    touchControls:
      'Pick a node and tap the grid to place it · Drag from node to node to wire them · Eraser gives a full refund',
    rules: [
      'Generators make pulses, Amplifiers multiply them, Sinks collect them.',
      'Contracts ask for a flow with a certain network. Removing nodes refunds everything, so rebuild freely.',
      'Contract pulses can be spent, but do not count towards Prestige.',
    ],
    scoreLabel: 'Flow',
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
    id: 'micro-ledger',
    title: 'Micro Ledger',
    genre: 'Idle',
    tagline: 'Sleek geometric incremental dashboard with live sparklines, tech tree, and prestige.',
    controls: 'Click Core Pulse · Buy Generators (×1/×10/Max) & Research Tech · Prestige for multipliers and shop Seals',
    touchControls:
      'Tap Core Pulse · Buy generators and research · Prestige for multipliers and shop Seals',
    scoreLabel: 'Rate',
    allowBackgroundProgress: true,
    formatScore: formatCompactRate,
    accentColor: '#34d399',
    sessionLength: 'Idle',
    controlHints: [
      { keys: 'Click Core', action: 'Generate manual pulses & ripple' },
      { keys: '×1 / ×10 / Max', action: 'Bulk-buy tiered generators' },
      { keys: 'Research', action: 'Unlock synergy tech (cleared by prestige unless kept by the shop)' },
      { keys: 'Prestige', action: 'Reset ledger for permanent multiplier and Seals' },
      { keys: 'Shop', action: 'Spend Seals on upgrades that outlive resets' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <rect x="18" y="16" width="144" height="68" rx="10" fill="currentColor" fill-opacity="0.03" stroke="currentColor" stroke-opacity="0.22" stroke-width="1.8"/>
      <line x1="28" y1="68" x2="152" y2="68" stroke="currentColor" stroke-opacity="0.14" stroke-width="1.2"/>
      <line x1="28" y1="48" x2="152" y2="48" stroke="currentColor" stroke-opacity="0.14" stroke-width="1.2"/>
      <path d="M30 68 L54 60 L76 63 L102 46 L126 42 L148 26 V68 Z" fill="#34d399" fill-opacity="0.14"/>
      <polyline class="thumb-anim-dash" points="30,68 54,60 76,63 102,46 126,42 148,26" stroke="#34d399" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="14 4"/>
      <circle class="thumb-anim-pulse" cx="148" cy="26" r="5" fill="#34d399" stroke="currentColor" stroke-width="1.5"/>
    </svg>`,
    load: () => import('../games/micro-ledger/index'),
  },
  {
    id: 'orbit-miner',
    title: 'Orbit Miner',
    genre: 'Idle',
    tagline: 'Command autonomous mining drones, catch golden comets, and warp to sectors that each play differently.',
    controls: 'Drones harvest automatically · Click golden comets for bonus crystals · Upgrade in dock',
    touchControls:
      'Drones harvest by themselves · Tap golden comets for bonus crystals · Buy upgrades',
    rules: [
      'Drones mine by themselves, also while you are away (up to 8 hours). A manual pause earns nothing.',
      'When a sector is done, jump: crystals and upgrades start over, the multiplier stays higher.',
      'From sector 2 on, each sector has a twist that changes which upgrade is worth most.',
    ],
    scoreLabel: 'Rate',
    allowBackgroundProgress: true,
    formatScore: formatCompactRate,
    accentColor: '#fb923c',
    sessionLength: 'Idle',
    controlHints: [
      { keys: 'Click Comets', action: 'Intercept golden comets for bonus haul' },
      { keys: 'Upgrade Dock', action: 'Buy drones, laser power, and cargo speed' },
      { keys: 'Sector Jump', action: 'Move on to a richer sector with its own twist' },
      { keys: 'P / Esc', action: 'Pause / Resume' },
    ],
    thumbnailSvg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100" fill="none">
      <circle cx="90" cy="50" r="32" stroke="currentColor" stroke-opacity="0.2" stroke-width="1.5" stroke-dasharray="4 4"/>
      <polygon points="90,37 101,43.5 101,56.5 90,63 79,56.5 79,43.5" fill="#38bdf8" fill-opacity="0.24" stroke="#38bdf8" stroke-width="2"/>
      <g class="thumb-anim-orbit">
        <line x1="122" y1="50" x2="144" y2="34" stroke="#22d3ee" stroke-width="2" stroke-linecap="round"/>
        <polygon points="122,45 127,50 122,55 117,50" fill="#22d3ee"/>
        <polygon points="58,45 63,50 58,55 53,50" fill="#34d399"/>
      </g>
      <polygon class="thumb-anim-pulse" points="146,24 155,31 151,42 139,40 137,29" fill="#fb923c" fill-opacity="0.3" stroke="#fb923c" stroke-width="2" stroke-linejoin="round"/>
      <circle class="thumb-anim-ball" cx="34" cy="28" r="5" fill="#fbbf24" stroke="#fb923c" stroke-width="1.8"/>
    </svg>`,
    load: () => import('../games/orbit-miner/index'),
  },
];

/** The game with its texts in the current language. `genre` stays the English key: show `t(genre)`. */
export function localizeGame(meta: GameMeta): GameMeta {
  const tr = getLang() === 'tr' ? GAMES_TR[meta.id] : undefined;
  if (!tr) return meta;
  return { ...meta, ...tr, controlHints: tr.controlHints.map(([keys, action]) => ({ keys, action })) };
}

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
    return t(n === 1 ? '{n} stroke' : '{n} strokes', { n });
  }
  if (meta.id === 'flag-guess') {
    const n = Math.round(score);
    return t(n === 1 ? '{n} flag' : '{n} flags', { n });
  }
  if (meta.id === 'tile-tactics') {
    const n = Math.round(score);
    return t(n === 1 ? '{n} wave' : '{n} waves', { n });
  }
  return formatGameScore(meta, score);
}
