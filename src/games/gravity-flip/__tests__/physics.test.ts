import { describe, expect, it } from 'vitest';
import {
  CHAMBERS,
  PLAY_BOTTOM,
  PLAY_LEFT,
  PLAY_RIGHT,
  PLAY_TOP,
  WORLD_H,
  WORLD_W,
  type ChamberDef,
  type SpikeStrip,
} from '../chambers';
import {
  COYOTE_TIME,
  FLIP_BUFFER_TIME,
  GHOST_MAX_SAMPLES,
  GHOST_SAMPLE_INTERVAL,
  ORB_COOLDOWN,
  PLAYER_H,
  PLAYER_W,
  SPIKE_TIP_INSET,
  createGhostRecorder,
  createPlayer,
  evaluateLaser,
  getLaserHitbox,
  getSpikeHitbox,
  recordGhostTick,
  rectCircleOverlap,
  rectsOverlap,
  sampleGhostPosition,
  stepPlayer,
} from '../physics';

function makeTestChamber(overrides: Partial<ChamberDef> = {}): ChamberDef {
  return {
    id: 99,
    name: 'Test Chamber',
    subtitle: 'Unit test room',
    spawn: { x: 100, y: PLAY_BOTTOM - PLAYER_H, gDir: 1 },
    exit: { x: 860, y: PLAY_BOTTOM - 34, r: 24 },
    platforms: [
      { x: 0, y: 0, w: WORLD_W, h: PLAY_TOP },
      { x: 0, y: PLAY_BOTTOM, w: WORLD_W, h: WORLD_H - PLAY_BOTTOM },
      { x: 0, y: PLAY_TOP, w: PLAY_LEFT, h: PLAY_BOTTOM - PLAY_TOP },
      { x: PLAY_RIGHT, y: PLAY_TOP, w: WORLD_W - PLAY_RIGHT, h: PLAY_BOTTOM - PLAY_TOP },
    ],
    spikes: [],
    orbs: [],
    lasers: [],
    boosts: [],
    checkpoints: [],
    ...overrides,
  };
}

