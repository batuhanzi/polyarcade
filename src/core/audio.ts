import type { AudioSynth as AudioSynthInterface } from './types';

const RATE_LIMIT_MS = 35;

const PENTATONIC_RATIOS = [1, 1.125, 1.25, 1.5, 1.667, 2, 2.25, 2.5];

export class AudioSynth implements AudioSynthInterface {
  private ctx: AudioContext | null = null;
  private muted = true;
  private readonly lastPlayed = new Map<string, number>();
  private readonly listeners = new Set<(muted: boolean) => void>();

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    if (!muted) {
      this.ensureContext();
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

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          typeof window !== 'undefined'
            ? (window.AudioContext ||
                (window as unknown as { webkitAudioContext?: typeof AudioContext })
                  .webkitAudioContext)
            : undefined;
        if (!AudioCtx) return null;
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  private canPlay(key: string): boolean {
    if (this.muted) return false;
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
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      const start = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(40, freqStart), start);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), start + duration);
      }

      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.linearRampToValueAtTime(gainPeak, start + Math.min(0.012, duration * 0.25));
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration + 0.01);
    } catch {
      // Ignore audio hardware or VDI errors silently
    }
  }

  playClick(): void {
    if (!this.canPlay('click')) return;
    this.playTone(680, 480, 0.045, 'triangle', 0.07);
  }

  playBounce(intensity = 1): void {
    if (!this.canPlay('bounce')) return;
    const clamped = Math.max(0.25, Math.min(1.5, intensity));
    this.playTone(240 + clamped * 140, 140 + clamped * 40, 0.075, 'sine', 0.09 * Math.min(1, clamped));
  }

  playMerge(tier = 0): void {
    if (!this.canPlay('merge')) return;
    const idx = Math.max(0, Math.min(PENTATONIC_RATIOS.length - 1, Math.floor(tier)));
    const base = 260 * PENTATONIC_RATIOS[idx];
    this.playTone(base, base * 1.25, 0.13, 'triangle', 0.11);
    this.playTone(base * 1.5, base * 1.5, 0.14, 'sine', 0.07, 0.035);
  }

  playHit(): void {
    if (!this.canPlay('hit')) return;
    this.playTone(170, 62, 0.11, 'sawtooth', 0.08);
  }

  playScore(combo = 1): void {
    if (!this.canPlay('score')) return;
    const step = Math.min(8, Math.max(0, Math.floor(combo) - 1));
    const base = 440 * Math.pow(1.06, step);
    this.playTone(base, base * 1.02, 0.08, 'triangle', 0.09);
    this.playTone(base * 1.25, base * 1.28, 0.11, 'sine', 0.08, 0.045);
  }

  playLevelUp(): void {
    if (!this.canPlay('levelup')) return;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((n, i) => {
      this.playTone(n, n, 0.12, 'triangle', 0.09, i * 0.06);
    });
  }

  playFail(): void {
    if (!this.canPlay('fail')) return;
    this.playTone(300, 210, 0.16, 'triangle', 0.1, 0);
    this.playTone(205, 130, 0.24, 'sine', 0.1, 0.12);
  }

  playWin(): void {
    if (!this.canPlay('win')) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, n, 0.16, 'triangle', 0.1, i * 0.07);
    });
  }

  playPulse(pitch = 1): void {
    if (!this.canPlay('pulse')) return;
    const p = Math.max(0.5, Math.min(2.5, pitch));
    this.playTone(520 * p, 620 * p, 0.06, 'sine', 0.06);
  }
}

export const audio = new AudioSynth();
