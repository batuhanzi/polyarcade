import type { ParticleShape } from '../../core/fx';
import type { ThemePalette } from '../../core/types';

export interface TierSpec {
  readonly index: number;
  readonly name: string;
  readonly shortName: string;
  /** Number of polygon sides (0 = circle, 5 with isStar = 5-pointed star) */
  readonly sides: number;
  readonly isStar: boolean;
  /** Physics collider circle radius in logical world units */
  readonly radius: number;
  /** Visual radius multiplier so regular polygons fill their collider naturally */
  readonly visualScale: number;
  /** Base score awarded when this tier is formed by a merge */
  readonly mergePoints: number;
  readonly colorIndex: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
  readonly particleShape: ParticleShape;
}

export const TIERS: readonly TierSpec[] = [
  {
    index: 0,
    name: 'Dot',
    shortName: 'Dot',
    sides: 0,
    isStar: false,
    radius: 16,
    visualScale: 1.0,
    mergePoints: 0,
    colorIndex: 0,
    particleShape: 'circle',
  },
  {
    index: 1,
    name: 'Triangle',
    shortName: 'Tri',
    sides: 3,
    isStar: false,
    radius: 22,
    visualScale: 1.18,
    mergePoints: 10,
    colorIndex: 1,
    particleShape: 'triangle',
  },
  {
    index: 2,
    name: 'Square',
    shortName: 'Sqr',
    sides: 4,
    isStar: false,
    radius: 29,
    visualScale: 1.12,
    mergePoints: 25,
    colorIndex: 2,
    particleShape: 'square',
  },
  {
    index: 3,
    name: 'Pentagon',
    shortName: 'Pent',
    sides: 5,
    isStar: false,
    radius: 37,
    visualScale: 1.08,
    mergePoints: 50,
    colorIndex: 3,
    particleShape: 'triangle',
  },
  {
    index: 4,
    name: 'Hexagon',
    shortName: 'Hex',
    sides: 6,
    isStar: false,
    radius: 46,
    visualScale: 1.05,
    mergePoints: 100,
    colorIndex: 4,
    particleShape: 'square',
  },
  {
    index: 5,
    name: 'Heptagon',
    shortName: 'Hept',
    sides: 7,
    isStar: false,
    radius: 56,
    visualScale: 1.04,
    mergePoints: 180,
    colorIndex: 5,
    particleShape: 'circle',
  },
  {
    index: 6,
    name: 'Octagon',
    shortName: 'Oct',
    sides: 8,
    isStar: false,
    radius: 68,
    visualScale: 1.03,
    mergePoints: 320,
    colorIndex: 6,
    particleShape: 'square',
  },
  {
    index: 7,
    name: 'Star',
    shortName: 'Star',
    sides: 5,
    isStar: true,
    radius: 82,
    visualScale: 1.08,
    mergePoints: 600,
    colorIndex: 7,
    particleShape: 'triangle',
  },
] as const;

export const MAX_TIER_INDEX = TIERS.length - 1;
export const SPAWN_MAX_TIER = 3;
export const SUPERNOVA_BONUS_POINTS = 1500;

/** Weighted spawn distribution for tiers 0..3 (Dot, Triangle, Square, Pentagon) */
const SPAWN_WEIGHTS: readonly number[] = [0.34, 0.30, 0.22, 0.14];

export function isValidTier(tier: number): boolean {
  return Number.isInteger(tier) && tier >= 0 && tier <= MAX_TIER_INDEX;
}

export function getTier(tier: number): TierSpec {
  const clamped = Math.max(0, Math.min(MAX_TIER_INDEX, Math.floor(tier)));
  return TIERS[clamped];
}

