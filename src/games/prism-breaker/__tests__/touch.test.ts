import { describe, expect, it } from 'vitest';
import { explainPowerUp, readSave } from '../powerups';
import { angleTowards, launchesOnRelease, movePress, startPress } from '../touch';

const PADDLE_Y = 756;
const SCALE = 0.6;

describe('touch before the launch', () => {
  it('moves the paddle without launching when the finger drags on it', () => {
    const press = startPress(1, 200, 770, 0, PADDLE_Y, SCALE);
    expect(press.mode).toBe('move');
    movePress(press, 300, 770, PADDLE_Y, SCALE);
    expect(launchesOnRelease(press, 200)).toBe(false);
  });

  it('does not launch when that finger drifts up or comes back to where it began', () => {
    const press = startPress(1, 200, 770, 0, PADDLE_Y, SCALE);
    movePress(press, 300, 400, PADDLE_Y, SCALE);
    expect(press.mode).toBe('move');
    movePress(press, 200, 770, PADDLE_Y, SCALE);
    expect(launchesOnRelease(press, 200)).toBe(false);
  });

  it('launches on a tap at the paddle, but not after resting a finger there', () => {
    const press = startPress(1, 200, 770, 1000, PADDLE_Y, SCALE);
    movePress(press, 205, 774, PADDLE_Y, SCALE);
    expect(launchesOnRelease(press, 1120)).toBe(true);
    expect(launchesOnRelease(press, 2500)).toBe(false);
  });

  it('aims above the paddle and launches on release, however long it takes', () => {
    const press = startPress(1, 200, 500, 0, PADDLE_Y, SCALE);
    expect(press.mode).toBe('aim');
    movePress(press, 340, 420, PADDLE_Y, SCALE);
    expect(launchesOnRelease(press, 5000)).toBe(true);
  });

  it('calls the aim off when the finger is dragged down to the paddle', () => {
    const press = startPress(1, 200, 500, 0, PADDLE_Y, SCALE);
    movePress(press, 200, 760, PADDLE_Y, SCALE);
    expect(launchesOnRelease(press, 200)).toBe(false);
  });

  it('points at the finger', () => {
    expect(angleTowards(100, 700, 100, 300)).toBeCloseTo(0);
    expect(angleTowards(100, 700, 200, 600)).toBeCloseTo(Math.PI / 4);
    expect(angleTowards(100, 700, 0, 600)).toBeCloseTo(-Math.PI / 4);
  });
});

describe('power-up explanations', () => {
  it('reads a save and drops anything unknown', () => {
    expect(readSave(null).explained).toEqual([]);
    expect(readSave('x').explained).toEqual([]);
    expect(readSave({ explained: 'M' }).explained).toEqual([]);
    expect(readSave({ explained: ['L', 'Q', 3, 'M', 'M'] }).explained).toEqual(['M', 'L']);
  });

  it('does not mention keys or clicks on touch', () => {
    for (const type of ['M', 'W', 'P', 'L'] as const) {
      expect(explainPowerUp(type, true)).not.toMatch(/click|space|key/i);
    }
  });
});
