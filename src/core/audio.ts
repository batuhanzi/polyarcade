import type { AudioSynth as AudioSynthInterface } from './types';

const RATE_LIMIT_MS = 35;
const MASTER_VOLUME = 0.85;

// Warm C-major pentatonic scale across two octaves (C4..C6)
const PENTATONIC_HZ = [
  261.63, 293.66, 329.63, 392.0, 440.0,
  523.25, 587.33, 659.25, 783.99, 880.0,
  1046.5,
];

interface AudioBus {
  ctx: AudioContext;
  filter: BiquadFilterNode;
  masterGain: GainNode;
}

export class AudioSynth implements AudioSynthInterface {
  private bus: AudioBus | null = null;
  private muted = true;
  private stealthSuppressed = false;
  private readonly lastPlayed = new Map<string, number>();
  private readonly listeners = new Set<(muted: boolean) => void>();

  isMuted(): boolean {
    return this.muted;
  }

  isStealthSuppressed(): boolean {
    return this.stealthSuppressed;
  }

  setStealthSuppressed(suppressed: boolean): void {
    if (this.stealthSuppressed === suppressed) return;
    this.stealthSuppressed = suppressed;

    if (suppressed) {
      if (this.bus) {
        try {
          const { ctx, masterGain } = this.bus;
          const now = ctx.currentTime;
          masterGain.gain.cancelScheduledValues(now);
          masterGain.gain.setValueAtTime(0, now);
          void ctx.suspend().catch(() => {});
        } catch {
          // Ignore audio suspension errors on VDI/restricted environments
        }
      }
      return;
    }

    if (!this.muted && this.bus) {
      try {
        const { ctx, masterGain } = this.bus;
        const now = ctx.currentTime;
        masterGain.gain.cancelScheduledValues(now);
        masterGain.gain.setValueAtTime(0, now);
        masterGain.gain.linearRampToValueAtTime(MASTER_VOLUME, now + 0.015);
        if (ctx.state === 'suspended') {
          void ctx.resume().catch(() => {});
        }
      } catch {
        // Ignore audio resume errors
      }
    }
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;

    if (muted) {
      if (this.bus) {
        try {
          const { ctx, masterGain } = this.bus;
          const now = ctx.currentTime;
          masterGain.gain.cancelScheduledValues(now);
          masterGain.gain.setValueAtTime(masterGain.gain.value, now);
          masterGain.gain.linearRampToValueAtTime(0, now + 0.02);
        } catch {
          // Ignore audio teardown errors on VDI/restricted environments
        }
      }
    } else if (!this.stealthSuppressed) {
      const bus = this.ensureBus();
      if (bus) {
        try {
          const now = bus.ctx.currentTime;
          bus.masterGain.gain.cancelScheduledValues(now);
          bus.masterGain.gain.setValueAtTime(bus.masterGain.gain.value, now);
          bus.masterGain.gain.linearRampToValueAtTime(MASTER_VOLUME, now + 0.02);
        } catch {
          // Ignore audio resume errors
        }
      }
    }

    for (const listener of this.listeners) {
      listener(this.muted);
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  onChange(listener: (muted: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private ensureBus(): AudioBus | null {
    if (this.muted || this.stealthSuppressed) return null;
    try {
      if (!this.bus) {
        const AudioCtx =
          typeof window !== 'undefined'
            ? window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext
            : undefined;
        if (!AudioCtx) return null;
        const ctx = new AudioCtx();
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(4800, ctx.currentTime);
        filter.Q.setValueAtTime(0.7, ctx.currentTime);

        const masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(MASTER_VOLUME, ctx.currentTime);

        filter.connect(masterGain);
        masterGain.connect(ctx.destination);

        this.bus = { ctx, filter, masterGain };
      }

      if (this.bus.ctx.state === 'suspended') {
        void this.bus.ctx.resume().catch(() => {});
      }
      return this.bus;
    } catch {
      return null;
    }
  }

  private canPlay(key: string): boolean {
    if (this.muted || this.stealthSuppressed) return false;
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const prev = this.lastPlayed.get(key) ?? -Infinity;
    if (now - prev < RATE_LIMIT_MS) return false;
    this.lastPlayed.set(key, now);
    return true;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    gainPeak: number,
    delay = 0
  ): void {
    const bus = this.ensureBus();
    if (!bus) return;
    try {
      const { ctx, filter } = bus;
      const start = ctx.currentTime + delay;
      const clampedGain = Math.max(0.005, Math.min(0.07, gainPeak));

      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, freqStart), start);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + duration);
      }

      const attack = Math.min(0.014, duration * 0.22);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(clampedGain, start + attack);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(filter);
      osc.onended = () => {
        try {
          osc.disconnect();
          gain.disconnect();
        } catch {
          // Ignore disconnect errors
        }
      };

      osc.start(start);
      osc.stop(start + duration + 0.015);
    } catch {
      // Ignore audio hardware or VDI errors silently
    }
  }

