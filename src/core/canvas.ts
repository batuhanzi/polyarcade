export interface HiDPICanvas {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  dpr: number;
  resize: (width?: number, height?: number) => { width: number; height: number; dpr: number };
  destroy: () => void;
}

export interface DrawLabelOptions {
  color?: string;
  fontSize?: number;
  fontWeight?: string | number;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  mono?: boolean;
  maxWidth?: number;
  alpha?: number;
}

const SYSTEM_SANS =
  "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const SYSTEM_MONO =
  "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace";

export function createHiDPICanvas(container: HTMLElement): HiDPICanvas {
  const canvas = document.createElement('canvas');
  canvas.style.display = 'block';
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Failed to acquire 2D rendering context');
  }

  const handle: HiDPICanvas = {
    canvas,
    ctx,
    width: 1,
    height: 1,
    dpr: 1,
    resize(explicitWidth?: number, explicitHeight?: number) {
      const rect = container.getBoundingClientRect();
      const w = Math.max(1, Math.floor(explicitWidth ?? (rect.width || container.clientWidth || 300)));
      const h = Math.max(1, Math.floor(explicitHeight ?? (rect.height || container.clientHeight || 150)));
      const dpr = Math.min(typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1, 2);

      handle.width = w;
      handle.height = h;
      handle.dpr = dpr;

      canvas.width = Math.max(1, Math.round(w * dpr));
      canvas.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      return { width: w, height: h, dpr };
    },
    destroy() {
      canvas.remove();
    },
  };

  handle.resize();
  return handle;
}

export function getPointerPos(
  canvas: HTMLCanvasElement,
  e: Pick<PointerEvent, 'clientX' | 'clientY'>
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  return {
    x: e.clientX - rect.left,
    y: e.clientY - rect.top,
  };
}

export function drawLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  opts: DrawLabelOptions = {}
): void {
  const {
    color = '#f1f5f9',
    fontSize = 14,
    fontWeight = 600,
    align = 'left',
    baseline = 'alphabetic',
    mono = false,
    maxWidth,
    alpha = 1,
  } = opts;

  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.fillStyle = color;
  ctx.font = `${fontWeight} ${fontSize}px ${mono ? SYSTEM_MONO : SYSTEM_SANS}`;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  if (maxWidth !== undefined) {
    ctx.fillText(text, x, y, maxWidth);
  } else {
    ctx.fillText(text, x, y);
  }
  ctx.restore();
}
