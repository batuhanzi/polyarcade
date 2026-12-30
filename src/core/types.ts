export type GameGenre = 'Arcade' | 'Puzzle' | 'Physics' | 'Card' | 'Board' | 'Quiz' | 'Idle';

export type ThemeMode = 'dark' | 'light';

export interface ControlHint {
  readonly keys: string;
  readonly action: string;
}

export interface ThemePalette {
  mode: ThemeMode;
  bg: string;
  canvasBg: string;
  surface: string;
  surfaceAlt: string;
  grid: string;
  border: string;
  ink: string;
  inkMuted: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
  /** 8 WCAG-vetted geometric colors (pastels on dark, deep saturated inks on light) */
  shapes: readonly [string, string, string, string, string, string, string, string];
}

export interface AudioSynth {
  isMuted: () => boolean;
  setMuted: (muted: boolean) => void;
  toggleMute: () => boolean;
  onChange: (listener: (muted: boolean) => void) => () => void;
  playClick: () => void;
  playBounce: (intensity?: number) => void;
  playMerge: (tier?: number) => void;
  playHit: () => void;
  playScore: (combo?: number) => void;
  playLevelUp: () => void;
  playFail: () => void;
  playWin: () => void;
  playPulse: (pitch?: number) => void;
}

export interface GameContext {
  /** Locked CSS: position:relative; width:100%; height:100%; overflow:hidden; user-select:none; touch-action:none; */
  container: HTMLElement;
  audio: AudioSynth;
  getTheme: () => ThemePalette;
  /** Live HUD score update only — never persists PB */
  onScoreUpdate: (score: number, sublabel?: string) => void;
  /** Scoped to meta.id & meta.lowerIsBetter; persists PB if beaten and returns true if new best */
  submitScore: (finalScore: number) => boolean;
  /** The stored best, to compare with before a score is final */
  getBest: () => number | null;
  /** Shows this in the header instead of the stored best, for a game whose modes have their own */
  showBest: (best: number | null) => void;
  /** Game-scoped state persistence (auto-namespaced to meta.id) */
  loadState: <T>(fallback: T) => T;
  saveState: <T>(data: T) => void;
  clearState: () => void;
  /** For a game's own "new run" button: same as the header Restart, including its prompt */
  requestRestart: () => void;
}

/**
 * 'user' = the player paused (button, P/Esc, header popover).
 * 'away' = the shell locked behind the cover; idle games credit this time on resume.
 */
export type PauseReason = 'user' | 'away';

export interface GameInstance {
  /**
   * Must be idempotent and respect internal modal pauses independently of shell pause.
   * May be called with 'away' while already paused by 'user' (lock with a popover open).
   */
  pause: (reason?: PauseReason) => void;
  resume: () => void;
  /** The shell always calls resume() first if the game was paused. */
  restart: () => void;
  /** Esc first closes an open in-game prompt or selection. Returns true if it closed one. */
  onEscape?: () => boolean;
  /**
   * True if this would discard a run the player can't get back; the shell then asks first.
   * A game that shows its own restart prompt answers true only for 'leave'.
   */
  losesRun?: (action: 'restart' | 'leave') => boolean;
  resize?: (width: number, height: number) => void;
  onThemeChange?: (palette: ThemePalette) => void;
  destroy: () => void;
}

export interface GameMeta {
  id: string;
  title: string;
  genre: GameGenre;
  tagline: string;
  controls: string;
  /** The same for a finger, without keys or hover: short parts joined with ' · ' */
  touchControls: string;
  /** Rules a new player can't guess. Shown once before the first game, then in the controls card. */
  rules?: readonly string[];
  scoreLabel: string;
  lowerIsBetter?: boolean;
  /** Idle games: time spent locked ('away') is credited on resume, up to the 8h offline cap */
  allowBackgroundProgress?: boolean;
  formatScore?: (score: number) => string;
  /** Best scores per mode for the games page, read from the game's saved state; null if none */
  describeBest?: (state: unknown) => string | null;
  accentColor: string;
  sessionLength?: string;
  controlHints?: readonly ControlHint[];
  thumbnailSvg: string;
  load: () => Promise<{ createGame: (ctx: GameContext) => GameInstance }>;
}