  playClick(): void {
    if (!this.canPlay('click')) return;
    this.playTone(740, 520, 0.04, 'triangle', 0.045);
  }

  playBounce(intensity = 1): void {
    if (!this.canPlay('bounce')) return;
    const clamped = Math.max(0.25, Math.min(1.5, intensity));
    const gain = 0.04 + 0.025 * Math.min(1, clamped);
    this.playTone(230 + clamped * 150, 145 + clamped * 35, 0.075, 'sine', gain);
  }

  playMerge(tier = 0): void {
    if (!this.canPlay('merge')) return;
    const idx = Math.max(0, Math.min(PENTATONIC_HZ.length - 3, Math.floor(tier)));
    const root = PENTATONIC_HZ[idx];
    const fifth = PENTATONIC_HZ[idx + 2];
    this.playTone(root * 0.96, root, 0.14, 'triangle', 0.062);
    this.playTone(fifth, fifth * 1.01, 0.16, 'sine', 0.048, 0.03);
  }

  playHit(): void {
    if (!this.canPlay('hit')) return;
    this.playTone(175, 68, 0.1, 'sawtooth', 0.05);
    this.playTone(120, 56, 0.11, 'triangle', 0.045);
  }

  playScore(combo = 1): void {
    if (!this.canPlay('score')) return;
    const idx = Math.max(0, Math.min(PENTATONIC_HZ.length - 2, Math.floor(combo) + 1));
    const base = PENTATONIC_HZ[idx];
    const harmonic = PENTATONIC_HZ[Math.min(PENTATONIC_HZ.length - 1, idx + 1)];
    this.playTone(base, base * 1.01, 0.095, 'triangle', 0.058);
    this.playTone(harmonic, harmonic * 1.015, 0.13, 'sine', 0.046, 0.04);
  }

  playLevelUp(): void {
    if (!this.canPlay('levelup')) return;
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
    notes.forEach((n, i) => {
      this.playTone(n, n, 0.14, 'triangle', 0.055, i * 0.055);
      if (i >= 2) {
        this.playTone(n * 0.5, n * 0.5, 0.16, 'sine', 0.04, i * 0.055);
      }
    });
  }

  playFail(): void {
    if (!this.canPlay('fail')) return;
    this.playTone(329.63, 246.94, 0.15, 'triangle', 0.058, 0);
    this.playTone(220.0, 146.83, 0.24, 'sine', 0.055, 0.11);
  }

  playWin(): void {
    if (!this.canPlay('win')) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, n, 0.18, 'triangle', 0.06, i * 0.065);
    });
    // Warm resolving chord bloom
    this.playTone(659.25, 659.25, 0.3, 'sine', 0.045, 0.21);
    this.playTone(783.99, 783.99, 0.32, 'sine', 0.045, 0.21);
    this.playTone(1046.5, 1046.5, 0.36, 'sine', 0.052, 0.21);
  }

  playPulse(pitch = 1): void {
    if (!this.canPlay('pulse')) return;
    const p = Math.max(0.5, Math.min(2.5, pitch));
    this.playTone(480 * p, 580 * p, 0.065, 'sine', 0.045);
  }
}

export const audio = new AudioSynth();
