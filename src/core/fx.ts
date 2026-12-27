import { drawLabel } from './canvas';

export type ParticleShape = 'circle' | 'square' | 'triangle';

export interface ParticleBurstOptions {
  speedMin?: number;
  speedMax?: number;
  size?: number;
  life?: number;
  shape?: ParticleShape;
  gravity?: number;
  drag?: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  shape: ParticleShape;
  gravity: number;
  drag: number;
  rot: number;
  vrot: number;
}

export class ParticlePool {
  private readonly items: Particle[] = [];
  private readonly maxItems: number;

  constructor(maxItems = 300) {
    this.maxItems = maxItems;
  }

  get count(): number {
    return this.items.length;
  }

  burst(
    x: number,
    y: number,
    color: string,
    count = 12,
    opts: ParticleBurstOptions = {}
  ): void {
    const {
      speedMin = 60,
      speedMax = 220,
      size = 4,
      life = 0.45,
      shape = 'square',
      gravity = 0,
      drag = 3.5,
    } = opts;

    for (let i = 0; i < count; i++) {
      if (this.items.length >= this.maxItems) {
        this.items.shift();
      }
      const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const speed = speedMin + Math.random() * Math.max(0, speedMax - speedMin);
      const pLife = life * (0.75 + Math.random() * 0.5);
      this.items.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        size: size * (0.7 + Math.random() * 0.6),
        life: pLife,
        maxLife: pLife,
        color,
        shape,
        gravity,
        drag,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 8,
      });
    }
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const p = this.items[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.items.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vx *= damp;
      p.vy = p.vy * damp + p.gravity * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rot += p.vrot * dt;
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.items.length === 0) return;
    ctx.save();
    for (const p of this.items) {
      const t = Math.max(0, p.life / p.maxLife);
      const r = p.size * (0.35 + 0.65 * t);
      ctx.globalAlpha = t;
      ctx.fillStyle = p.color;

      if (p.shape === 'circle') {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        if (p.shape === 'square') {
          ctx.fillRect(-r, -r, r * 2, r * 2);
        } else {
          ctx.beginPath();
          ctx.moveTo(0, -r * 1.2);
          ctx.lineTo(r * 1.1, r);
          ctx.lineTo(-r * 1.1, r);
          ctx.closePath();
          ctx.fill();
        }
        ctx.restore();
      }
    }
    ctx.restore();
  }

  clear(): void {
    this.items.length = 0;
  }
}

export interface FloatingTextOptions {
  size?: number;
  life?: number;
  vy?: number;
  weight?: string | number;
}

interface FloatingTextItem {
  x: number;
  y: number;
  vy: number;
  text: string;
  color: string;
  size: number;
  weight: string | number;
  life: number;
  maxLife: number;
}

export class FloatingTextPool {
  private readonly items: FloatingTextItem[] = [];
  private readonly maxItems: number;

  constructor(maxItems = 60) {
    this.maxItems = maxItems;
  }

  spawn(
    x: number,
    y: number,
    text: string,
    color: string,
    opts: FloatingTextOptions = {}
  ): void {
    if (this.items.length >= this.maxItems) {
      this.items.shift();
    }
    const life = opts.life ?? 0.75;
    this.items.push({
      x,
      y,
      vy: opts.vy ?? -52,
      text,
      color,
      size: opts.size ?? 15,
      weight: opts.weight ?? 700,
      life,
      maxLife: life,
    });
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const item = this.items[i];
      item.life -= dt;
      if (item.life <= 0) {
        this.items.splice(i, 1);
        continue;
      }
      item.y += item.vy * dt;
      item.vy *= Math.exp(-2.2 * dt);
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.items.length === 0) return;
    for (const item of this.items) {
      const t = Math.max(0, item.life / item.maxLife);
      drawLabel(ctx, item.text, item.x, item.y, {
        color: item.color,
        fontSize: item.size,
        fontWeight: item.weight,
        align: 'center',
        baseline: 'middle',
        mono: true,
        alpha: Math.min(1, t * 1.6),
      });
    }
  }

  clear(): void {
    this.items.length = 0;
  }
}

export interface ShockwaveOptions {
  startRadius?: number;
  maxRadius?: number;
  life?: number;
  lineWidth?: number;
}

interface Shockwave {
  x: number;
  y: number;
  startRadius: number;
  maxRadius: number;
  lineWidth: number;
  color: string;
  life: number;
  maxLife: number;
}

export class ShockwavePool {
  private readonly items: Shockwave[] = [];
  private readonly maxItems: number;

  constructor(maxItems = 40) {
    this.maxItems = maxItems;
  }