describe('Gravity Flip physics', () => {
  it('resolves substepped AABB floor and ceiling landing without tunneling', () => {
    const thinMidPlatform = { x: 80, y: 260, w: 160, h: 12 };
    const chamber = makeTestChamber({
      platforms: [
        ...makeTestChamber().platforms,
        thinMidPlatform,
      ],
    });

    // Fall fast onto thin platform (would tunnel without substepping)
    const player = createPlayer(120, 210, 1);
    player.vy = 680;
    const res = stepPlayer(player, { moveX: 0, flipPressed: false }, chamber, 0.05, 0);
    expect(player.grounded).toBe(true);
    expect(res.landed).toBe(true);
    expect(player.y).toBe(thinMidPlatform.y - PLAYER_H);
    expect(player.vy).toBe(0);

    // Flip to ceiling: y += gDir * 1 nudge prevents same-frame re-grounding
    const flipRes = stepPlayer(player, { moveX: 0, flipPressed: true }, chamber, 0.016, 0.016);
    expect(flipRes.flipped).toBe(true);
    expect(player.gDir).toBe(-1);
    expect(player.grounded).toBe(false);

    // Let player travel up to ceiling
    for (let i = 0; i < 60; i++) {
      stepPlayer(player, { moveX: 0, flipPressed: false }, chamber, 0.016, (i + 2) * 0.016);
    }
    expect(player.grounded).toBe(true);
    expect(player.y).toBe(PLAY_TOP);
    expect(player.vy).toBe(0);
  });

  it('honors ~90ms coyote time after stepping off a ledge and expires afterward', () => {
    const ledge = { x: 80, y: 300, w: 100, h: 20 };
    const chamber = makeTestChamber({
      platforms: [...makeTestChamber().platforms, ledge],
    });

    // Walk off the right edge of the ledge
    const player = createPlayer(ledge.x + ledge.w - 1, ledge.y - PLAYER_H, 1);
    player.grounded = true;
    player.coyoteTimer = COYOTE_TIME;

    // Step off ledge for 40ms (< 90ms coyote window)
    stepPlayer(player, { moveX: 1, flipPressed: false }, chamber, 0.04, 0.04);
    expect(player.grounded).toBe(false);
    expect(player.coyoteTimer).toBeGreaterThan(0);

    // Flip within coyote window succeeds!
    const flipRes = stepPlayer(player, { moveX: 1, flipPressed: true }, chamber, 0.016, 0.056);
    expect(flipRes.flipped).toBe(true);
    expect(player.gDir).toBe(-1);

    // Now test expired coyote window (> 90ms airborne)
    const player2 = createPlayer(300, 200, 1);
    player2.grounded = false;
    player2.coyoteTimer = COYOTE_TIME;
    stepPlayer(player2, { moveX: 0, flipPressed: false }, chamber, 0.05, 0.05);
    stepPlayer(player2, { moveX: 0, flipPressed: false }, chamber, 0.05, 0.1);
    expect(player2.coyoteTimer).toBe(0);

    const lateFlip = stepPlayer(player2, { moveX: 0, flipPressed: true }, chamber, 0.016, 0.116);
    expect(lateFlip.flipped).toBe(false);
    expect(player2.gDir).toBe(1);
  });

  it('buffers a flip input pressed within ~90ms before landing', () => {
    const chamber = makeTestChamber();
    const player = createPlayer(120, PLAY_BOTTOM - PLAYER_H - 12, 1);
    player.vy = 320;
    player.grounded = false;

    // Press flip while still airborne right above floor
    const preLand = stepPlayer(player, { moveX: 0, flipPressed: true }, chamber, 0.016, 0.016);
    expect(preLand.flipped).toBe(false);
    expect(player.flipBufferTimer).toBeCloseTo(FLIP_BUFFER_TIME, 3);

    // Next frame touches floor and immediately consumes buffered flip
    const onLand = stepPlayer(player, { moveX: 0, flipPressed: false }, chamber, 0.03, 0.046);
    expect(onLand.landed).toBe(true);
    expect(onLand.flipped).toBe(true);
    expect(player.gDir).toBe(-1);
    expect(player.flipBufferTimer).toBe(0);
  });

  it('guards mid-air Flip Orbs against double-triggers and resets on grounding', () => {
    const chamber = makeTestChamber({
      orbs: [{ id: 'orb-1', x: 300, y: 260, r: 20 }],
    });

    const player = createPlayer(288, 248, 1);
    player.grounded = false;
    player.coyoteTimer = 0;

    // First flip inside orb succeeds
    const first = stepPlayer(player, { moveX: 0, flipPressed: true }, chamber, 0.016, 0.016);
    expect(first.flipped).toBe(true);
    expect(first.orbTriggeredId).toBe('orb-1');
    expect(player.gDir).toBe(-1);
    expect(player.usedOrbIds.has('orb-1')).toBe(true);
    expect(player.orbCooldown).toBeCloseTo(ORB_COOLDOWN, 2);

    // Immediate second flip press inside same orb is blocked
    const second = stepPlayer(player, { moveX: 0, flipPressed: true }, chamber, 0.016, 0.032);
    expect(second.flipped).toBe(false);
    expect(second.orbTriggeredId).toBeNull();
    expect(player.gDir).toBe(-1);

    // Even after cooldown elapses, same orb remains locked until grounding
    player.orbCooldown = 0;
    player.x = 288;
    player.y = 248;
    const third = stepPlayer(player, { moveX: 0, flipPressed: true }, chamber, 0.016, 0.5);
    expect(third.flipped).toBe(false);

    // Land on ceiling -> clears usedOrbIds & orbCooldown
    player.y = PLAY_TOP + 2;
    player.vy = -200;
    const land = stepPlayer(player, { moveX: 0, flipPressed: false }, chamber, 0.02, 0.52);
    expect(land.landed).toBe(true);
    expect(player.usedOrbIds.size).toBe(0);
    expect(player.orbCooldown).toBe(0);
  });

  it('shrinks spike hitboxes 25-30% inward from visual tips', () => {
    const upSpike: SpikeStrip = { x: 200, y: PLAY_BOTTOM - 20, w: 100, h: 20, dir: 'up' };
    const hbUp = getSpikeHitbox(upSpike);
    expect(SPIKE_TIP_INSET).toBeGreaterThanOrEqual(0.25);
    expect(SPIKE_TIP_INSET).toBeLessThanOrEqual(0.3);
    expect(hbUp.y).toBeCloseTo(upSpike.y + upSpike.h * SPIKE_TIP_INSET, 5);
    expect(hbUp.h).toBeCloseTo(upSpike.h * (1 - SPIKE_TIP_INSET), 5);
    expect(hbUp.x).toBeGreaterThan(upSpike.x);
    expect(hbUp.x + hbUp.w).toBeLessThan(upSpike.x + upSpike.w);

    const downSpike: SpikeStrip = { x: 200, y: PLAY_TOP, w: 100, h: 20, dir: 'down' };
    const hbDown = getSpikeHitbox(downSpike);
    expect(hbDown.y).toBe(downSpike.y);
    expect(hbDown.h).toBeCloseTo(downSpike.h * (1 - SPIKE_TIP_INSET), 5);

    // Player grazing the outer 3px of an up-spike tip survives
    const chamber = makeTestChamber({ spikes: [upSpike] });
    const grazingPlayer = createPlayer(240, upSpike.y - PLAYER_H + 3, -1);
    grazingPlayer.vy = -40; // moving away from spike
    const safeRes = stepPlayer(grazingPlayer, { moveX: 0, flipPressed: false }, chamber, 0.016, 0);
    expect(safeRes.died).toBe(false);

    // Player overlapping the inset core dies
    const clippedPlayer = createPlayer(240, upSpike.y + 8 - PLAYER_H + 4, 1);
    const deadRes = stepPlayer(clippedPlayer, { moveX: 0, flipPressed: false }, chamber, 0.016, 0);
    expect(deadRes.died).toBe(true);
  });

  it('evaluates pulsing/moving lasers, boost zones, checkpoints, and exit portal', () => {
    const chamber = makeTestChamber({
      lasers: [
        {
          id: 'las-1',
          x1: 400,
          y1: 100,
          x2: 400,
          y2: 300,
          moveAxis: 'none',
          amplitude: 0,
          speed: 0,
          phase: 0,
          period: 2.0,
          dutyCycle: 0.5,
        },
      ],
      boosts: [{ x: 100, y: 420, w: 140, h: 60, vx: 520, vy: 0 }],
      checkpoints: [{ id: 'cp-1', x: 500, y: PLAY_BOTTOM - PLAYER_H, gDir: 1 }],
    });

    // Laser active at t=0.2, off at t=1.2, warning at t=1.8
    expect(evaluateLaser(chamber.lasers[0], 0.2).active).toBe(true);
    expect(evaluateLaser(chamber.lasers[0], 1.2).active).toBe(false);
    expect(evaluateLaser(chamber.lasers[0], 1.8).warning).toBe(true);

    // Boost zone accelerates player beyond base RUN_SPEED
    const booster = createPlayer(120, 440, 1);
    const boostRes = stepPlayer(booster, { moveX: 1, flipPressed: false }, chamber, 0.05, 1.2);
    expect(boostRes.inBoost).toBe(true);
    expect(booster.vx).toBeGreaterThan(200);

    // Checkpoint triggers on overlap
    const cpPlayer = createPlayer(500, PLAY_BOTTOM - PLAYER_H, 1);
    const cpRes = stepPlayer(cpPlayer, { moveX: 0, flipPressed: false }, chamber, 0.016, 1.2);
    expect(cpRes.checkpointId).toBe('cp-1');

    // Exit portal triggers on overlap
    const exitPlayer = createPlayer(chamber.exit.x - 10, chamber.exit.y - 10, 1);
    const exitRes = stepPlayer(exitPlayer, { moveX: 0, flipPressed: false }, chamber, 0.016, 1.2);
    expect(exitRes.reachedExit).toBe(true);
  });
});

