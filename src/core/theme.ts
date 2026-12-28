import { storage, type StorageManager } from './storage';
import type { ThemeMode, ThemePalette } from './types';

export const DARK_PALETTE: ThemePalette = {
  mode: 'dark',
  bg: '#0f172a',
  canvasBg: '#0b1120',
  surface: '#1e293b',
  surfaceAlt: '#263349',
  grid: '#1e293b',
  border: '#334155',
  ink: '#f1f5f9',
  inkMuted: '#94a3b8',
  accent: '#38bdf8',
  success: '#34d399',
  warning: '#fbbf24',
  danger: '#fb7185',
  shapes: [
    '#38bdf8', // Sky
    '#a78bfa', // Violet
    '#34d399', // Emerald
    '#fbbf24', // Amber
    '#fb7185', // Rose
    '#22d3ee', // Cyan
    '#fb923c', // Orange
    '#f472b6', // Pink
  ],
};

export const LIGHT_PALETTE: ThemePalette = {
  mode: 'light',
  bg: '#f8fafc',
  canvasBg: '#ffffff',
  surface: '#f1f5f9',
  surfaceAlt: '#e2e8f0',
  grid: '#e2e8f0',
  border: '#cbd5e1',
  ink: '#0f172a',
  inkMuted: '#475569',
  accent: '#0284c7',
  success: '#059669',
  warning: '#d97706',
  danger: '#dc2626',
  shapes: [
    '#0284c7', // Deep Sky
    '#6d28d9', // Deep Violet
    '#047857', // Deep Emerald
    '#b45309', // Deep Ochre
    '#be123c', // Crimson
    '#0e7490', // Deep Teal
    '#c2410c', // Burnt Orange
    '#a21caf', // Deep Fuchsia
  ],
};

export class ThemeManager {
  private mode: ThemeMode;
  private readonly store: StorageManager;
  private readonly listeners = new Set<(palette: ThemePalette) => void>();

  constructor(store: StorageManager = storage) {
    this.store = store;
    const saved = this.store.getPref<ThemeMode>('theme', 'light');
    this.mode = saved === 'dark' ? 'dark' : 'light';
    this.applyDom();
  }

  private applyDom(): void {
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-theme', this.mode);
    }
  }

  getMode(): ThemeMode {
    return this.mode;
  }

  getPalette(): ThemePalette {
    return this.mode === 'light' ? LIGHT_PALETTE : DARK_PALETTE;
  }

  setMode(mode: ThemeMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.store.setPref('theme', mode);
    this.applyDom();
    const palette = this.getPalette();
    for (const listener of this.listeners) {
      listener(palette);
    }
  }

  toggle(): ThemeMode {
    const next: ThemeMode = this.mode === 'dark' ? 'light' : 'dark';
    this.setMode(next);
    return next;
  }

  onChange(listener: (palette: ThemePalette) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }
}

export const themeManager = new ThemeManager();
