/**
 * One finger while a ball waits on the paddle. On or near the paddle it moves the paddle and only
 * a tap launches; above it, the finger aims and letting go launches.
 */
export interface TouchPress {
  id: number;
  mode: 'move' | 'aim';
  x: number;
  y: number;
  at: number;
  dragged: boolean;
}

/** Screen pixels above the paddle that still belong to it */
const PADDLE_REACH = 48;
const TAP_SLOP = 10;
const TAP_MS = 350;

const nearPaddle = (y: number, paddleY: number, scale: number): boolean =>
  y > paddleY - PADDLE_REACH / scale;

/** Positions are in arena units; `scale` is screen pixels per unit. */
export function startPress(
  id: number,
  x: number,
  y: number,
  at: number,
  paddleY: number,
  scale: number
): TouchPress {
  return { id, mode: nearPaddle(y, paddleY, scale) ? 'move' : 'aim', x, y, at, dragged: false };
}

export function movePress(
  press: TouchPress,
  x: number,
  y: number,
  paddleY: number,
  scale: number
): void {
  if (Math.hypot(x - press.x, y - press.y) * scale > TAP_SLOP) press.dragged = true;
  // Dragging an aim back down to the paddle calls it off. Never the other way round, so a finger
  // that drifts up while moving the paddle does not launch.
  if (press.mode === 'aim' && nearPaddle(y, paddleY, scale)) {
    press.mode = 'move';
    press.dragged = true;
  }
}

export function launchesOnRelease(press: TouchPress, now: number): boolean {
  return press.mode === 'aim' || (!press.dragged && now - press.at <= TAP_MS);
}

/** Launch angle from the ball towards the finger; 0 is straight up. */
export function angleTowards(ballX: number, ballY: number, x: number, y: number): number {
  return Math.atan2(x - ballX, ballY - y);
}