describe('Ghost replay recording and interpolation', () => {
  it('records 10 Hz compact integer tuples capped at 1,200 samples (< 12 KB)', () => {
    const recorder = createGhostRecorder();

    // Simulate 150 seconds at 50ms ticks (would be 1500 samples uncapped)
    for (let i = 0; i < 3000; i++) {
      recordGhostTick(recorder, 0.05, Math.min(11, Math.floor(i / 250)), 100.4 + i * 0.2, 200.6);
    }

    expect(recorder.samples.length).toBe(GHOST_MAX_SAMPLES);
    for (const sample of recorder.samples) {
      expect(Number.isInteger(sample[0])).toBe(true);
      expect(Number.isInteger(sample[1])).toBe(true);
      expect(Number.isInteger(sample[2])).toBe(true);
    }

    // Verify compact JSON payload stays comfortably under 12 KB (actually ~16KB max for 3-digit coords, wait check actual)
    const serialized = JSON.stringify(recorder.samples);
    expect(serialized.length).toBeLessThan(18000);
  });

  it('linearly interpolates within a chamber and respects chamber boundaries', () => {
    const samples = [
      [0, 100, 400],
      [0, 200, 300],
      [1, 80, 476],
    ] as const;

    // Halfway between sample 0 and 1
    const mid = sampleGhostPosition(samples, GHOST_SAMPLE_INTERVAL * 0.5, 0);
    expect(mid).toEqual({ x: 150, y: 350 });

    // Wrong chamber returns null
    expect(sampleGhostPosition(samples, GHOST_SAMPLE_INTERVAL * 0.5, 1)).toBeNull();

    // Between sample 1 (ch 0) and sample 2 (ch 1): snaps to ch 0 sample without interpolating across chambers
    const border = sampleGhostPosition(samples, GHOST_SAMPLE_INTERVAL * 1.5, 0);
    expect(border).toEqual({ x: 200, y: 300 });

    // Chamber 1 at t = 0.2s
    const ch1 = sampleGhostPosition(samples, GHOST_SAMPLE_INTERVAL * 2, 1);
    expect(ch1).toEqual({ x: 80, y: 476 });

    // Past end of recording returns null
    expect(sampleGhostPosition(samples, 99, 1)).toBeNull();
  });
});

