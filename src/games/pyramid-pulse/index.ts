import { createHiDPICanvas, drawLabel } from '../../core/canvas';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';

export function createGame(ctx: GameContext): GameInstance {
  const surface = createHiDPICanvas(ctx.container);
  let theme: ThemePalette = ctx.getTheme();

  const render = (): void => {
    const { ctx: c, width, height } = surface;
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, width, height);
    drawLabel(c, 'Pyramid Pulse — Ready for Phase 1', width / 2, height / 2, {
      color: theme.inkMuted,
      fontSize: 16,
      align: 'center',
      baseline: 'middle',
    });
  };

  render();

  return {
    pause() {},
    resume() {},
    restart() {
      render();
    },
    resize(w, h) {
      surface.resize(w, h);
      render();
    },
    onThemeChange(next) {
      theme = next;
      render();
    },
    destroy() {
      surface.destroy();
    },
  };
}
