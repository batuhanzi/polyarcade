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
  /**
   * Base score awarded when this tier is formed by a merge. About 2.5x per tier, so a big shape is worth
   * more than the small merges it is made of. Check __tests__/balance.test.ts after changing it.
   */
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
    mergePoints: 2,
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
    mergePoints: 5,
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
    mergePoints: 15,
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
    mergePoints: 40,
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
    mergePoints: 100,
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
    mergePoints: 250,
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

interface Vec2 {
  x: number;
  y: number;
}

function getTierVertices(tier: TierSpec, r: number): Vec2[] {
  const verts: Vec2[] = [];
  if (tier.sides === 0) return verts;

  if (tier.isStar) {
    const points = tier.sides;
    const outerR = r;
    const innerR = r * 0.48;
    const step = Math.PI / points;
    const startAngle = -Math.PI / 2;
    for (let i = 0; i < points * 2; i++) {
      const rad = i % 2 === 0 ? outerR : innerR;
      const a = startAngle + i * step;
      verts.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
    }
    return verts;
  }

  const startAngle = tier.sides === 4 ? -Math.PI / 4 : -Math.PI / 2;
  const step = (Math.PI * 2) / tier.sides;
  for (let i = 0; i < tier.sides; i++) {
    const a = startAngle + i * step;
    verts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
  }
  return verts;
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

  const verts = getTierVertices(tier, r);
  for (let i = 0; i < verts.length; i++) {
    if (i === 0) ctx.moveTo(verts[i].x, verts[i].y);
    else ctx.lineTo(verts[i].x, verts[i].y);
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
  /** Draw minimal icon without detailed bevel facets */
  compact?: boolean;
}

/**
 * Renders a jewel-like layered faceted polygon/star strictly using ThemePalette tokens.
 * Mode-aware for Dark Slate and Daylight Office contrast.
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

  const isLight = theme.mode === 'light';
  const color = theme.shapes[tier.colorIndex];
  const baseRadius = radiusOverride ?? tier.radius;
  const drawRadius = radiusOverride !== undefined ? baseRadius : baseRadius * tier.visualScale;

  // Mode-aware fill richness: boosted saturation in Daylight Office (0.28..0.38)
  const fillTopAlpha = (isLight ? 0.36 : 0.30) + flashAmount * 0.24;
  const fillBotAlpha = (isLight ? 0.26 : 0.17) + flashAmount * 0.18;
  const strokeWidth = compact ? 1.7 : baseRadius >= 46 ? 2.3 : 2.0;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.rotate(angle);
  if (scaleX !== 1 || scaleY !== 1) {
    ctx.scale(scaleX, scaleY);
  }

  // Subtle collider guide for Star / Triangle so player reads contact bounds effortlessly
  if (!compact && (tier.isStar || tier.sides === 3)) {
    ctx.beginPath();
    ctx.arc(0, 0, baseRadius, 0, Math.PI * 2);
    ctx.strokeStyle = hexToRgba(color, isLight ? 0.2 : 0.14);
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // 1) Jewel body fill with directional translucent depth gradient
  traceTierPath(ctx, tier, drawRadius);
  const bodyGrad = ctx.createLinearGradient(-drawRadius * 0.75, -drawRadius * 0.85, drawRadius * 0.75, drawRadius * 0.85);
  bodyGrad.addColorStop(0, hexToRgba(color, Math.min(0.85, fillTopAlpha)));
  bodyGrad.addColorStop(1, hexToRgba(color, Math.min(0.75, fillBotAlpha)));
  ctx.fillStyle = bodyGrad;
  ctx.fill();

  if (!compact) {
    if (tier.sides === 0) {
      // Tier 0 Dot: faceted concentric jewel orb
      const innerR = drawRadius * 0.58;
      ctx.beginPath();
      ctx.arc(0, 0, innerR, 0, Math.PI * 2);
      ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : hexToRgba(color, 0.22);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(color, isLight ? 0.45 : 0.5);
      ctx.lineWidth = 1.1;
      ctx.stroke();

      // Subtle bevel arc for crisp gem curvature
      ctx.beginPath();
      ctx.arc(0, 0, drawRadius * 0.78, -Math.PI * 0.82, -Math.PI * 0.18);
      ctx.strokeStyle = isLight ? hexToRgba(color, 0.38) : hexToRgba(theme.ink, 0.26);
      ctx.lineWidth = 1.4;
      ctx.lineCap = 'round';
      ctx.stroke();

      // Rotating orientation pip so spin stays clearly legible
      ctx.beginPath();
      ctx.arc(0, -drawRadius * 0.56, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    } else if (tier.isStar) {
      // Tier 7 Star: 10 alternating cut-diamond star facets + inner 5-point jewel core
      const verts = getTierVertices(tier, drawRadius);
      for (let i = 0; i < verts.length; i++) {
        const v1 = verts[i];
        const v2 = verts[(i + 1) % verts.length];
        const isDarkFacet = i % 2 === 1;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(v1.x, v1.y);
        ctx.lineTo(v2.x, v2.y);
        ctx.closePath();
        if (isLight) {
          ctx.fillStyle = isDarkFacet ? 'rgba(15, 23, 42, 0.08)' : hexToRgba(color, 0.14);
        } else {
          ctx.fillStyle = isDarkFacet ? hexToRgba(theme.canvasBg, 0.2) : hexToRgba(theme.ink, 0.1);
        }
        ctx.fill();
      }

      // Inner nested star core
      traceTierPath(ctx, tier, drawRadius * 0.52);
      ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : hexToRgba(color, 0.24);
      ctx.fill();
      ctx.strokeStyle = hexToRgba(color, isLight ? 0.55 : 0.65);
      ctx.lineWidth = 1.25;
      ctx.stroke();

      // Facet ridge lines from center to outer tips
      ctx.beginPath();
      for (let i = 0; i < verts.length; i += 2) {
        ctx.moveTo(0, 0);
        ctx.lineTo(verts[i].x * 0.94, verts[i].y * 0.94);
      }
      ctx.strokeStyle = isLight ? hexToRgba(color, 0.42) : hexToRgba(theme.ink, 0.22);
      ctx.lineWidth = 1.1;
      ctx.stroke();
    } else {
      // Tiers 1..6 Regular Polygons: crown bevel trapezoid facets + recessed inner jewel table
      const innerScale = 0.58;
      const outerVerts = getTierVertices(tier, drawRadius);
      const innerVerts = getTierVertices(tier, drawRadius * innerScale);

      // Draw alternating crown bevel facets between outer and inner rings
      for (let i = 0; i < outerVerts.length; i++) {
        const next = (i + 1) % outerVerts.length;
        ctx.beginPath();
        ctx.moveTo(outerVerts[i].x, outerVerts[i].y);
        ctx.lineTo(outerVerts[next].x, outerVerts[next].y);
        ctx.lineTo(innerVerts[next].x, innerVerts[next].y);
        ctx.lineTo(innerVerts[i].x, innerVerts[i].y);
        ctx.closePath();

        // Shade upper-left facets brighter and lower-right facets deeper
        const isLitHalf = i < Math.ceil(outerVerts.length * 0.5);
        if (isLight) {
          ctx.fillStyle = isLitHalf ? hexToRgba(color, 0.06) : 'rgba(15, 23, 42, 0.08)';
        } else {
          ctx.fillStyle = isLitHalf ? hexToRgba(theme.ink, 0.09) : hexToRgba(theme.canvasBg, 0.22);
        }
        ctx.fill();
      }

      // Crisp bevel ridge lines connecting inner & outer vertices
      ctx.beginPath();
      for (let i = 0; i < outerVerts.length; i++) {
        ctx.moveTo(innerVerts[i].x, innerVerts[i].y);
        ctx.lineTo(outerVerts[i].x, outerVerts[i].y);
      }
      ctx.strokeStyle = isLight ? hexToRgba(color, 0.34) : hexToRgba(theme.ink, 0.16);
      ctx.lineWidth = 0.9;
      ctx.stroke();

      // Inner jewel table polygon (mode-aware darkened inner facet on light mode)
      traceTierPath(ctx, tier, drawRadius * innerScale);
      ctx.fillStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : hexToRgba(color, 0.18);
      ctx.fill();
      ctx.strokeStyle = isLight ? hexToRgba(color, 0.48) : hexToRgba(theme.ink, 0.22);
      ctx.lineWidth = 1.15;
      ctx.stroke();
    }

    // Center jewel core pip
    const pipR = Math.max(2.3, Math.min(5.6, baseRadius * 0.1));
    ctx.beginPath();
    ctx.arc(0, 0, pipR, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }

  // 2) Crisp 2px saturated outer bevel stroke
  traceTierPath(ctx, tier, drawRadius);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = strokeWidth;
  ctx.strokeStyle = color;
  ctx.stroke();

  // Subtle inner rim bevel hairline for jewel precision
  if (!compact && drawRadius >= 20) {
    traceTierPath(ctx, tier, drawRadius - strokeWidth * 0.85);
    ctx.lineWidth = 0.9;
    ctx.strokeStyle = isLight ? 'rgba(15, 23, 42, 0.08)' : hexToRgba(theme.ink, 0.18);
    ctx.stroke();
  }

  // Danger outline pulse when breaching the danger line
  if (dangerAmount > 0.01) {
    traceTierPath(ctx, tier, drawRadius + 2.8);
    ctx.strokeStyle = hexToRgba(theme.danger, Math.min(1, 0.45 + dangerAmount * 0.55));
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Generates a crisp inline vector SVG of a jewel tier polygon for DOM HUD cards.
 * Zero external URLs; uses strictly ThemePalette tokens.
 */
export function renderTierSvg(
  tier: TierSpec,
  theme: ThemePalette,
  sizePx: number,
  detailed = false
): string {
  const isLight = theme.mode === 'light';
  const color = theme.shapes[tier.colorIndex];
  const half = sizePx * 0.5;
  const r = half - 3.5;
  const fillColor = hexToRgba(color, isLight ? 0.32 : 0.24);
  const innerFill = isLight ? 'rgba(15, 23, 42, 0.08)' : hexToRgba(color, 0.22);
  const innerStroke = isLight ? hexToRgba(color, 0.46) : hexToRgba(theme.ink, 0.24);
  const sw = detailed ? 2 : 1.7;

  if (tier.sides === 0) {
    const innerR = (r * 0.56).toFixed(2);
    const pip = detailed
      ? `<circle cx="${half.toFixed(1)}" cy="${(half - r * 0.52).toFixed(1)}" r="1.8" fill="${color}"/>`
      : '';
    return `<svg viewBox="0 0 ${sizePx} ${sizePx}" width="${sizePx}" height="${sizePx}" aria-hidden="true">
      <circle cx="${half}" cy="${half}" r="${r.toFixed(2)}" fill="${fillColor}" stroke="${color}" stroke-width="${sw}"/>
      <circle cx="${half}" cy="${half}" r="${innerR}" fill="${innerFill}" stroke="${innerStroke}" stroke-width="1"/>
      <circle cx="${half}" cy="${half}" r="${(detailed ? 2.6 : 1.7).toFixed(1)}" fill="${color}"/>
      ${pip}
    </svg>`;
  }

  const outerVerts = getTierVertices(tier, r);
  const innerScale = tier.isStar ? 0.5 : 0.56;
  const innerVerts = getTierVertices(tier, r * innerScale);

  const toPoints = (verts: Vec2[]): string =>
    verts.map((v) => `${(half + v.x).toFixed(2)},${(half + v.y).toFixed(2)}`).join(' ');

  let ridges = '';
  if (detailed) {
    const lines: string[] = [];
    if (tier.isStar) {
      for (let i = 0; i < outerVerts.length; i += 2) {
        lines.push(
          `<line x1="${half}" y1="${half}" x2="${(half + outerVerts[i].x * 0.92).toFixed(1)}" y2="${(half + outerVerts[i].y * 0.92).toFixed(1)}" stroke="${innerStroke}" stroke-width="1"/>`
        );
      }
    } else {
      for (let i = 0; i < outerVerts.length; i++) {
        lines.push(
          `<line x1="${(half + innerVerts[i].x).toFixed(1)}" y1="${(half + innerVerts[i].y).toFixed(1)}" x2="${(half + outerVerts[i].x).toFixed(1)}" y2="${(half + outerVerts[i].y).toFixed(1)}" stroke="${innerStroke}" stroke-width="0.9"/>`
        );
      }
    }
    ridges = lines.join('');
  }

  return `<svg viewBox="0 0 ${sizePx} ${sizePx}" width="${sizePx}" height="${sizePx}" aria-hidden="true">
    <polygon points="${toPoints(outerVerts)}" fill="${fillColor}" stroke="${color}" stroke-width="${sw}" stroke-linejoin="round"/>
    ${ridges}
    <polygon points="${toPoints(innerVerts)}" fill="${innerFill}" stroke="${innerStroke}" stroke-width="1" stroke-linejoin="round"/>
    <circle cx="${half}" cy="${half}" r="${(detailed ? 2.5 : 1.5).toFixed(1)}" fill="${color}"/>
  </svg>`;
}