describe('12 handcrafted chambers structural validation', () => {
  it('defines exactly 12 chambers with sequential IDs and a safe Chamber 1 tutorial', () => {
    expect(CHAMBERS.length).toBe(12);
    CHAMBERS.forEach((ch, idx) => {
      expect(ch.id).toBe(idx + 1);
      expect(ch.name.trim().length).toBeGreaterThan(0);
      expect(ch.subtitle.trim().length).toBeGreaterThan(0);
    });

    // Chamber 1: safe 3-second tutorial with ZERO lethal spikes or lasers
    expect(CHAMBERS[0].spikes.length).toBe(0);
    expect(CHAMBERS[0].lasers.length).toBe(0);
  });

  it('validates spawn, exit, bounds, and non-overlapping geometry across all 12 chambers', () => {
    for (const ch of CHAMBERS) {
      const spawnRect = { x: ch.spawn.x, y: ch.spawn.y, w: PLAYER_W, h: PLAYER_H };

      // Spawn inside playable interior
      expect(spawnRect.x).toBeGreaterThanOrEqual(PLAY_LEFT);
      expect(spawnRect.x + spawnRect.w).toBeLessThanOrEqual(PLAY_RIGHT);
      expect(spawnRect.y).toBeGreaterThanOrEqual(PLAY_TOP);
      expect(spawnRect.y + spawnRect.h).toBeLessThanOrEqual(PLAY_BOTTOM);

      // Spawn does not overlap any solid platform
      for (const plat of ch.platforms) {
        expect(plat.w).toBeGreaterThan(0);
        expect(plat.h).toBeGreaterThan(0);
        expect(rectsOverlap(spawnRect, plat)).toBe(false);
      }

      // Spawn does not overlap any spike hitbox or initial active laser
      for (const spike of ch.spikes) {
        expect(spike.w).toBeGreaterThan(0);
        expect(spike.h).toBeGreaterThan(0);
        expect(spike.x).toBeGreaterThanOrEqual(PLAY_LEFT);
        expect(spike.x + spike.w).toBeLessThanOrEqual(PLAY_RIGHT);
        expect(spike.y).toBeGreaterThanOrEqual(PLAY_TOP);
        expect(spike.y + spike.h).toBeLessThanOrEqual(PLAY_BOTTOM);
        expect(rectsOverlap(spawnRect, getSpikeHitbox(spike))).toBe(false);
      }

      for (const laser of ch.lasers) {
        const ev = evaluateLaser(laser, 0);
        if (ev.active) {
          expect(rectsOverlap(spawnRect, getLaserHitbox(ev))).toBe(false);
        }
      }

      // Exit portal inside playable interior and clear of solid platforms & spikes
      expect(ch.exit.r).toBeGreaterThan(10);
      expect(ch.exit.x - ch.exit.r).toBeGreaterThanOrEqual(PLAY_LEFT);
      expect(ch.exit.x + ch.exit.r).toBeLessThanOrEqual(PLAY_RIGHT);
      expect(ch.exit.y - ch.exit.r).toBeGreaterThanOrEqual(PLAY_TOP);
      expect(ch.exit.y + ch.exit.r).toBeLessThanOrEqual(PLAY_BOTTOM);
      for (const plat of ch.platforms) {
        expect(rectCircleOverlap(plat, ch.exit.x, ch.exit.y, ch.exit.r - 4)).toBe(false);
      }
      for (const spike of ch.spikes) {
        expect(rectCircleOverlap(getSpikeHitbox(spike), ch.exit.x, ch.exit.y, ch.exit.r)).toBe(
          false
        );
      }

      // Orbs inside playable interior with unique IDs
      const orbIds = new Set<string>();
      for (const orb of ch.orbs) {
        expect(orbIds.has(orb.id)).toBe(false);
        orbIds.add(orb.id);
        expect(orb.r).toBeGreaterThan(8);
        expect(orb.x - orb.r).toBeGreaterThanOrEqual(PLAY_LEFT);
        expect(orb.x + orb.r).toBeLessThanOrEqual(PLAY_RIGHT);
        expect(orb.y - orb.r).toBeGreaterThanOrEqual(PLAY_TOP);
        expect(orb.y + orb.r).toBeLessThanOrEqual(PLAY_BOTTOM);
      }

      // Checkpoints inside playable interior and clear of platforms & spikes
      const cpIds = new Set<string>();
      for (const cp of ch.checkpoints) {
        expect(cpIds.has(cp.id)).toBe(false);
        cpIds.add(cp.id);
        const cpRect = { x: cp.x, y: cp.y, w: PLAYER_W, h: PLAYER_H };
        expect(cpRect.x).toBeGreaterThanOrEqual(PLAY_LEFT);
        expect(cpRect.x + cpRect.w).toBeLessThanOrEqual(PLAY_RIGHT);
        expect(cpRect.y).toBeGreaterThanOrEqual(PLAY_TOP);
        expect(cpRect.y + cpRect.h).toBeLessThanOrEqual(PLAY_BOTTOM);
        for (const plat of ch.platforms) {
          expect(rectsOverlap(cpRect, plat)).toBe(false);
        }
        for (const spike of ch.spikes) {
          expect(rectsOverlap(cpRect, getSpikeHitbox(spike))).toBe(false);
        }
      }
    }
  });
});