  spawn(x: number, y: number, color: string, opts: ShockwaveOptions = {}): void {
    if (this.items.length >= this.maxItems) {
      this.items.shift();
    }
    const life = opts.life ?? 0.35;
    this.items.push({
      x,
      y,
      startRadius: opts.startRadius ?? 6,
      maxRadius: opts.maxRadius ?? 56,
      lineWidth: opts.lineWidth ?? 2.5,
      color,
      life,
      maxLife: life,
    });
  }

  update(dt: number): void {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const s = this.items[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.items.splice(i, 1);
      }
    }
  }

  render(ctx: CanvasRenderingContext2D): void {
    if (this.items.length === 0) return;
    ctx.save();
    for (const s of this.items) {
      const progress = 1 - Math.max(0, s.life / s.maxLife);
      const eased = 1 - Math.pow(1 - progress, 3);
      const radius = s.startRadius + (s.maxRadius - s.startRadius) * eased;
      ctx.globalAlpha = Math.max(0, 1 - progress);
      ctx.strokeStyle = s.color;
      ctx.lineWidth = Math.max(0.75, s.lineWidth * (1 - progress * 0.6));
      ctx.beginPath();
      ctx.arc(s.x, s.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  clear(): void {
    this.items.length = 0;
  }
}

export class ScreenShake {
  private intensity = 0;
  private duration = 0;
  private remaining = 0;
  offsetX = 0;
  offsetY = 0;

  trigger(intensity: number, duration = 0.16): void {
    if (intensity >= this.intensity || this.remaining <= 0) {
      this.intensity = intensity;
      this.duration = Math.max(0.01, duration);
      this.remaining = this.duration;
    }
  }

  update(dt: number): void {
    if (this.remaining <= 0) {
      this.offsetX = 0;
      this.offsetY = 0;
      this.intensity = 0;
      return;
    }
    this.remaining = Math.max(0, this.remaining - dt);
    const mag = this.intensity * (this.remaining / this.duration);
    this.offsetX = (Math.random() * 2 - 1) * mag;
    this.offsetY = (Math.random() * 2 - 1) * mag;
  }

  apply(ctx: CanvasRenderingContext2D): void {
    if (this.offsetX !== 0 || this.offsetY !== 0) {
      ctx.translate(this.offsetX, this.offsetY);
    }
  }

  clear(): void {
    this.intensity = 0;
    this.duration = 0;
    this.remaining = 0;
    this.offsetX = 0;
    this.offsetY = 0;
  }
}

export class HitStop {
  private remaining = 0;

  trigger(seconds: number): void {
    this.remaining = Math.max(this.remaining, seconds);
  }

  consume(dt: number): number {
    if (this.remaining <= 0) return dt;
    if (dt <= this.remaining) {
      this.remaining -= dt;
      return 0;
    }
    const leftover = dt - this.remaining;
    this.remaining = 0;
    return leftover;
  }

  isActive(): boolean {
    return this.remaining > 0;
  }

  clear(): void {
    this.remaining = 0;
  }
}

export class FxSystem {
  readonly particles = new ParticlePool();
  readonly texts = new FloatingTextPool();
  readonly shockwaves = new ShockwavePool();
  readonly shake = new ScreenShake();
  readonly hitStop = new HitStop();

  burst(x: number, y: number, color: string, count = 12, opts?: ParticleBurstOptions): void {
    this.particles.burst(x, y, color, count, opts);
  }

  floatText(x: number, y: number, text: string, color: string, opts?: FloatingTextOptions): void {
    this.texts.spawn(x, y, text, color, opts);
  }

  shockwave(x: number, y: number, color: string, opts?: ShockwaveOptions): void {
    this.shockwaves.spawn(x, y, color, opts);
  }

  shakeScreen(intensity: number, duration?: number): void {
    this.shake.trigger(intensity, duration);
  }

  freeze(seconds: number): void {
    this.hitStop.trigger(seconds);
  }

  /** Updates FX and returns remaining simulation dt after HitStop freeze. */
  update(dt: number): number {
    this.shake.update(dt);
    this.shockwaves.update(dt);
    this.particles.update(dt);
    this.texts.update(dt);
    return this.hitStop.consume(dt);
  }

  render(ctx: CanvasRenderingContext2D): void {
    this.shockwaves.render(ctx);
    this.particles.render(ctx);
    this.texts.render(ctx);
  }

  clear(): void {
    this.particles.clear();
    this.texts.clear();
    this.shockwaves.clear();
    this.shake.clear();
    this.hitStop.clear();
  }
}