export function pickRandomSpawnTier(rng: () => number = Math.random): number {
  const r = Math.max(0, Math.min(0.999999, rng()));
  let cumulative = 0;
  for (let i = 0; i <= SPAWN_MAX_TIER; i++) {
    cumulative += SPAWN_WEIGHTS[i];
    if (r < cumulative) return i;
  }
  return SPAWN_MAX_TIER;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

/**
 * Traces the centered geometric outline of a tier at radius `r`.
 * Uses crisp vector vertices with apex pointing upward at angle 0.
 */
export function traceTierPath(
  ctx: CanvasRenderingContext2D,
  tier: TierSpec,
  r: number
): void {
  ctx.beginPath();
  if (tier.sides === 0) {
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    return;
  }

  if (tier.isStar) {
    const points = tier.sides;
    const outerR = r;
    const innerR = r * 0.48;
    const step = Math.PI / points;
    const startAngle = -Math.PI / 2;
    for (let i = 0; i < points * 2; i++) {
      const rad = i % 2 === 0 ? outerR : innerR;
      const a = startAngle + i * step;
      const px = Math.cos(a) * rad;
      const py = Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    return;
  }

  // Regular convex polygon; squares rotated 45 deg so edges align naturally
  const startAngle = tier.sides === 4 ? -Math.PI / 4 : -Math.PI / 2;
  const step = (Math.PI * 2) / tier.sides;
  for (let i = 0; i < tier.sides; i++) {
    const a = startAngle + i * step;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

export interface DrawTierOptions {
  scaleX?: number;
  scaleY?: number;
  alpha?: number;
  /** Optional override radius (used for compact preview/legend icons) */
  radiusOverride?: number;
  /** Highlight stroke in danger color when shape breaches the danger line */
  dangerAmount?: number;
  /** Subtle flash ring on freshly merged shapes (0..1) */
  flashAmount?: number;
  /** Draw minimal icon without inner geometric facets */
  compact?: boolean;
}

/**
 * Renders a crisp vector geometric polygon/star strictly using ThemePalette tokens.
 * Zero hardcoded #fff/#000, zero shadowBlur, zero 'lighter' compositing.
 */
export function drawTierShape(
  ctx: CanvasRenderingContext2D,
  tier: TierSpec,
  x: number,
  y: number,
  angle: number,
  theme: ThemePalette,
  opts: DrawTierOptions = {}
): void {
  const {
    scaleX = 1,
    scaleY = 1,
    alpha = 1,
    radiusOverride,
    dangerAmount = 0,
    flashAmount = 0,
    compact = false,
  } = opts;

  const color = theme.shapes[tier.colorIndex];
  const baseRadius = radiusOverride ?? tier.radius;
  const drawRadius = radiusOverride !== undefined ? baseRadius : baseRadius * tier.visualScale;

  const fillAlpha = theme.mode === 'dark' ? 0.24 : 0.16;
  const innerFillAlpha = theme.mode === 'dark' ? 0.16 : 0.12;
  const strokeWidth = compact ? 1.6 : baseRadius >= 46 ? 2.4 : 2.0;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (scaleX !== 1 || scaleY !== 1) {
    ctx.scale(scaleX, scaleY);
  }

  // Outer subtle collider guide for Star / Triangle so player reads contact bounds effortlessly
  if (!compact && (tier.isStar || tier.sides === 3)) {
    ctx.beginPath();
    ctx.arc(0, 0, baseRadius, 0, Math.PI * 2);
    ctx.strokeStyle = hexToRgba(color, theme.mode === 'dark' ? 0.14 : 0.16);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Base translucent geometric fill + crisp stroke
  traceTierPath(ctx, tier, drawRadius);
  ctx.fillStyle = hexToRgba(color, fillAlpha + flashAmount * 0.28);
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = strokeWidth;
  ctx.strokeStyle = color;
  ctx.stroke();

  if (!compact) {
    // Inner nested geometric facet for tactile depth & clear rotation cue
    const innerScale = tier.isStar ? 0.48 : 0.56;
    traceTierPath(ctx, tier, drawRadius * innerScale);
    ctx.fillStyle = hexToRgba(color, innerFillAlpha);
    ctx.fill();
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = hexToRgba(color, theme.mode === 'dark' ? 0.42 : 0.35);
    ctx.stroke();

    // Center accent pip & subtle orientation notch
    const pipR = Math.max(2.2, Math.min(5.5, baseRadius * 0.1));
    ctx.beginPath();
    ctx.arc(0, 0, pipR, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();

    // Small vertex orientation mark on Dot so rolling spin is visible
    if (tier.sides === 0) {
      ctx.beginPath();
      ctx.arc(0, -drawRadius * 0.55, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = hexToRgba(color, 0.85);
      ctx.fill();
    } else if (tier.isStar) {
      // Inner 5-spoke radial lines on the Star tier for royal geometric polish
      ctx.beginPath();
      const step = (Math.PI * 2) / 5;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + i * step;
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * drawRadius * 0.92, Math.sin(a) * drawRadius * 0.92);
      }
      ctx.strokeStyle = hexToRgba(color, theme.mode === 'dark' ? 0.32 : 0.28);
      ctx.lineWidth = 1.25;
      ctx.stroke();
    }
  }

  // Danger outline pulse when breaching the danger line
  if (dangerAmount > 0.01) {
    traceTierPath(ctx, tier, drawRadius + 2.5);
    ctx.strokeStyle = hexToRgba(theme.danger, Math.min(1, 0.45 + dangerAmount * 0.55));
    ctx.lineWidth = 2.4;
    ctx.stroke();
  }

  ctx.restore();
}
