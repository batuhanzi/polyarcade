import { afterEach, describe, expect, it, vi } from 'vitest';
import { AudioSynth } from '../audio';

class FakeGainParam {
  value = 0.85;
  cancelScheduledValues = vi.fn();
  setValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  linearRampToValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
  exponentialRampToValueAtTime = vi.fn((v: number) => {
    this.value = v;
  });
}

class FakeAudioContext {
  state: 'running' | 'suspended' = 'running';
  currentTime = 1.0;
  destination = {};
  lastMasterGain: FakeGainParam | null = null;
  oscillatorsCreated = 0;

  suspend = vi.fn(async () => {
    this.state = 'suspended';
  });

  resume = vi.fn(async () => {
    this.state = 'running';
  });

  createBiquadFilter() {
    return {
      type: 'lowpass',
      frequency: new FakeGainParam(),
      Q: new FakeGainParam(),
      connect: vi.fn(),
    };
  }

  createGain() {
    const param = new FakeGainParam();
    if (!this.lastMasterGain) {
      this.lastMasterGain = param;
    }
    return {
      gain: param,
      connect: vi.fn(),
      disconnect: vi.fn(),
    };
  }

  createOscillator() {
    this.oscillatorsCreated++;
    return {
      type: 'sine',
      frequency: new FakeGainParam(),
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null as (() => void) | null,
    };
  }
}

describe('AudioSynth stealth suppression', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as unknown as { window?: unknown }).window;
    } else {
      (globalThis as unknown as { window: unknown }).window = originalWindow;
    }
  });

  it('silences masterGain immediately (0ms) and suspends AudioContext on setStealthSuppressed(true)', () => {
    let createdCtx: FakeAudioContext | null = null;
    (globalThis as unknown as { window: unknown }).window = {
      AudioContext: class extends FakeAudioContext {
        constructor() {
          super();
          createdCtx = this;
        }
      },
    };

    const synth = new AudioSynth();
    expect(synth.isMuted()).toBe(true);
    expect(synth.isStealthSuppressed()).toBe(false);

    // Unmute & play once to lazily create AudioBus
    synth.setMuted(false);
    synth.playClick();
    expect(createdCtx).not.toBeNull();
    expect(createdCtx!.oscillatorsCreated).toBe(1);

    // Stealth suppress immediately sets gain to 0 and suspends AudioContext
    synth.setStealthSuppressed(true);
    expect(synth.isStealthSuppressed()).toBe(true);
    expect(createdCtx!.lastMasterGain!.cancelScheduledValues).toHaveBeenCalled();
    expect(createdCtx!.lastMasterGain!.setValueAtTime).toHaveBeenCalledWith(0, 1.0);
    expect(createdCtx!.suspend).toHaveBeenCalledTimes(1);

    // Subsequent sounds while suppressed are completely blocked
    synth.playScore(2);
    synth.playWin();
    expect(createdCtx!.oscillatorsCreated).toBe(1);

    // Unsuppressing restores audio when unmuted
    synth.setStealthSuppressed(false);
    expect(createdCtx!.resume).toHaveBeenCalledTimes(1);
    synth.playWin();
    expect(createdCtx!.oscillatorsCreated).toBeGreaterThan(1);
  });

  it('does not initialize or resume AudioContext on setMuted(false) while stealthSuppressed is true', () => {
    const ctorSpy = vi.fn();
    (globalThis as unknown as { window: unknown }).window = {
      AudioContext: class extends FakeAudioContext {
        constructor() {
          super();
          ctorSpy();
        }
      },
    };

    const synth = new AudioSynth();
    synth.setStealthSuppressed(true);
    synth.setMuted(false);
    synth.playClick();

    expect(ctorSpy).not.toHaveBeenCalled();
  });
});
