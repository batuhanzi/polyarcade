import type { Text } from './tr';

export type GravityDir = 1 | -1;
export type SpikeDir = 'up' | 'down' | 'left' | 'right';

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface SpikeStrip extends Rect {
  readonly dir: SpikeDir;
}

export interface FlipOrb {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface LaserBarrier {
  readonly id: string;
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
  readonly moveAxis: 'x' | 'y' | 'none';
  readonly amplitude: number;
  readonly speed: number;
  readonly phase: number;
  /** Optional pulsing cycle (seconds). Omit for always-on laser. */
  readonly period?: number;
  /** Fraction of period the laser is lethal (0..1). */
  readonly dutyCycle?: number;
}

export interface BoostZone extends Rect {
  readonly vx: number;
  readonly vy: number;
}

export interface CheckpointDef {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly gDir: GravityDir;
}

export interface PortalDef {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface ChamberDef {
  readonly id: number;
  readonly name: Text;
  readonly subtitle: Text;
  readonly spawn: { readonly x: number; readonly y: number; readonly gDir: GravityDir };
  readonly exit: PortalDef;
  readonly platforms: readonly Rect[];
  readonly spikes: readonly SpikeStrip[];
  readonly orbs: readonly FlipOrb[];
  readonly lasers: readonly LaserBarrier[];
  readonly boosts: readonly BoostZone[];
  readonly checkpoints: readonly CheckpointDef[];
}

export const WORLD_W = 960;
export const WORLD_H = 540;
export const WALL_T = 32;
export const FLOOR_T = 40;
export const PLAY_LEFT = WALL_T;
export const PLAY_RIGHT = WORLD_W - WALL_T;
export const PLAY_TOP = FLOOR_T;
export const PLAY_BOTTOM = WORLD_H - FLOOR_T;

const OUTER_FRAME: readonly Rect[] = [
  { x: 0, y: 0, w: WORLD_W, h: FLOOR_T }, // Ceiling
  { x: 0, y: PLAY_BOTTOM, w: WORLD_W, h: FLOOR_T }, // Floor
  { x: 0, y: FLOOR_T, w: WALL_T, h: PLAY_BOTTOM - PLAY_TOP }, // Left wall
  { x: PLAY_RIGHT, y: FLOOR_T, w: WALL_T, h: PLAY_BOTTOM - PLAY_TOP }, // Right wall
];

function withFrame(platforms: readonly Rect[]): readonly Rect[] {
  return [...OUTER_FRAME, ...platforms];
}

/**
 * 12 handcrafted single-screen precision gravity-inversion chambers.
 * Playable interior: x in [32, 928], y in [40, 500].
 * Player size: 24x24 (floor spawn y = 476, ceiling spawn y = 40).
 */
export const CHAMBERS: readonly ChamberDef[] = [
  // =========================================================================
  // 01: Safe 3-second tutorial — ZERO lethal spikes or lasers
  // =========================================================================
  {
    id: 1,
    name: 'First Inversion',
    subtitle: 'Flip gravity to clear the monoliths',
    spawn: { x: 84, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 862, y: PLAY_BOTTOM - 34, r: 24 },
    platforms: withFrame([
      { x: 340, y: 310, w: 72, h: 190 }, // Floor monolith -> flip up
      { x: 590, y: 40, w: 72, h: 190 }, // Ceiling monolith -> flip down
    ]),
    spikes: [],
    orbs: [],
    lasers: [],
    boosts: [],
    checkpoints: [],
  },

  // =========================================================================
  // 02: Floor & Ceiling Spikes — alternating rhythm
  // =========================================================================
  {
    id: 2,
    name: 'Polar Rhythm',
    subtitle: 'Weave between floor and ceiling spikes',
    spawn: { x: 76, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 866, y: PLAY_TOP + 34, r: 24 },
    platforms: withFrame([
      { x: 430, y: 248, w: 100, h: 24 }, // Optional mid-room rest platform
    ]),
    spikes: [
      { x: 210, y: PLAY_BOTTOM - 20, w: 180, h: 20, dir: 'up' },
      { x: 420, y: PLAY_TOP, w: 170, h: 20, dir: 'down' },
      { x: 620, y: PLAY_BOTTOM - 20, w: 190, h: 20, dir: 'up' },
    ],
    orbs: [],
    lasers: [],
    boosts: [],
    checkpoints: [],
  },

  // =========================================================================
  // 03: The Columns — S-curve precision corridors
  // =========================================================================
  {
    id: 3,
    name: 'Monolith Alley',
    subtitle: 'Thread the alternating stone gates',
    spawn: { x: 72, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 868, y: PLAY_BOTTOM - 34, r: 24 },
    platforms: withFrame([
      { x: 220, y: 210, w: 48, h: 290 },
      { x: 456, y: 40, w: 48, h: 290 },
      { x: 692, y: 210, w: 48, h: 290 },
    ]),
    spikes: [
      { x: 268, y: PLAY_TOP, w: 110, h: 18, dir: 'down' },
      { x: 320, y: PLAY_BOTTOM - 18, w: 130, h: 18, dir: 'up' },
      { x: 504, y: PLAY_BOTTOM - 18, w: 120, h: 18, dir: 'up' },
      { x: 552, y: PLAY_TOP, w: 120, h: 18, dir: 'down' },
    ],
    orbs: [],
    lasers: [],
    boosts: [],
    checkpoints: [],
  },

  // =========================================================================
  // 04: Mid-Air Flip Orbs
  // =========================================================================
  {
    id: 4,
    name: 'Orbital Switch',
    subtitle: 'Press Flip inside glowing orbs mid-air',
    spawn: { x: 76, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 866, y: PLAY_TOP + 34, r: 24 },
    platforms: withFrame([
      { x: 430, y: 265, w: 100, h: 24 }, // Center island
    ]),
    spikes: [
      { x: 180, y: PLAY_BOTTOM - 20, w: 230, h: 20, dir: 'up' },
      { x: 180, y: PLAY_TOP, w: 230, h: 20, dir: 'down' },
      { x: 550, y: PLAY_BOTTOM - 20, w: 240, h: 20, dir: 'up' },
      { x: 550, y: PLAY_TOP, w: 160, h: 20, dir: 'down' },
    ],
    orbs: [
      { id: 'c4-orb-1', x: 300, y: 210, r: 20 },
      { id: 'c4-orb-2', x: 650, y: 210, r: 20 },
    ],
    lasers: [],
    boosts: [],
    checkpoints: [],
  },

  // =========================================================================
  // 05: Checkpoint Spire — two-tier vertical climb
  // =========================================================================
  {
    id: 5,
    name: 'Twin Terrace',
    subtitle: 'Touch the beacon to lock your checkpoint',
    spawn: { x: 76, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 86, y: PLAY_TOP + 34, r: 24 },
    platforms: withFrame([
      { x: 32, y: 256, w: 690, h: 24 }, // Mid divider floor/ceiling
      { x: 320, y: 390, w: 96, h: 20 },
      { x: 510, y: 140, w: 96, h: 20 },
    ]),
    spikes: [
      { x: 240, y: PLAY_BOTTOM - 18, w: 260, h: 18, dir: 'up' },
      { x: 560, y: 280, w: 150, h: 18, dir: 'down' },
      { x: 440, y: PLAY_TOP, w: 200, h: 18, dir: 'down' },
      { x: 210, y: 238, w: 210, h: 18, dir: 'up' },
    ],
    orbs: [
      { id: 'c5-orb-1', x: 830, y: 268, r: 20 },
    ],
    lasers: [],
    boosts: [],
    checkpoints: [
      { id: 'c5-cp-1', x: 660, y: 232, gDir: 1 },
    ],
  },

  // =========================================================================
  // 06: Moving Laser Barriers
  // =========================================================================
  {
    id: 6,
    name: 'Laser Sweep',
    subtitle: 'Time your inversions past moving beams',
    spawn: { x: 76, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 866, y: PLAY_BOTTOM - 34, r: 24 },
    platforms: withFrame([
      { x: 300, y: 260, w: 92, h: 22 },
      { x: 568, y: 260, w: 92, h: 22 },
    ]),
    spikes: [
      { x: 392, y: PLAY_BOTTOM - 18, w: 176, h: 18, dir: 'up' },
      { x: 392, y: PLAY_TOP, w: 176, h: 18, dir: 'down' },
    ],
    orbs: [],
    lasers: [
      {
        id: 'c6-las-1',
        x1: 245,
        y1: PLAY_TOP + 6,
        x2: 245,
        y2: 240,
        moveAxis: 'y',
        amplitude: 95,
        speed: 2.1,
        phase: 0,
      },
      {
        id: 'c6-las-2',
        x1: 480,
        y1: 110,
        x2: 480,
        y2: 235,
        moveAxis: 'y',
        amplitude: 115,
        speed: 2.3,
        phase: Math.PI,
      },
      {
        id: 'c6-las-3',
        x1: 715,
        y1: PLAY_TOP + 6,
        x2: 715,
        y2: 240,
        moveAxis: 'y',
        amplitude: 95,
        speed: 2.1,
        phase: Math.PI * 0.5,
      },
    ],
    boosts: [],
    checkpoints: [],
  },

  // =========================================================================
  // 07: Boost Zones — high-speed slipstream
  // =========================================================================
  {
    id: 7,
    name: 'Slipstream',
    subtitle: 'Ride accelerator currents across the abyss',
    spawn: { x: 76, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 868, y: PLAY_BOTTOM - 34, r: 24 },
    platforms: withFrame([
      { x: 420, y: 258, w: 120, h: 22 },
    ]),
    spikes: [
      { x: 185, y: PLAY_BOTTOM - 20, w: 220, h: 20, dir: 'up' },
      { x: 555, y: PLAY_BOTTOM - 20, w: 235, h: 20, dir: 'up' },
      { x: 380, y: PLAY_TOP, w: 210, h: 20, dir: 'down' },
    ],
    orbs: [
      { id: 'c7-orb-1', x: 675, y: 230, r: 20 },
    ],
    lasers: [],
    boosts: [
      { x: 145, y: PLAY_TOP + 10, w: 210, h: 68, vx: 520, vy: 0 },
      { x: 430, y: 184, w: 150, h: 68, vx: 540, vy: 0 },
    ],
    checkpoints: [
      { id: 'c7-cp-1', x: 468, y: 234, gDir: 1 },
    ],
  },

  // =========================================================================
  // 08: Pendulum Hall — horizontal & vertical beams + checkpoint
  // =========================================================================
  {
    id: 8,
    name: 'Pendulum Hall',
    subtitle: 'Navigate patrolling barriers and narrow pads',
    spawn: { x: 74, y: PLAY_TOP, gDir: -1 },
    exit: { x: 866, y: PLAY_TOP + 34, r: 24 },
    platforms: withFrame([
      { x: 190, y: 220, w: 42, h: 280 },
      { x: 448, y: 290, w: 88, h: 22 },
      { x: 728, y: 220, w: 42, h: 280 },
    ]),
    spikes: [
      { x: 232, y: PLAY_TOP, w: 150, h: 18, dir: 'down' },
      { x: 232, y: PLAY_BOTTOM - 18, w: 180, h: 18, dir: 'up' },
      { x: 550, y: PLAY_BOTTOM - 18, w: 178, h: 18, dir: 'up' },
      { x: 575, y: PLAY_TOP, w: 150, h: 18, dir: 'down' },
    ],
    orbs: [
      { id: 'c8-orb-1', x: 318, y: 256, r: 20 },
      { id: 'c8-orb-2', x: 636, y: 256, r: 20 },
    ],
    lasers: [
      {
        id: 'c8-las-1',
        x1: 380,
        y1: 115,
        x2: 590,
        y2: 115,
        moveAxis: 'y',
        amplitude: 56,
        speed: 2.2,
        phase: 0,
      },
    ],
    boosts: [],
    checkpoints: [
      { id: 'c8-cp-1', x: 480, y: 266, gDir: 1 },
    ],
  },

  // =========================================================================
  // 09: Double Helix — chained mid-air orb flight
  // =========================================================================
  {
    id: 9,
    name: 'Double Helix',
    subtitle: 'Chain mid-air flips across the central chasm',
    spawn: { x: 74, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 866, y: PLAY_BOTTOM - 34, r: 24 },
    platforms: withFrame([
      { x: 446, y: 256, w: 72, h: 24 },
    ]),
    spikes: [
      { x: 160, y: PLAY_BOTTOM - 20, w: 636, h: 20, dir: 'up' },
      { x: 160, y: PLAY_TOP, w: 636, h: 20, dir: 'down' },
    ],
    orbs: [
      { id: 'c9-orb-1', x: 255, y: 215, r: 21 },
      { id: 'c9-orb-2', x: 365, y: 315, r: 21 },
      { id: 'c9-orb-3', x: 595, y: 205, r: 21 },
      { id: 'c9-orb-4', x: 715, y: 315, r: 21 },
    ],
    lasers: [],
    boosts: [],
    checkpoints: [
      { id: 'c9-cp-1', x: 470, y: 232, gDir: 1 },
    ],
  },

  // =========================================================================
  // 10: Pulse Corridor — timed pulsing laser gates + boost sprint
  // =========================================================================
  {
    id: 10,
    name: 'Pulse Corridor',
    subtitle: 'Dash through cycling laser gates on the beat',
    spawn: { x: 74, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 868, y: PLAY_TOP + 34, r: 24 },
    platforms: withFrame([
      { x: 260, y: 258, w: 120, h: 22 },
      { x: 580, y: 258, w: 120, h: 22 },
    ]),
    spikes: [
      { x: 170, y: PLAY_TOP, w: 220, h: 18, dir: 'down' },
      { x: 410, y: PLAY_BOTTOM - 18, w: 170, h: 18, dir: 'up' },
      { x: 610, y: PLAY_BOTTOM - 18, w: 210, h: 18, dir: 'up' },
    ],
    orbs: [
      { id: 'c10-orb-1', x: 480, y: 180, r: 20 },
    ],
    lasers: [
      {
        id: 'c10-las-1',
        x1: 320,
        y1: 280,
        x2: 320,
        y2: PLAY_BOTTOM - 4,
        moveAxis: 'none',
        amplitude: 0,
        speed: 0,
        phase: 0,
        period: 2.2,
        dutyCycle: 0.45,
      },
      {
        id: 'c10-las-2',
        x1: 640,
        y1: PLAY_TOP + 4,
        x2: 640,
        y2: 254,
        moveAxis: 'none',
        amplitude: 0,
        speed: 0,
        phase: 1.1,
        period: 2.2,
        dutyCycle: 0.45,
      },
      {
        id: 'c10-las-3',
        x1: 770,
        y1: PLAY_TOP + 4,
        x2: 770,
        y2: 254,
        moveAxis: 'none',
        amplitude: 0,
        speed: 0,
        phase: 0,
        period: 2.2,
        dutyCycle: 0.45,
      },
    ],
    boosts: [
      { x: 150, y: PLAY_BOTTOM - 86, w: 150, h: 64, vx: 480, vy: 0 },
      { x: 585, y: 184, w: 115, h: 64, vx: 500, vy: 0 },
    ],
    checkpoints: [
      { id: 'c10-cp-1', x: 308, y: 234, gDir: 1 },
    ],
  },

  // =========================================================================
  // 11: The Gauntlet — multi-tier precision showcase
  // =========================================================================
  {
    id: 11,
    name: 'Flux Gauntlet',
    subtitle: 'Combine boost, orbs, and beam timing',
    spawn: { x: 74, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 868, y: PLAY_BOTTOM - 34, r: 24 },
    platforms: withFrame([
      { x: 205, y: 315, w: 34, h: 185 },
      { x: 420, y: 256, w: 108, h: 22 },
      { x: 710, y: 40, w: 34, h: 195 },
    ]),
    spikes: [
      { x: 239, y: PLAY_BOTTOM - 18, w: 200, h: 18, dir: 'up' },
      { x: 239, y: PLAY_TOP, w: 170, h: 18, dir: 'down' },
      { x: 528, y: PLAY_TOP, w: 182, h: 18, dir: 'down' },
      { x: 528, y: PLAY_BOTTOM - 18, w: 210, h: 18, dir: 'up' },
    ],
    orbs: [
      { id: 'c11-orb-1', x: 328, y: 208, r: 20 },
      { id: 'c11-orb-2', x: 618, y: 310, r: 20 },
    ],
    lasers: [
      {
        id: 'c11-las-1',
        x1: 560,
        y1: 95,
        x2: 560,
        y2: 245,
        moveAxis: 'y',
        amplitude: 58,
        speed: 2.5,
        phase: 0,
      },
      {
        id: 'c11-las-2',
        x1: 785,
        y1: 230,
        x2: 785,
        y2: 390,
        moveAxis: 'y',
        amplitude: 85,
        speed: 2.4,
        phase: Math.PI,
      },
    ],
    boosts: [
      { x: 96, y: 120, w: 130, h: 68, vx: 510, vy: 0 },
    ],
    checkpoints: [
      { id: 'c11-cp-1', x: 462, y: 232, gDir: 1 },
    ],
  },

  // =========================================================================
  // 12: Apex Finale — grand finale combining all mechanics
  // =========================================================================
  {
    id: 12,
    name: 'Apex Singularity',
    subtitle: 'Final chamber — cross the portal to lock your time',
    spawn: { x: 74, y: PLAY_BOTTOM - 24, gDir: 1 },
    exit: { x: 868, y: PLAY_TOP + 34, r: 25 },
    platforms: withFrame([
      { x: 180, y: 340, w: 32, h: 160 },
      { x: 432, y: 254, w: 96, h: 22 },
      { x: 706, y: 280, w: 32, h: 220 },
    ]),
    spikes: [
      { x: 212, y: PLAY_BOTTOM - 20, w: 230, h: 20, dir: 'up' },
      { x: 212, y: PLAY_TOP, w: 200, h: 20, dir: 'down' },
      { x: 528, y: PLAY_BOTTOM - 20, w: 178, h: 20, dir: 'up' },
      { x: 528, y: PLAY_TOP, w: 210, h: 20, dir: 'down' },
      { x: 738, y: PLAY_BOTTOM - 20, w: 150, h: 20, dir: 'up' },
    ],
    orbs: [
      { id: 'c12-orb-1', x: 315, y: 212, r: 21 },
      { id: 'c12-orb-2', x: 618, y: 212, r: 21 },
      { id: 'c12-orb-3', x: 792, y: 235, r: 21 },
    ],
    lasers: [
      {
        id: 'c12-las-1',
        x1: 382,
        y1: 90,
        x2: 382,
        y2: 225,
        moveAxis: 'y',
        amplitude: 60,
        speed: 2.5,
        phase: 0,
      },
      {
        id: 'c12-las-2',
        x1: 668,
        y1: 110,
        x2: 668,
        y2: 260,
        moveAxis: 'none',
        amplitude: 0,
        speed: 0,
        phase: 0.6,
        period: 2.0,
        dutyCycle: 0.42,
      },
    ],
    boosts: [
      { x: 102, y: 120, w: 125, h: 66, vx: 500, vy: 0 },
      { x: 436, y: 178, w: 104, h: 66, vx: 520, vy: 0 },
    ],
    checkpoints: [
      { id: 'c12-cp-1', x: 468, y: 230, gDir: 1 },
    ],
  },
];
