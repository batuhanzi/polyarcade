import './style.css';
import { createHiDPICanvas, drawLabel, getPointerPos } from '../../core/canvas';
import { FxSystem } from '../../core/fx';
import { createGameLoop } from '../../core/loop';
import { isTouch } from '../../core/viewport';
import type { GameContext, GameInstance, ThemePalette } from '../../core/types';
import {
  FIELD_SLOW,
  FIELD_TICK,
  UPGRADE_DEFS,
  applyEvolution,
  applyUpgrade,
  canReroll,
  createInitialBuildState,
  dealDraft,
  evolutionHint,
  getEvolution,
  xpRequiredForLevel,
  type DraftCard,
  type PlayerBuildState,
  type UpgradeId,
} from './upgrades';

type EnemyKind = 'chaser' | 'splitter' | 'shard' | 'orbiter' | 'charger' | 'boss';

interface TrailPoint {
  x: number;
  y: number;
}

interface Enemy {
  id: number;
  kind: EnemyKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  xpValue: number;
  scoreValue: number;
  angle: number;
  hitFlash: number;
  bladeHitCd: number;
  fieldHitCd: number;
  // Orbiter AI
  orbitDir: number;
  shootCd: number;
  shootCharge: number;
  // Charger / Boss AI
  aiState: 'approach' | 'telegraph' | 'lunge' | 'recover';
  aiTimer: number;
  chargeCooldown: number;
  chargeDirX: number;
  chargeDirY: number;
  lungeTrail: TrailPoint[];
  lungeTrailTimer: number;
  // Boss extras
  bossName: string;
  bossRadialCd: number;
}

interface Projectile {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  life: number;
  pierceLeft: number;
  level: number;
  /** Turn rate towards the nearest enemy, in radians per second; 0 flies straight */
  homing: number;
  hitIds: Set<number>;
  trail: TrailPoint[];
  trailTimer: number;
}

interface EnemyShot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  life: number;
  colorIndex: number;
}

interface XpShard {
  x: number;
  y: number;
  value: number;
  magnetized: boolean;
  speed: number;
  age: number;
}

interface BeamVisual {
  /** Points where the beam hit */
  nodes: TrailPoint[];
  /** One jagged line, or one per jump when the beam forks */
  cracklePaths: TrailPoint[][];
  life: number;
  maxLife: number;
  level: number;
}

interface NovaWave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  damage: number;
  knockback: number;
  life: number;
  maxLife: number;
  level: number;
  hitIds: Set<number>;
}

/** What an evolved nova blast leaves behind */
interface NovaField {
  x: number;
  y: number;
  radius: number;
  damage: number;
  life: number;
  maxLife: number;
}

const MAX_ENEMIES = 120;
const MAX_XP_SHARDS = 150;
const MAX_PLAYER_TRAIL = 6;
const MAX_BOLT_TRAIL = 5;
const MAX_LUNGE_TRAIL = 5;
/** Spin of the second blade ring compared with the first */
const OUTER_SPIN = 0.75;
const PLAYER_RADIUS = 13;
const PLAYER_IFRAMES = 0.6;
const CHARGER_TELEGRAPH_TIME = 0.6;
const VICTORY_TIME_SECONDS = 300; // 5:00 milestone
const WAVE_INTERVAL_SECONDS = 30;
const GRID_MINOR = 48;
const GRID_MAJOR = 240;

const FOLLOW_ICON_SVG = `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10" cy="10" r="6"/><line x1="10" y1="2" x2="10" y2="5"/><line x1="10" y1="15" x2="10" y2="18"/><line x1="2" y1="10" x2="5" y2="10"/><line x1="15" y1="10" x2="18" y2="10"/><circle cx="10" cy="10" r="1.5" fill="currentColor"/></svg>`;

function formatTime(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function getUpgradeIconSvg(id: UpgradeId, color: string): string {
  switch (id) {
    case 'pulse':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20L14 10" stroke-opacity="0.55"/><polygon points="20,4 11,7 14,10 17,13" fill="${color}" fill-opacity="0.3"/><circle cx="17.5" cy="6.5" r="1.3" fill="${color}"/></svg>`;
    case 'blades':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="12" r="7.5" stroke-dasharray="4 3"/><polygon points="12,1.8 14.8,6.5 12,5.3 9.2,6.5" fill="${color}"/><polygon points="12,22.2 14.8,17.5 12,18.7 9.2,17.5" fill="${color}"/><polygon points="12,9.2 14.8,12 12,14.8 9.2,12" fill="${color}" fill-opacity="0.3"/></svg>`;
    case 'nova':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.8" aria-hidden="true"><polygon points="12,2.5 18.7,5.3 21.5,12 18.7,18.7 12,21.5 5.3,18.7 2.5,12 5.3,5.3" stroke-opacity="0.85"/><circle cx="12" cy="12" r="5" fill="${color}" fill-opacity="0.22"/><circle cx="12" cy="12" r="2" fill="${color}"/></svg>`;
    case 'ricochet':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3,17 9,7 15,15 21,6"/><polygon points="9,4.8 11.2,7 9,9.2 6.8,7" fill="${color}"/><polygon points="15,12.8 17.2,15 15,17.2 12.8,15" fill="${color}"/></svg>`;
    case 'magnet':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6v6a6 6 0 0 0 12 0V6"/><line x1="6" y1="9" x2="9" y2="9"/><line x1="15" y1="9" x2="18" y2="9"/><path d="M9.5 3.5L12 6l2.5-2.5" stroke-width="1.6" stroke-opacity="0.75"/></svg>`;
    case 'speed':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="4,17 10,12 4,7" stroke-opacity="0.55"/><polyline points="10,17 16,12 10,7"/><polyline points="15,17 21,12 15,7"/></svg>`;
    case 'vitality':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><polygon points="12,3 20,7.5 20,16.5 12,21 4,16.5 4,7.5" fill="${color}" fill-opacity="0.2"/><line x1="12" y1="8.5" x2="12" y2="15.5"/><line x1="8.5" y1="12" x2="15.5" y2="12"/></svg>`;
    case 'haste':
      return `<svg viewBox="0 0 24 24" fill="none" stroke="${color}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="13,2 5,13 11.5,13 10.5,22 19,11 12.5,11" fill="${color}" fill-opacity="0.26"/></svg>`;
  }
}

/** Builds a crisp crackling polyline between bounce nodes (2 jagged sub-segments per hop). */
function buildCracklePath(nodes: TrailPoint[], level: number): TrailPoint[] {
  if (nodes.length < 2) return nodes;
  const out: TrailPoint[] = [nodes[0]];
  const jag = 6 + level * 1.6;
  for (let i = 0; i < nodes.length - 1; i++) {
    const a = nodes[i];
    const b = nodes[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const scale = Math.min(1, len / 90);
    const s1 = (Math.random() < 0.5 ? -1 : 1) * jag * (0.6 + Math.random() * 0.5) * scale;
    const s2 = -s1 * (0.65 + Math.random() * 0.45);
    out.push({
      x: a.x + dx * 0.34 + nx * s1,
      y: a.y + dy * 0.34 + ny * s1,
    });
    out.push({
      x: a.x + dx * 0.68 + nx * s2,
      y: a.y + dy * 0.68 + ny * s2,
    });
    out.push(b);
  }
  return out;
}

/** Game units shown on every screen, whatever its shape */
const VIEW_AREA = 500_000;
/** Just outside the corners of the widest usual view */
const SPAWN_DISTANCE = 540;
/** Enemies left further behind than this come back in from the edge */
const RELOCATE_DISTANCE = 1300;
/** In a full endless swarm, enemies further than this are out of the fight and may be moved */
const RECYCLE_DISTANCE = 420;
/** Shortest time between groups of new enemies in endless mode, in seconds */
const ENDLESS_SPAWN_INTERVAL = 0.28;

export function createGame(ctx: GameContext): GameInstance {
  let theme: ThemePalette = ctx.getTheme();

  // Root wrapper inside ctx.container
  const root = document.createElement('div');
  root.className = 'os-root';
  ctx.container.appendChild(root);

  const surface = createHiDPICanvas(root);
  const fx = new FxSystem();

  // --- Studio DOM HUD ---
  const hudTop = document.createElement('div');
  hudTop.className = 'os-hud-top';

  const hudLeft = document.createElement('div');
  hudLeft.className = 'os-hud-left';

  const statCard = document.createElement('div');
  statCard.className = 'os-stat-card';

  const hpRow = document.createElement('div');
  hpRow.className = 'os-hp-row';
  const hpLabel = document.createElement('span');
  hpLabel.className = 'os-hp-label';
  const hpDot = document.createElement('span');
  hpDot.className = 'os-hp-dot';
  hpLabel.append(hpDot, document.createTextNode('Core HP'));
  const hpText = document.createElement('span');
  hpText.className = 'os-hp-text';
  hpRow.append(hpLabel, hpText);

  const hpTrack = document.createElement('div');
  hpTrack.className = 'os-hp-track';
  const hpFill = document.createElement('div');
  hpFill.className = 'os-hp-fill';
  hpTrack.appendChild(hpFill);

  const waveRow = document.createElement('div');
  waveRow.className = 'os-wave-row';
  const waveTag = document.createElement('span');
  waveTag.className = 'os-wave-tag';
  const timerTag = document.createElement('span');
  timerTag.className = 'os-timer-tag';
  waveRow.append(waveTag, timerTag);

  statCard.append(hpRow, hpTrack, waveRow);
  hudLeft.appendChild(statCard);

  const hudCenter = document.createElement('div');
  hudCenter.className = 'os-hud-center';

  const bossBar = document.createElement('div');
  bossBar.className = 'os-boss-bar';
  bossBar.hidden = true;
  const bossHeader = document.createElement('div');
  bossHeader.className = 'os-boss-header';
  const bossNameEl = document.createElement('span');
  const bossHpEl = document.createElement('span');
  bossHeader.append(bossNameEl, bossHpEl);
  const bossTrack = document.createElement('div');
  bossTrack.className = 'os-boss-track';
  const bossFill = document.createElement('div');
  bossFill.className = 'os-boss-fill';
  bossTrack.appendChild(bossFill);
  bossBar.append(bossHeader, bossTrack);

  const bannerEl = document.createElement('div');
  bannerEl.className = 'os-banner';

  hudCenter.append(bossBar, bannerEl);

  const hudRight = document.createElement('div');
  hudRight.className = 'os-hud-right';

  const followBtn = document.createElement('button');
  followBtn.type = 'button';
  followBtn.className = 'arcade-btn arcade-btn-sm os-follow-btn';
  followBtn.title = 'Toggle one-handed mouse steering';
  const followLabel = document.createElement('span');
  followBtn.innerHTML = FOLLOW_ICON_SVG;
  followBtn.appendChild(followLabel);
  hudRight.appendChild(followBtn);

  hudTop.append(hudLeft, hudCenter, hudRight);

  // Bottom HUD Strip
  const hudBottom = document.createElement('div');
  hudBottom.className = 'os-hud-bottom';

  const badgesStrip = document.createElement('div');
  badgesStrip.className = 'os-badges-strip';

  const xpWrap = document.createElement('div');
  xpWrap.className = 'os-xp-wrap';
  const xpLevelEl = document.createElement('span');
  xpLevelEl.className = 'os-xp-level';
  const xpTrack = document.createElement('div');
  xpTrack.className = 'os-xp-track';
  const xpFill = document.createElement('div');
  xpFill.className = 'os-xp-fill';
  xpTrack.appendChild(xpFill);
  const xpKillsEl = document.createElement('span');
  xpKillsEl.className = 'os-xp-kills';
  xpWrap.append(xpLevelEl, xpTrack, xpKillsEl);

  hudBottom.append(badgesStrip, xpWrap);

  // Upgrade Draft Overlay
  const draftOverlay = document.createElement('div');
  draftOverlay.className = 'arcade-overlay os-draft-overlay';
  draftOverlay.hidden = true;

  const draftModal = document.createElement('div');
  draftModal.className = 'arcade-modal os-draft-modal';
  const draftTitle = document.createElement('h2');
  const draftSub = document.createElement('p');
  draftSub.className = 'os-draft-sub';
  draftSub.innerHTML =
    isTouch() ? 'Select a core module' : 'Select a core module · Press <kbd class="arcade-kbd">1</kbd> <kbd class="arcade-kbd">2</kbd> <kbd class="arcade-kbd">3</kbd>';
  const draftGrid = document.createElement('div');
  draftGrid.className = 'os-draft-grid';
  const rerollBtn = document.createElement('button');
  rerollBtn.type = 'button';
  rerollBtn.className = 'arcade-btn arcade-btn-sm os-reroll-btn';
  draftModal.append(draftTitle, draftSub, draftGrid, rerollBtn);
  draftOverlay.appendChild(draftModal);

  // Victory / Game Over Modal Overlay
  const resultOverlay = document.createElement('div');
  resultOverlay.className = 'arcade-overlay';
  resultOverlay.hidden = true;

  const resultModal = document.createElement('div');
  resultModal.className = 'arcade-modal';
  const resultBadge = document.createElement('div');
  resultBadge.className = 'arcade-badge-best';
  resultBadge.textContent = 'New Best!';
  resultBadge.hidden = true;
  const resultHeading = document.createElement('h2');
  const resultDesc = document.createElement('p');
  const resultStats = document.createElement('div');
  resultStats.className = 'os-result-stats';
  const resultActions = document.createElement('div');
  resultActions.className = 'arcade-modal-actions';
  resultModal.append(resultBadge, resultHeading, resultDesc, resultStats, resultActions);
  resultOverlay.appendChild(resultModal);

  root.append(hudTop, hudBottom, draftOverlay, resultOverlay);

  // --- Independent Pause & Lifecycle Flags ---
  let destroyed = false;
  let shellPaused = false;
  let draftPaused = false;
  let victoryPaused = false;
  let gameOver = false;

  // --- Input State ---
  const heldKeys = new Set<string>();
  let mouseFollowEnabled = false;
  let pointerDown = false;
  let hasPointerPos = false;
  let pointerScreenX = 0;
  let pointerScreenY = 0;

  // --- Simulation State ---
  let started = false;
  let idleTime = 0;
  let visualClock = 0;
  let whisperAlpha = 1;
  let elapsed = 0;
  let lastScoreSecond = 0;
  let currentWave = 1;
  let endlessMode = false;
  let victoryReached = false;
  let runIsBest = false;
  let nextBossTime = 120;
  let bossSpawnCount = 0;

  let build: PlayerBuildState = createInitialBuildState();
  let level = 1;
  let xp = 0;
  let xpNeeded = xpRequiredForLevel(1);
  let pendingLevelUps = 0;
  let activeDraftChoices: DraftCard[] = [];
  let rerollUsed = false;

  let score = 0;
  let kills = 0;
  let lastReportedScore = -1;
  let lastReportedSub = '';

  let playerX = 0;
  let playerY = 0;
  let playerVx = 0;
  let playerVy = 0;
  let playerFacing = 0;
  let playerRingAngle = 0;
  let playerTrailTimer = 0;
  const playerTrail: TrailPoint[] = [];

  /**
   * Every screen shows the same amount of space, drawn larger or smaller, so the game is equally
   * hard everywhere. viewW and viewH are the size of the view in game units.
   */
  let zoom = 1;
  let viewW = 1;
  let viewH = 1;
  const updateView = (): void => {
    zoom = Math.sqrt((surface.width * surface.height) / VIEW_AREA);
    viewW = surface.width / zoom;
    viewH = surface.height / zoom;
  };
  updateView();

  let camX = 0;
  let camY = 0;
  let invulnTimer = 0;
  let damageFlash = 0;
  let magnetPulse = 0;

  // Weapon timers
  let pulseTimer = 0.25;
  let bladeAngle = 0;
  let novaTimer = 1.2;
  let pendingEchoTimer = 0;
  let ricochetTimer = 0.8;

  // Spawn & Entity pools
  let nextEnemyId = 1;
  let spawnTimer = 0.2;
  let bannerTimer = 0;

  const enemies: Enemy[] = [];
  const projectiles: Projectile[] = [];
  const enemyShots: EnemyShot[] = [];
  const xpShards: XpShard[] = [];
  const beamVisuals: BeamVisual[] = [];
  const novaWaves: NovaWave[] = [];
  const novaFields: NovaField[] = [];

  // Reusable spatial hash grid for O(N) enemy separation
  const sepGrid = new Map<number, Enemy[]>();

  const canSimulate = (): boolean =>
    !destroyed && !shellPaused && !draftPaused && !victoryPaused && !gameOver;

  const clearInputState = (): void => {
    heldKeys.clear();
    pointerDown = false;
  };

  const showBanner = (text: string, danger = false, duration = 2.6): void => {
    bannerEl.textContent = text;
    bannerEl.classList.toggle('is-danger', danger);
    bannerEl.classList.add('is-visible');
    bannerTimer = duration;
  };

  const syncScoreHud = (force = false): void => {
    const sub = `${formatTime(elapsed)} · Lv.${level}${endlessMode ? ' · ∞' : ''}`;
    if (force || score !== lastReportedScore || sub !== lastReportedSub) {
      lastReportedScore = score;
      lastReportedSub = sub;
      ctx.onScoreUpdate(score, sub);
    }
  };

  const syncDomHud = (): void => {
    const hpRatio = build.stats.maxHp > 0 ? Math.max(0, build.hp / build.stats.maxHp) : 0;
    const isMid = hpRatio <= 0.55 && hpRatio > 0.28;
    const isLow = hpRatio <= 0.28;
    hpText.textContent = `${Math.ceil(build.hp)} / ${build.stats.maxHp}`;
    hpFill.style.width = `${(hpRatio * 100).toFixed(1)}%`;
    hpFill.classList.toggle('is-mid', isMid);
    hpFill.classList.toggle('is-low', isLow);
    hpDot.classList.toggle('is-mid', isMid);
    hpDot.classList.toggle('is-low', isLow);

    waveTag.textContent = endlessMode ? `Endless W${currentWave}` : `Wave ${currentWave}`;
    timerTag.textContent = formatTime(elapsed);

    xpLevelEl.textContent = `Lv.${level}`;
    const xpPct = Math.min(100, (xp / Math.max(1, xpNeeded)) * 100);
    xpFill.style.width = `${xpPct.toFixed(1)}%`;
    xpKillsEl.textContent = `${kills} defeats`;

    // Boss bar
    let activeBoss: Enemy | null = null;
    for (let i = 0; i < enemies.length; i++) {
      if (enemies[i].kind === 'boss') {
        activeBoss = enemies[i];
        break;
      }
    }
    if (activeBoss) {
      bossBar.hidden = false;
      bossNameEl.textContent = activeBoss.bossName;
      bossHpEl.textContent = `${Math.ceil(activeBoss.hp)} / ${activeBoss.maxHp}`;
      bossFill.style.width = `${Math.max(0, (activeBoss.hp / activeBoss.maxHp) * 100).toFixed(1)}%`;
    } else {
      bossBar.hidden = true;
    }
  };

  const syncBadges = (): void => {
    badgesStrip.replaceChildren();
    for (const def of UPGRADE_DEFS) {
      const lv = build.levels[def.id];
      if (lv <= 0) continue;
      const color = theme.shapes[def.colorIndex];
      const badge = document.createElement('div');
      badge.className = 'os-badge';

      const iconWrap = document.createElement('span');
      iconWrap.className = 'os-badge-icon';
      iconWrap.innerHTML = getUpgradeIconSvg(def.id, color);

      const evolution = build.evolved.some((id) => id === def.id) ? getEvolution(def.id) : null;
      const nameSpan = document.createElement('span');
      nameSpan.textContent = evolution?.shortName ?? def.shortName;

      const lvSpan = document.createElement('span');
      lvSpan.className = 'os-badge-lv';
      if (evolution) {
        badge.classList.add('is-evolved');
        badge.style.setProperty('--os-card-accent', color);
        lvSpan.textContent = 'EVO';
      } else if (lv >= def.maxLevel) {
        lvSpan.classList.add('is-max');
        lvSpan.textContent = 'MAX';
      } else {
        lvSpan.textContent = `Lv.${lv}`;
      }
      badge.append(iconWrap, nameSpan, lvSpan);
      badgesStrip.appendChild(badge);
    }
  };

  const syncFollowButton = (): void => {
    followLabel.textContent = mouseFollowEnabled ? 'Follow: On' : 'Follow: Off';
    followBtn.classList.toggle('is-active', mouseFollowEnabled);
    followBtn.setAttribute('aria-pressed', String(mouseFollowEnabled));
  };

  // --- Loop Declaration ---
  const loop = createGameLoop((dt) => {
    update(dt);
    render();
  });

  const syncLoop = (): void => {
    if (canSimulate()) {
      loop.start();
    } else {
      loop.stop();
    }
  };

  // --- Upgraded 3-Card Draft Modal ---
  const renderDraftCards = (): void => {
    draftTitle.textContent = `Level ${level} — Upgrade Core`;
    draftGrid.replaceChildren();

    activeDraftChoices.forEach(({ def, evolution }, idx) => {
      const currentLv = build.levels[def.id];
      const nextLv = currentLv + 1;
      const accentColor = theme.shapes[def.colorIndex];

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'os-upgrade-card';
      card.classList.toggle('is-evolution', evolution !== null);
      card.style.setProperty('--os-card-accent', accentColor);

      const top = document.createElement('div');
      top.className = 'os-upgrade-card-top';

      const iconBox = document.createElement('div');
      iconBox.className = 'os-upgrade-icon';
      iconBox.innerHTML = getUpgradeIconSvg(def.id, accentColor);

      const keyChip = document.createElement('kbd');
      keyChip.className = 'arcade-kbd';
      keyChip.textContent = String(idx + 1);
      top.append(iconBox, keyChip);

      const titleRow = document.createElement('div');
      titleRow.className = 'os-upgrade-title-row';

      const nameEl = document.createElement('span');
      nameEl.className = 'os-upgrade-name';
      nameEl.textContent = evolution?.name ?? def.name;

      const tierEl = document.createElement('span');
      tierEl.className = 'os-upgrade-tier';
      if (evolution) {
        tierEl.classList.add('is-evolve');
        tierEl.textContent = 'EVOLVE';
      } else if (currentLv === 0) {
        tierEl.classList.add('is-new');
        tierEl.textContent = 'NEW';
      } else if (nextLv >= def.maxLevel) {
        tierEl.classList.add('is-max');
        tierEl.textContent = 'MAX';
      } else {
        tierEl.textContent = `Lv.${currentLv} → ${nextLv}`;
      }
      titleRow.append(nameEl, tierEl);

      const descEl = document.createElement('p');
      descEl.className = 'os-upgrade-desc';
      descEl.textContent = evolution?.description ?? def.describeLevel(nextLv);

      const hint = evolution ? `Evolved ${def.name}` : evolutionHint(build, def.id);
      const hintEl = document.createElement('p');
      hintEl.className = 'os-upgrade-hint';
      hintEl.textContent = hint;

      const footer = document.createElement('div');
      footer.className = 'os-upgrade-footer';

      const catEl = document.createElement('span');
      catEl.className = 'os-upgrade-cat';
      catEl.textContent = def.category === 'weapon' ? 'Auto-Weapon' : 'Core Module';

      const pips = document.createElement('div');
      pips.className = 'os-pips';
      for (let p = 1; p <= def.maxLevel; p++) {
        const pip = document.createElement('span');
        pip.className = 'os-pip';
        if (p <= currentLv) pip.classList.add('is-filled');
        else if (p === nextLv) pip.classList.add('is-next');
        pips.appendChild(pip);
      }

      footer.append(catEl, pips);
      card.append(top, titleRow, descEl);
      if (hint) card.append(hintEl);
      card.append(footer);
      card.addEventListener('click', () => {
        card.blur();
        selectDraftChoice(idx);
      });

      draftGrid.appendChild(card);
    });

    const available = !rerollUsed && canReroll(build, activeDraftChoices);
    rerollBtn.disabled = !available;
    rerollBtn.textContent = rerollUsed
      ? 'Reroll used'
      : available
        ? 'Reroll cards (once per run)'
        : 'No other cards to deal';
    if (available && !isTouch()) {
      const key = document.createElement('kbd');
      key.className = 'arcade-kbd';
      key.textContent = '4';
      rerollBtn.append(key);
    }
  };

  const openNextDraft = (): void => {
    if (gameOver || victoryPaused) return;
    const choices = dealDraft(build);
    if (choices.length === 0) {
      pendingLevelUps = Math.max(0, pendingLevelUps - 1);
      score += 250;
      build = {
        ...build,
        hp: Math.min(build.stats.maxHp, build.hp + 25),
      };
      fx.floatText(playerX, playerY - 26, 'OVERDRIVE +250 · +25 HP', theme.warning, {
        size: 14,
        life: 1.0,
      });
      syncScoreHud();
      syncDomHud();
      // The previous pick may have been the last upgrade: close its draft instead of freezing
      draftPaused = false;
      draftOverlay.hidden = true;
      syncLoop();
      return;
    }

    activeDraftChoices = choices;
    draftPaused = true;
    // Keep heldKeys: a key still down after the pick should keep steering
    pointerDown = false;
    renderDraftCards();
    draftOverlay.hidden = false;
    syncLoop();
    render();
  };

  const rerollDraft = (): void => {
    if (!draftPaused || shellPaused || gameOver || victoryPaused) return;
    if (rerollUsed || !canReroll(build, activeDraftChoices)) return;
    ctx.audio.playClick();
    rerollUsed = true;
    const shown = activeDraftChoices.filter((card) => !card.evolution).map((card) => card.def.id);
    activeDraftChoices = dealDraft(build, 3, Math.random, shown);
    renderDraftCards();
  };
  rerollBtn.addEventListener('click', () => {
    rerollBtn.blur();
    rerollDraft();
  });

  const selectDraftChoice = (index: number): void => {
    if (!draftPaused || shellPaused || gameOver || victoryPaused) return;
    const card = activeDraftChoices[index];
    if (!card) return;
    const { def: chosen, evolution } = card;

    ctx.audio.playClick();
    if (evolution) {
      build = applyEvolution(build, evolution.weapon);
      ctx.audio.playLevelUp();
      showBanner(`${chosen.name} evolved: ${evolution.name}`, false, 2.8);
    } else {
      build = applyUpgrade(build, chosen.id);
    }
    pendingLevelUps = Math.max(0, pendingLevelUps - 1);
    activeDraftChoices = [];

    fx.shockwave(playerX, playerY, theme.shapes[chosen.colorIndex], {
      startRadius: 14,
      maxRadius: evolution ? 190 : 96,
      life: evolution ? 0.6 : 0.42,
      lineWidth: 2.5,
    });
    fx.floatText(
      playerX,
      playerY - 26,
      evolution?.name ?? `${chosen.shortName} Lv.${build.levels[chosen.id]}`,
      theme.shapes[chosen.colorIndex],
      { size: 14, life: 0.9 }
    );

    syncBadges();
    syncDomHud();

    if (pendingLevelUps > 0) {
      openNextDraft();
      return;
    }

    draftPaused = false;
    draftOverlay.hidden = true;
    syncLoop();
  };

  // --- Victory & Game Over Modals ---
  const buildResultStatsDom = (): void => {
    resultStats.replaceChildren();
    const rows: Array<[string, string]> = [
      ['Score', score.toLocaleString('en-US')],
      ['Survived', formatTime(elapsed)],
      ['Level', `Lv.${level}`],
      ['Defeated', kills.toLocaleString('en-US')],
    ];
    for (const [label, value] of rows) {
      const box = document.createElement('div');
      box.className = 'os-result-stat';
      const lEl = document.createElement('span');
      lEl.className = 'os-result-stat-label';
      lEl.textContent = label;
      const vEl = document.createElement('span');
      vEl.className = 'os-result-stat-value';
      vEl.textContent = value;
      box.append(lEl, vEl);
      resultStats.appendChild(box);
    }
  };

  /** Safe to call repeatedly: remembers whether this run has beaten the stored best. */
  const submitRun = (): boolean => {
    if (score > 0 && ctx.submitScore(score)) runIsBest = true;
    return runIsBest;
  };

  const openVictoryModal = (): void => {
    victoryReached = true;
    victoryPaused = true;
    score += 500;
    clearInputState();
    ctx.audio.playWin();
    syncScoreHud(true);
    const isBest = submitRun();

    resultBadge.hidden = !isBest;
    resultHeading.textContent = '5:00 Sector Cleared!';
    resultDesc.textContent =
      'You survived the swarm (+500 Victory Bonus). Push further into Endless Overdrive or start a fresh run.';
    buildResultStatsDom();

    resultActions.replaceChildren();
    const endlessBtn = document.createElement('button');
    endlessBtn.type = 'button';
    endlessBtn.className = 'arcade-btn arcade-btn-primary';
    endlessBtn.textContent = 'Continue Endless';
    endlessBtn.addEventListener('click', () => {
      endlessBtn.blur();
      ctx.audio.playClick();
      endlessMode = true;
      victoryPaused = false;
      resultOverlay.hidden = true;
      showBanner('ENDLESS OVERDRIVE ENGAGED', false, 3.0);
      syncScoreHud(true);
      syncDomHud();
      if (pendingLevelUps > 0) {
        openNextDraft();
      } else {
        syncLoop();
      }
    });

    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'arcade-btn';
    replayBtn.textContent = 'Play Again';
    replayBtn.addEventListener('click', () => {
      replayBtn.blur();
      ctx.audio.playClick();
      resetRun();
    });

    resultActions.append(endlessBtn, replayBtn);
    resultOverlay.hidden = false;
    syncLoop();
    render();
  };

  const openGameOverModal = (): void => {
    gameOver = true;
    draftPaused = false;
    victoryPaused = false;
    draftOverlay.hidden = true;
    clearInputState();
    ctx.audio.playFail();
    syncScoreHud(true);
    const isBest = submitRun();

    resultBadge.hidden = !isBest;
    resultHeading.textContent = 'Core Shattered';
    resultDesc.textContent = endlessMode
      ? `Fell in Endless Wave ${currentWave} at ${formatTime(elapsed)}.`
      : `Survived to Wave ${currentWave} (${formatTime(elapsed)}).`;
    buildResultStatsDom();

    resultActions.replaceChildren();
    const replayBtn = document.createElement('button');
    replayBtn.type = 'button';
    replayBtn.className = 'arcade-btn arcade-btn-primary';
    replayBtn.textContent = 'Play Again';
    replayBtn.addEventListener('click', () => {
      replayBtn.blur();
      ctx.audio.playClick();
      resetRun();
    });

    resultActions.appendChild(replayBtn);
    resultOverlay.hidden = false;
    syncLoop();
    render();
  };

  // --- Enemy & Shard Spawning ---
  const spawnEnemyAt = (kind: EnemyKind, x: number, y: number, waveScale: number): Enemy => {
    const hpMult = 1 + (waveScale - 1) * 0.16 + (endlessMode ? (waveScale - 10) * 0.12 : 0);
    const spdMult = 1 + Math.min(0.45, (waveScale - 1) * 0.032);

    let radius = 12;
    let maxHp = 24;
    let speed = 104;
    let damage = 12;
    let xpValue = 3;
    let scoreValue = 15;
    let bossName = '';

    switch (kind) {
      case 'chaser':
        radius = 12;
        maxHp = Math.round(24 * hpMult);
        speed = 104 * spdMult;
        damage = 12;
        xpValue = 3;
        scoreValue = 15;
        break;
      case 'splitter':
        radius = 15;
        maxHp = Math.round(44 * hpMult);
        speed = 76 * spdMult;
        damage = 15;
        xpValue = 6;
        scoreValue = 30;
        break;
      case 'shard':
        radius = 8.5;
        maxHp = Math.round(14 * hpMult);
        speed = 132 * spdMult;
        damage = 9;
        xpValue = 2;
        scoreValue = 10;
        break;
      case 'orbiter':
        radius = 13;
        maxHp = Math.round(34 * hpMult);
        speed = 96 * spdMult;
        damage = 12;
        xpValue = 5;
        scoreValue = 40;
        break;
      case 'charger':
        radius = 16;
        maxHp = Math.round(62 * hpMult);
        speed = 74 * spdMult;
        damage = 20;
        xpValue = 9;
        scoreValue = 50;
        break;
      case 'boss': {
        bossSpawnCount++;
        const bossScale = 1 + (bossSpawnCount - 1) * 0.95;
        radius = 30;
        maxHp = Math.round(640 * bossScale);
        speed = 66 * spdMult;
        damage = 24;
        xpValue = 16;
        scoreValue = 500;
        bossName =
          bossSpawnCount === 1
            ? 'HEXA WARDEN'
            : bossSpawnCount === 2
              ? 'OMEGA SOVEREIGN'
              : `APEX CORE MK.${bossSpawnCount}`;
        break;
      }
    }

    const enemy: Enemy = {
      id: nextEnemyId++,
      kind,
      x,
      y,
      vx: 0,
      vy: 0,
      radius,
      hp: maxHp,
      maxHp,
      speed,
      damage,
      xpValue,
      scoreValue,
      angle: Math.random() * Math.PI * 2,
      hitFlash: 0,
      bladeHitCd: 0,
      fieldHitCd: 0,
      orbitDir: Math.random() < 0.5 ? -1 : 1,
      shootCd: 1.5 + Math.random() * 1.4,
      shootCharge: 0,
      aiState: 'approach',
      aiTimer: 0,
      chargeCooldown: 1.6 + Math.random() * 1.2,
      chargeDirX: 1,
      chargeDirY: 0,
      lungeTrail: [],
      lungeTrailTimer: 0,
      bossName,
      bossRadialCd: 3.2,
    };

    enemies.push(enemy);
    return enemy;
  };

  const getSpawnPosOutsideView = (extraMargin = 64): TrailPoint => {
    // The same distance in every direction and on every screen
    const angle = Math.random() * Math.PI * 2;
    const dist = SPAWN_DISTANCE + extraMargin;
    return { x: camX + Math.cos(angle) * dist, y: camY + Math.sin(angle) * dist };
  };

  const pickWaveEnemyKind = (wave: number): EnemyKind => {
    const r = Math.random();
    if (wave <= 1) return 'chaser';
    if (wave === 2) return r < 0.72 ? 'chaser' : 'splitter';
    if (wave === 3) {
      if (r < 0.52) return 'chaser';
      if (r < 0.78) return 'splitter';
      return 'orbiter';
    }
    if (wave <= 6) {
      if (r < 0.42) return 'chaser';
      if (r < 0.65) return 'splitter';
      if (r < 0.84) return 'orbiter';
      return 'charger';
    }
    if (r < 0.34) return 'chaser';
    if (r < 0.58) return 'splitter';
    if (r < 0.79) return 'orbiter';
    return 'charger';
  };

  /** Index of the enemy furthest from the player, bosses aside; -1 if there is none */
  const findFarthestEnemy = (): number => {
    let farIdx = -1;
    let farDistSq = -1;
    for (let i = 0; i < enemies.length; i++) {
      if (enemies[i].kind === 'boss') continue;
      const dx = enemies[i].x - playerX;
      const dy = enemies[i].y - playerY;
      const d2 = dx * dx + dy * dy;
      if (d2 > farDistSq) {
        farDistSq = d2;
        farIdx = i;
      }
    }
    return farIdx;
  };

  const spawnMiniBoss = (): void => {
    if (enemies.length >= MAX_ENEMIES) {
      const farIdx = findFarthestEnemy();
      if (farIdx >= 0) {
        enemies.splice(farIdx, 1);
      }
    }

    const pos = getSpawnPosOutsideView(90);
    const boss = spawnEnemyAt('boss', pos.x, pos.y, currentWave);
    fx.shockwave(boss.x, boss.y, theme.danger, {
      startRadius: 16,
      maxRadius: 130,
      life: 0.55,
      lineWidth: 3,
    });
    fx.shakeScreen(6, 0.25);
    showBanner(`WARNING: ${boss.bossName} INBOUND`, true, 3.4);
  };

  const spawnXpShard = (x: number, y: number, value: number): void => {
    xpShards.push({
      x,
      y,
      value,
      magnetized: false,
      speed: 0,
      age: 0,
    });
    if (xpShards.length > MAX_XP_SHARDS) {
      mergeExcessXpShards();
    }
  };

  const mergeExcessXpShards = (): void => {
    while (xpShards.length > MAX_XP_SHARDS) {
      let srcIdx = 0;
      let maxDistSq = -1;
      const sampleCount = Math.min(24, xpShards.length);
      for (let i = 0; i < sampleCount; i++) {
        const s = xpShards[i];
        if (s.magnetized) continue;
        const dx = s.x - playerX;
        const dy = s.y - playerY;
        const d2 = dx * dx + dy * dy;
        if (d2 > maxDistSq) {
          maxDistSq = d2;
          srcIdx = i;
        }
      }

      const src = xpShards[srcIdx];
      let bestPartner = srcIdx === 0 ? 1 : 0;
      let bestDistSq = Infinity;
      for (let i = 0; i < xpShards.length; i++) {
        if (i === srcIdx) continue;
        const other = xpShards[i];
        const dx = other.x - src.x;
        const dy = other.y - src.y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestDistSq) {
          bestDistSq = d2;
          bestPartner = i;
        }
      }

      const partner = xpShards[bestPartner];
      const totalVal = partner.value + src.value;
      partner.x = (partner.x * partner.value + src.x * src.value) / totalVal;
      partner.y = (partner.y * partner.value + src.y * src.value) / totalVal;
      partner.value = totalVal;
      xpShards.splice(srcIdx, 1);
    }
  };

  // --- Combat & Damage ---
  const enemyColor = (kind: EnemyKind): string => {
    switch (kind) {
      case 'chaser':
        return theme.shapes[4];
      case 'splitter':
      case 'shard':
        return theme.shapes[6];
      case 'orbiter':
        return theme.shapes[1];
      case 'charger':
        return theme.shapes[3];
      case 'boss':
        return theme.shapes[7];
    }
  };

  const damageEnemy = (
    enemy: Enemy,
    amount: number,
    knockX = 0,
    knockY = 0,
    accentOverride?: string,
    showNumber = true
  ): boolean => {
    if (enemy.hp <= 0) return false;
    enemy.hp -= amount;
    enemy.hitFlash = 0.12;

    const resist = enemy.kind === 'boss' ? 0.14 : enemy.kind === 'charger' ? 0.45 : 1;
    enemy.vx += knockX * resist;
    enemy.vy += knockY * resist;

    if (showNumber) {
      const jitterX = (Math.random() - 0.5) * 14;
      fx.floatText(
        enemy.x + jitterX,
        enemy.y - enemy.radius - 4,
        String(Math.round(amount)),
        accentOverride ?? (amount >= 36 ? theme.warning : theme.ink),
        { size: amount >= 40 ? 14 : 12, life: 0.48, vy: -44 }
      );
    }

    if (enemy.hp <= 0) {
      handleEnemyDeath(enemy);
      return true;
    }
    return false;
  };

  const handleEnemyDeath = (enemy: Enemy): void => {
    const col = enemyColor(enemy.kind);
    kills++;
    score += enemy.scoreValue;

    const shape =
      enemy.kind === 'chaser' || enemy.kind === 'shard'
        ? 'triangle'
        : enemy.kind === 'splitter'
          ? 'square'
          : 'circle';

    fx.burst(enemy.x, enemy.y, col, enemy.kind === 'boss' ? 28 : 9, {
      speedMin: 55,
      speedMax: enemy.kind === 'boss' ? 280 : 175,
      size: enemy.kind === 'boss' ? 6 : 3.8,
      life: enemy.kind === 'boss' ? 0.65 : 0.38,
      shape,
    });

    if (enemy.kind === 'boss') {
      fx.shockwave(enemy.x, enemy.y, col, {
        startRadius: 14,
        maxRadius: 140,
        life: 0.5,
        lineWidth: 3.5,
      });
      fx.shakeScreen(9, 0.28);
      fx.freeze(0.045);
      ctx.audio.playWin();
      for (let i = 0; i < 10; i++) {
        const a = (Math.PI * 2 * i) / 10 + Math.random() * 0.25;
        const d = 18 + Math.random() * 28;
        spawnXpShard(enemy.x + Math.cos(a) * d, enemy.y + Math.sin(a) * d, 14);
      }
      build = {
        ...build,
        hp: Math.min(build.stats.maxHp, build.hp + 20),
      };
      fx.floatText(enemy.x, enemy.y - 24, `${enemy.bossName} DEFEATED · +500`, theme.warning, {
        size: 15,
        life: 1.2,
      });
      fx.floatText(playerX, playerY - 24, '+20 HP', theme.success, {
        size: 14,
        life: 0.9,
      });
    } else {
      fx.shockwave(enemy.x, enemy.y, col, {
        startRadius: enemy.radius * 0.5,
        maxRadius: enemy.radius * 2.2,
        life: 0.24,
        lineWidth: 1.8,
      });
      spawnXpShard(enemy.x, enemy.y, enemy.xpValue);

      if (enemy.kind === 'splitter') {
        ctx.audio.playBounce(0.7);
        const room = Math.max(0, MAX_ENEMIES - (enemies.length - 1));
        const count = Math.min(2, room);
        const baseAngle = Math.random() * Math.PI * 2;
        for (let i = 0; i < count; i++) {
          const a = baseAngle + i * Math.PI + (Math.random() - 0.5) * 0.4;
          const child = spawnEnemyAt(
            'shard',
            enemy.x + Math.cos(a) * 12,
            enemy.y + Math.sin(a) * 12,
            currentWave
          );
          child.vx = Math.cos(a) * 175;
          child.vy = Math.sin(a) * 175;
        }
      }
    }
  };

  const damagePlayer = (amount: number): void => {
    if (invulnTimer > 0 || gameOver) return;
    const nextHp = Math.max(0, build.hp - amount);
    build = { ...build, hp: nextHp };
    invulnTimer = PLAYER_IFRAMES;
    damageFlash = 1.0;

    fx.shakeScreen(7.5, 0.22);
    fx.freeze(0.032);
    fx.burst(playerX, playerY, theme.danger, 14, {
      speedMin: 80,
      speedMax: 220,
      size: 4.5,
      life: 0.42,
      shape: 'triangle',
    });
    fx.shockwave(playerX, playerY, theme.danger, {
      startRadius: 12,
      maxRadius: 72,
      life: 0.34,
      lineWidth: 2.5,
    });
    fx.floatText(playerX, playerY - 24, `-${Math.round(amount)}`, theme.danger, {
      size: 15,
      life: 0.7,
    });
    ctx.audio.playHit();
    syncDomHud();

    if (nextHp <= 0) {
      openGameOverModal();
    }
  };

  // --- Weapons ---
  const findNearestEnemy = (
    fromX: number,
    fromY: number,
    maxRange: number,
    exclude?: Set<number>
  ): Enemy | null => {
    let best: Enemy | null = null;
    let bestDistSq = maxRange * maxRange;
    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.hp <= 0) continue;
      if (exclude && exclude.has(e.id)) continue;
      const dx = e.x - fromX;
      const dy = e.y - fromY;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = e;
      }
    }
    return best;
  };

  const firePulseWeapon = (): void => {
    const pStats = build.stats.pulse;
    if (pStats.level <= 0) return;

    const target = findNearestEnemy(playerX, playerY, pStats.range);
    if (!target) {
      pulseTimer = 0.08;
      return;
    }

    const baseAngle = Math.atan2(target.y - playerY, target.x - playerX);
    const cos = Math.cos(baseAngle);
    const sin = Math.sin(baseAngle);
    const perpX = -sin;
    const perpY = cos;
    const count = pStats.projectiles;

    const spawnBolt = (angleOffset: number, sideOffset: number): void => {
      const a = baseAngle + angleOffset;
      const sx = playerX + Math.cos(a) * 14 + perpX * sideOffset;
      const sy = playerY + Math.sin(a) * 14 + perpY * sideOffset;
      projectiles.push({
        x: sx,
        y: sy,
        vx: Math.cos(a) * pStats.speed,
        vy: Math.sin(a) * pStats.speed,
        radius: pStats.level >= 5 ? 5.6 : 4.6,
        damage: pStats.damage,
        life: pStats.homing > 0 ? 1.4 : 0.95,
        pierceLeft: pStats.pierce,
        level: pStats.level,
        homing: pStats.homing,
        hitIds: new Set<number>(),
        trail: [{ x: sx, y: sy }],
        trailTimer: 0,
      });
    };

    if (count === 1) {
      spawnBolt(0, 0);
    } else if (count === 2) {
      spawnBolt(-0.025, -6.5);
      spawnBolt(0.025, 6.5);
    } else if (count === 3) {
      spawnBolt(-0.14, 0);
      spawnBolt(0, 0);
      spawnBolt(0.14, 0);
    } else if (pStats.homing > 0) {
      // Seekers fan out wide and curve back in
      for (const a of [-1.1, -0.4, 0.4, 1.1]) spawnBolt(a, 0);
    } else {
      spawnBolt(-0.2, -5);
      spawnBolt(-0.055, -5);
      spawnBolt(0.055, 5);
      spawnBolt(0.2, 5);
    }

    ctx.audio.playPulse(1.0 + pStats.level * 0.07);
    pulseTimer = nextCooldown(pulseTimer, pStats.cooldown);
  };

  /** Carries the overshoot of the last frame over, so the fire rate is the same at any fps. */
  const nextCooldown = (timer: number, cooldown: number): number =>
    Math.max(cooldown * 0.5, cooldown + Math.min(0, timer));

  const triggerNovaWave = (damageScale = 1): void => {
    const nStats = build.stats.nova;
    novaWaves.push({
      x: playerX,
      y: playerY,
      radius: 16,
      maxRadius: nStats.radius,
      damage: nStats.damage * damageScale,
      knockback: nStats.knockback,
      life: 0.38,
      maxLife: 0.38,
      level: nStats.level,
      hitIds: new Set<number>(),
    });
    ctx.audio.playPulse(0.62);
  };

  const fireRicochetWeapon = (): void => {
    const rStats = build.stats.ricochet;
    if (rStats.level <= 0) return;

    const first = findNearestEnemy(playerX, playerY, rStats.range);
    if (!first) {
      ricochetTimer = 0.14;
      return;
    }

    const visited = new Set<number>([first.id]);
    const nodes: TrailPoint[] = [{ x: playerX, y: playerY }];
    const branches: TrailPoint[][] = [];
    const queue = [{ target: first, from: nodes[0] }];

    // Without forks each enemy adds one jump to the queue, which makes a single chain
    for (let hit = 0; hit < queue.length && hit <= rStats.bounces; hit++) {
      const { target, from } = queue[hit];
      const point = { x: target.x, y: target.y };
      nodes.push(point);
      if (rStats.forks > 1) branches.push([from, point]);
      const dx = point.x - from.x;
      const dy = point.y - from.y;
      const len = Math.hypot(dx, dy) || 1;
      damageEnemy(
        target,
        rStats.damage,
        (dx / len) * 65,
        (dy / len) * 65,
        theme.shapes[1]
      );
      fx.burst(point.x, point.y, theme.shapes[1], 4, {
        speedMin: 40,
        speedMax: 120,
        size: 3,
        life: 0.24,
        shape: 'circle',
      });

      for (let f = 0; f < rStats.forks && queue.length <= rStats.bounces; f++) {
        const next = findNearestEnemy(point.x, point.y, rStats.bounceRange, visited);
        if (!next) break;
        visited.add(next.id);
        queue.push({ target: next, from: point });
      }
    }

    beamVisuals.push({
      nodes,
      cracklePaths: (rStats.forks > 1 ? branches : [nodes]).map((path) =>
        buildCracklePath(path, rStats.level)
      ),
      life: 0.28,
      maxLife: 0.28,
      level: rStats.level,
    });
    ctx.audio.playPulse(1.45);
    ricochetTimer = nextCooldown(ricochetTimer, rStats.cooldown);
  };

  // --- Start / Reset ---
  const activateRun = (): void => {
    if (started) return;
    started = true;
    for (let i = 0; i < 5; i++) {
      const a = (Math.PI * 2 * i) / 5 + Math.random() * 0.35;
      const dist = 360;
      spawnEnemyAt('chaser', playerX + Math.cos(a) * dist, playerY + Math.sin(a) * dist, 1);
    }
    showBanner('WAVE 1 · SURVIVE 5:00', false, 2.2);
  };

  const resetRun = (): void => {
    submitRun(); // An abandoned run still counts
    runIsBest = false;
    shellPaused = false;
    draftPaused = false;
    victoryPaused = false;
    gameOver = false;
    draftOverlay.hidden = true;
    resultOverlay.hidden = true;
    clearInputState();

    started = false;
    idleTime = 0;
    visualClock = 0;
    whisperAlpha = 1;
    elapsed = 0;
    lastScoreSecond = 0;
    currentWave = 1;
    endlessMode = false;
    victoryReached = false;
    nextBossTime = 120;
    bossSpawnCount = 0;

    build = createInitialBuildState();
    level = 1;
    xp = 0;
    xpNeeded = xpRequiredForLevel(1);
    pendingLevelUps = 0;
    activeDraftChoices = [];
    rerollUsed = false;

    score = 0;
    kills = 0;
    lastReportedScore = -1;
    lastReportedSub = '';

    playerX = 0;
    playerY = 0;
    playerVx = 0;
    playerVy = 0;
    playerFacing = -Math.PI / 2;
    playerRingAngle = 0;
    playerTrailTimer = 0;
    playerTrail.length = 0;

    camX = 0;
    camY = 0;
    invulnTimer = 0;
    damageFlash = 0;
    magnetPulse = 0;

    pulseTimer = 0.25;
    bladeAngle = 0;
    novaTimer = 1.2;
    pendingEchoTimer = 0;
    ricochetTimer = 0.8;

    nextEnemyId = 1;
    spawnTimer = 0.35;
    bannerTimer = 0;
    bannerEl.classList.remove('is-visible');

    enemies.length = 0;
    projectiles.length = 0;
    enemyShots.length = 0;
    xpShards.length = 0;
    beamVisuals.length = 0;
    novaWaves.length = 0;
    novaFields.length = 0;
    fx.clear();

    syncBadges();
    syncDomHud();
    syncScoreHud(true);
    render();
    syncLoop();
  };

  // --- Simulation Update ---
  const update = (rawDt: number): void => {
    if (!canSimulate()) return;

    const dt = fx.update(rawDt);
    visualClock += rawDt;
    playerRingAngle += rawDt * 1.45;

    if (bannerTimer > 0) {
      bannerTimer -= rawDt;
      if (bannerTimer <= 0) {
        bannerEl.classList.remove('is-visible');
      }
    }

    if (damageFlash > 0) {
      damageFlash = Math.max(0, damageFlash - rawDt * 2.9);
    }

    if (magnetPulse > 0) {
      magnetPulse = Math.max(0, magnetPulse - rawDt * 2.4);
    }

    // Compute desired movement input
    let moveX = 0;
    let moveY = 0;
    if (heldKeys.has('KeyW') || heldKeys.has('ArrowUp')) moveY -= 1;
    if (heldKeys.has('KeyS') || heldKeys.has('ArrowDown')) moveY += 1;
    if (heldKeys.has('KeyA') || heldKeys.has('ArrowLeft')) moveX -= 1;
    if (heldKeys.has('KeyD') || heldKeys.has('ArrowRight')) moveX += 1;

    let inputMag = Math.hypot(moveX, moveY);
    if (inputMag > 0) {
      moveX /= inputMag;
      moveY /= inputMag;
      if (!started) activateRun();
    } else if ((pointerDown || mouseFollowEnabled) && hasPointerPos) {
      const worldPtrX = pointerScreenX - viewW * 0.5 + camX;
      const worldPtrY = pointerScreenY - viewH * 0.5 + camY;
      const dx = worldPtrX - playerX;
      const dy = worldPtrY - playerY;
      const dist = Math.hypot(dx, dy);
      if (dist > 10) {
        const ramp = Math.min(1, (dist - 10) / 36);
        moveX = (dx / dist) * ramp;
        moveY = (dy / dist) * ramp;
        inputMag = ramp;
        if (!started && (pointerDown || dist > 16)) {
          activateRun();
        }
      }
    }

    if (!started) {
      idleTime += rawDt;
      return;
    }

    if (whisperAlpha > 0) {
      whisperAlpha = Math.max(0, whisperAlpha - rawDt * 2.6);
    }

    if (dt <= 0) return;

    // Timers & Waves
    elapsed += dt;

    const wholeSec = Math.floor(elapsed);
    if (wholeSec > lastScoreSecond) {
      score += (wholeSec - lastScoreSecond) * 5;
      lastScoreSecond = wholeSec;
    }

    const nextWave = Math.floor(elapsed / WAVE_INTERVAL_SECONDS) + 1;
    if (nextWave > currentWave) {
      currentWave = nextWave;
      score += 100;
      const waveLabel = endlessMode ? `ENDLESS WAVE ${currentWave}` : `WAVE ${currentWave}`;
      showBanner(`${waveLabel} · +100`, false, 2.4);
    }

    if (elapsed >= nextBossTime) {
      spawnMiniBoss();
      nextBossTime += 120;
    }

    if (!victoryReached && elapsed >= VICTORY_TIME_SECONDS) {
      openVictoryModal();
      return;
    }

    // Player movement
    const targetVx = moveX * build.stats.moveSpeed;
    const targetVy = moveY * build.stats.moveSpeed;
    const accel = 1 - Math.exp(-16 * dt);
    playerVx += (targetVx - playerVx) * accel;
    playerVy += (targetVy - playerVy) * accel;
    playerX += playerVx * dt;
    playerY += playerVy * dt;

    const speedMag = Math.hypot(playerVx, playerVy);
    if (speedMag > 12) {
      playerFacing = Math.atan2(playerVy, playerVx);
    }

    // Capped thruster trail (max 6 pts)
    playerTrailTimer -= dt;
    if (speedMag > 40) {
      if (playerTrailTimer <= 0) {
        playerTrailTimer = 0.026;
        playerTrail.push({ x: playerX, y: playerY });
        if (playerTrail.length > MAX_PLAYER_TRAIL) {
          playerTrail.shift();
        }
      }
    } else if (playerTrail.length > 0 && playerTrailTimer <= 0) {
      playerTrailTimer = 0.03;
      playerTrail.shift();
    }

    // Smooth camera lock with subtle velocity lookahead
    const lookX = playerX + playerVx * 0.08;
    const lookY = playerY + playerVy * 0.08;
    const camLerp = 1 - Math.exp(-10 * dt);
    camX += (lookX - camX) * camLerp;
    camY += (lookY - camY) * camLerp;

    if (invulnTimer > 0) {
      invulnTimer = Math.max(0, invulnTimer - dt);
    }

    // Enemy Spawning (hard-capped at MAX_ENEMIES)
    spawnTimer -= dt;
    if (spawnTimer <= 0 && (enemies.length < MAX_ENEMIES || endlessMode)) {
      const waveFactor = currentWave + (endlessMode ? (currentWave - 10) * 0.6 : 0);
      const baseInterval = Math.max(
        endlessMode ? ENDLESS_SPAWN_INTERVAL : 0.24,
        1.05 - waveFactor * 0.075
      );
      const batchSize = waveFactor >= 8 ? 3 : waveFactor >= 4 ? 2 : 1;
      for (let i = 0; i < batchSize; i++) {
        const pos = getSpawnPosOutsideView(56);
        if (enemies.length < MAX_ENEMIES) {
          spawnEnemyAt(pickWaveEnemyKind(currentWave), pos.x, pos.y, currentWave);
        } else if (endlessMode) {
          // A full swarm would stop new arrivals and make a weak build safer than a strong one,
          // so enemies left behind come back in from the edge instead
          const far = enemies[findFarthestEnemy()];
          if (!far || Math.hypot(far.x - playerX, far.y - playerY) < RECYCLE_DISTANCE) break;
          far.x = pos.x;
          far.y = pos.y;
          far.lungeTrail.length = 0;
        }
      }
      spawnTimer = baseInterval * (0.85 + Math.random() * 0.3);
    }

    // --- Weapons Update ---
    // 1. Pulse Bolt
    pulseTimer -= dt;
    if (pulseTimer <= 0) {
      firePulseWeapon();
    }

    // 2. Orbiting Blades
    const bStats = build.stats.blades;
    if (bStats.level > 0) {
      bladeAngle += bStats.angularSpeed * dt;
      const blades = bStats.outerRadius > 0 ? bStats.count * 2 : bStats.count;
      for (let b = 0; b < blades; b++) {
        const outer = b >= bStats.count;
        const ringRadius = outer ? bStats.outerRadius : bStats.radius;
        const a = (outer ? -bladeAngle * OUTER_SPIN : bladeAngle) + (Math.PI * 2 * b) / bStats.count;
        const bx = playerX + Math.cos(a) * ringRadius;
        const by = playerY + Math.sin(a) * ringRadius;
        for (let i = enemies.length - 1; i >= 0; i--) {
          const e = enemies[i];
          if (e.hp <= 0 || e.bladeHitCd > 0) continue;
          const dx = e.x - bx;
          const dy = e.y - by;
          const hitR = e.radius + bStats.bladeSize;
          if (dx * dx + dy * dy <= hitR * hitR) {
            e.bladeHitCd = 0.28;
            const d = Math.hypot(dx, dy) || 1;
            const kb = 110 + bStats.level * 18;
            damageEnemy(e, bStats.damage, (dx / d) * kb, (dy / d) * kb, theme.shapes[5]);
            ctx.audio.playBounce(0.5);
          }
        }
      }
    }

    // 3. Nova Shockwave
    const nStats = build.stats.nova;
    if (nStats.level > 0) {
      novaTimer -= dt;
      if (novaTimer <= 0) {
        const nearby = findNearestEnemy(playerX, playerY, nStats.radius * 1.45);
        if (nearby) {
          triggerNovaWave(1);
          if (nStats.fieldTime > 0) {
            novaFields.push({
              x: playerX,
              y: playerY,
              radius: nStats.fieldRadius,
              damage: nStats.fieldDamage,
              life: nStats.fieldTime,
              maxLife: nStats.fieldTime,
            });
          }
          novaTimer = nextCooldown(novaTimer, nStats.cooldown);
          if (nStats.echo) {
            pendingEchoTimer = 0.17;
          }
        } else {
          novaTimer = 0.16;
        }
      }
      if (pendingEchoTimer > 0) {
        pendingEchoTimer -= dt;
        if (pendingEchoTimer <= 0) {
          triggerNovaWave(0.65);
        }
      }
    }

    for (let i = novaWaves.length - 1; i >= 0; i--) {
      const w = novaWaves[i];
      w.life -= dt;
      if (w.life <= 0) {
        novaWaves.splice(i, 1);
        continue;
      }
      const progress = 1 - w.life / w.maxLife;
      const eased = 1 - Math.pow(1 - progress, 2.4);
      w.radius = 16 + (w.maxRadius - 16) * eased;
      w.x = playerX;
      w.y = playerY;

      for (let j = enemies.length - 1; j >= 0; j--) {
        const e = enemies[j];
        if (e.hp <= 0 || w.hitIds.has(e.id)) continue;
        const dx = e.x - w.x;
        const dy = e.y - w.y;
        const dist = Math.hypot(dx, dy);
        if (dist <= w.radius + e.radius) {
          w.hitIds.add(e.id);
          const nx = dist > 0.01 ? dx / dist : 1;
          const ny = dist > 0.01 ? dy / dist : 0;
          damageEnemy(e, w.damage, nx * w.knockback, ny * w.knockback, theme.shapes[3]);
        }
      }
    }

    for (let i = novaFields.length - 1; i >= 0; i--) {
      novaFields[i].life -= dt;
      if (novaFields[i].life <= 0) novaFields.splice(i, 1);
    }

    // 4. Ricochet Beam
    if (build.stats.ricochet.level > 0) {
      ricochetTimer -= dt;
      if (ricochetTimer <= 0) {
        fireRicochetWeapon();
      }
    }

    for (let i = beamVisuals.length - 1; i >= 0; i--) {
      beamVisuals[i].life -= dt;
      if (beamVisuals[i].life <= 0) {
        beamVisuals.splice(i, 1);
      }
    }

    // --- Player Projectiles ---
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        projectiles.splice(i, 1);
        continue;
      }
      if (p.homing > 0) {
        const target = findNearestEnemy(p.x, p.y, 260, p.hitIds);
        if (target) {
          const heading = Math.atan2(p.vy, p.vx);
          const wanted = Math.atan2(target.y - p.y, target.x - p.x) - heading;
          const turn = Math.atan2(Math.sin(wanted), Math.cos(wanted));
          const maxTurn = p.homing * dt;
          const next = heading + Math.max(-maxTurn, Math.min(maxTurn, turn));
          const speed = Math.hypot(p.vx, p.vy);
          p.vx = Math.cos(next) * speed;
          p.vy = Math.sin(next) * speed;
        }
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      // Capped 5-point energy trail
      p.trailTimer -= dt;
      if (p.trailTimer <= 0) {
        p.trailTimer = 0.016;
        p.trail.push({ x: p.x, y: p.y });
        if (p.trail.length > MAX_BOLT_TRAIL) {
          p.trail.shift();
        }
      }

      let removed = false;
      for (let j = enemies.length - 1; j >= 0; j--) {
        const e = enemies[j];
        if (e.hp <= 0 || p.hitIds.has(e.id)) continue;
        const dx = e.x - p.x;
        const dy = e.y - p.y;
        const hitR = e.radius + p.radius;
        if (dx * dx + dy * dy <= hitR * hitR) {
          p.hitIds.add(e.id);
          const spd = Math.hypot(p.vx, p.vy) || 1;
          damageEnemy(e, p.damage, (p.vx / spd) * 85, (p.vy / spd) * 85, theme.shapes[0]);
          fx.burst(p.x, p.y, theme.shapes[0], 3, {
            speedMin: 35,
            speedMax: 110,
            size: 2.6,
            life: 0.2,
            shape: 'circle',
          });
          if (p.pierceLeft > 0) {
            p.pierceLeft--;
          } else {
            projectiles.splice(i, 1);
            removed = true;
            break;
          }
        }
      }
      if (removed) continue;
    }

    // --- Enemy AI & Movement ---
    sepGrid.clear();
    const cellSize = 48;

    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.hp <= 0) {
        enemies.splice(i, 1);
        continue;
      }

      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.bladeHitCd > 0) e.bladeHitCd = Math.max(0, e.bladeHitCd - dt);
      if (e.fieldHitCd > 0) e.fieldHitCd = Math.max(0, e.fieldHitCd - dt);

      // Overlapping fields count once
      const field = novaFields.find((f) => Math.hypot(e.x - f.x, e.y - f.y) < f.radius + e.radius);
      if (field && e.fieldHitCd <= 0) {
        e.fieldHitCd = FIELD_TICK;
        if (damageEnemy(e, field.damage, 0, 0, undefined, false)) {
          enemies.splice(i, 1);
          continue;
        }
      }

      const dx = playerX - e.x;
      const dy = playerY - e.y;
      const dist = Math.hypot(dx, dy) || 1;
      const dirX = dx / dist;
      const dirY = dy / dist;

      if (dist > RELOCATE_DISTANCE && e.kind !== 'boss') {
        const pos = getSpawnPosOutsideView(48);
        e.x = pos.x;
        e.y = pos.y;
        e.lungeTrail.length = 0;
        continue;
      }

      let desiredVx = dirX * e.speed;
      let desiredVy = dirY * e.speed;
      let blend = 8;

      if (e.kind === 'chaser' && e.id % 5 === 0) {
        // Every fifth chaser cuts the player off, so circling around the crowd is not safe
        const lead = Math.min(1, dist / (e.speed * 2));
        const tx = playerX + playerVx * lead - e.x;
        const ty = playerY + playerVy * lead - e.y;
        const td = Math.hypot(tx, ty) || 1;
        desiredVx = (tx / td) * e.speed;
        desiredVy = (ty / td) * e.speed;
      } else if (e.kind === 'splitter') {
        e.angle += dt * 1.9;
      } else if (e.kind === 'orbiter') {
        const preferred = 200;
        const radial = Math.max(-1, Math.min(1, (dist - preferred) / 60));
        const tangX = -dirY * e.orbitDir;
        const tangY = dirX * e.orbitDir;
        desiredVx = (dirX * radial * 0.75 + tangX * 0.92) * e.speed;
        desiredVy = (dirY * radial * 0.75 + tangY * 0.92) * e.speed;
        e.angle = Math.atan2(dy, dx);

        if (dist < 380) {
          e.shootCd -= dt;
          if (e.shootCd <= 0.45 && e.shootCd > 0) {
            e.shootCharge = 1 - e.shootCd / 0.45;
          } else if (e.shootCd <= 0) {
            e.shootCharge = 0;
            e.shootCd = 2.6 + Math.random() * 0.9;
            enemyShots.push({
              x: e.x + dirX * (e.radius + 4),
              y: e.y + dirY * (e.radius + 4),
              vx: dirX * 215,
              vy: dirY * 215,
              radius: 4.5,
              damage: 11,
              life: 2.4,
              colorIndex: 1,
            });
          }
        }
      } else if (e.kind === 'charger' || e.kind === 'boss') {
        if (e.kind === 'boss') {
          e.angle += dt * 0.85;
          e.bossRadialCd -= dt;
          if (e.bossRadialCd <= 0 && e.aiState === 'approach') {
            e.bossRadialCd = 3.8;
            const ringCount = 8;
            const baseA = Math.atan2(dy, dx);
            for (let k = 0; k < ringCount; k++) {
              const a = baseA + (Math.PI * 2 * k) / ringCount;
              enemyShots.push({
                x: e.x + Math.cos(a) * (e.radius + 6),
                y: e.y + Math.sin(a) * (e.radius + 6),
                vx: Math.cos(a) * 195,
                vy: Math.sin(a) * 195,
                radius: 5.5,
                damage: 14,
                life: 3.0,
                colorIndex: 7,
              });
            }
            fx.shockwave(e.x, e.y, theme.shapes[7], {
              startRadius: e.radius,
              maxRadius: e.radius * 2.8,
              life: 0.35,
              lineWidth: 2,
            });
          }
        }

        if (e.aiState === 'approach') {
          e.chargeCooldown -= dt;
          if (e.kind === 'charger') e.angle = Math.atan2(dy, dx);
          const triggerDist = e.kind === 'boss' ? 320 : 270;
          if (e.chargeCooldown <= 0 && dist < triggerDist) {
            e.aiState = 'telegraph';
            e.aiTimer = CHARGER_TELEGRAPH_TIME;
            e.chargeDirX = dirX;
            e.chargeDirY = dirY;
            e.angle = Math.atan2(dirY, dirX);
          }
        } else if (e.aiState === 'telegraph') {
          desiredVx = 0;
          desiredVy = 0;
          blend = 14;
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 'lunge';
            e.aiTimer = e.kind === 'boss' ? 0.5 : 0.42;
            const lungeSpeed = e.kind === 'boss' ? 390 : 420;
            e.vx = e.chargeDirX * lungeSpeed;
            e.vy = e.chargeDirY * lungeSpeed;
            e.lungeTrail.length = 0;
            e.lungeTrailTimer = 0;
            fx.burst(e.x, e.y, theme.danger, 6, {
              speedMin: 40,
              speedMax: 120,
              size: 3.5,
              life: 0.25,
              shape: 'triangle',
            });
          }
        } else if (e.aiState === 'lunge') {
          desiredVx = e.chargeDirX * (e.kind === 'boss' ? 390 : 420);
          desiredVy = e.chargeDirY * (e.kind === 'boss' ? 390 : 420);
          blend = 3;
          e.lungeTrailTimer -= dt;
          if (e.lungeTrailTimer <= 0) {
            e.lungeTrailTimer = 0.032;
            e.lungeTrail.push({ x: e.x, y: e.y });
            if (e.lungeTrail.length > MAX_LUNGE_TRAIL) {
              e.lungeTrail.shift();
            }
          }
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 'recover';
            e.aiTimer = 0.72;
            e.chargeCooldown = e.kind === 'boss' ? 3.2 : 2.5 + Math.random() * 0.9;
          }
        } else {
          desiredVx = dirX * e.speed * 0.35;
          desiredVy = dirY * e.speed * 0.35;
          blend = 6;
          if (e.lungeTrail.length > 0) {
            e.lungeTrail.shift();
          }
          e.aiTimer -= dt;
          if (e.aiTimer <= 0) {
            e.aiState = 'approach';
            e.lungeTrail.length = 0;
          }
        }
      } else {
        e.angle = Math.atan2(e.vy || dy, e.vx || dx);
      }

      if (field && e.kind !== 'boss' && e.aiState !== 'lunge') {
        desiredVx *= FIELD_SLOW;
        desiredVy *= FIELD_SLOW;
      }

      const f = 1 - Math.exp(-blend * dt);
      e.vx += (desiredVx - e.vx) * f;
      e.vy += (desiredVy - e.vy) * f;
      e.x += e.vx * dt;
      e.y += e.vy * dt;

      const gx = Math.floor(e.x / cellSize);
      const gy = Math.floor(e.y / cellSize);
      const key = ((gx + 32768) << 16) ^ (gy + 32768);
      let bucket = sepGrid.get(key);
      if (!bucket) {
        bucket = [];
        sepGrid.set(key, bucket);
      }
      bucket.push(e);

      const cdx = e.x - playerX;
      const cdy = e.y - playerY;
      const minDist = e.radius + PLAYER_RADIUS - 2;
      if (cdx * cdx + cdy * cdy < minDist * minDist) {
        damagePlayer(e.damage);
        if (gameOver) return;
      }
    }

    // Soft enemy-enemy separation via spatial grid
    for (let i = 0; i < enemies.length; i++) {
      const a = enemies[i];
      const gx = Math.floor(a.x / cellSize);
      const gy = Math.floor(a.y / cellSize);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          const key = ((gx + ox + 32768) << 16) ^ (gy + oy + 32768);
          const bucket = sepGrid.get(key);
          if (!bucket) continue;
          for (let j = 0; j < bucket.length; j++) {
            const b = bucket[j];
            if (b.id <= a.id) continue;
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            const minD = a.radius + b.radius + 1;
            const d2 = dx * dx + dy * dy;
            if (d2 > 0.0001 && d2 < minD * minD) {
              const d = Math.sqrt(d2);
              const push = (minD - d) * 0.35;
              const nx = dx / d;
              const ny = dy / d;
              const aMove = a.kind === 'boss' ? 0.15 : 0.5;
              const bMove = b.kind === 'boss' ? 0.15 : 0.5;
              a.x -= nx * push * aMove;
              a.y -= ny * push * aMove;
              b.x += nx * push * bMove;
              b.y += ny * push * bMove;
            }
          }
        }
      }
    }

    // --- Enemy Projectiles ---
    for (let i = enemyShots.length - 1; i >= 0; i--) {
      const s = enemyShots[i];
      s.life -= dt;
      if (s.life <= 0) {
        enemyShots.splice(i, 1);
        continue;
      }
      const inField = novaFields.some((f) => Math.hypot(s.x - f.x, s.y - f.y) < f.radius);
      const step = inField ? dt * FIELD_SLOW : dt;
      s.x += s.vx * step;
      s.y += s.vy * step;

      const dx = s.x - playerX;
      const dy = s.y - playerY;
      const hitR = s.radius + PLAYER_RADIUS - 1;
      if (dx * dx + dy * dy <= hitR * hitR) {
        enemyShots.splice(i, 1);
        damagePlayer(s.damage);
        if (gameOver) return;
      }
    }

    // --- XP Shards & Level-Ups ---
    const pickupR = build.stats.pickupRadius;
    const pickupRSq = pickupR * pickupR;
    const magnetPullSpeed = 420 + build.levels.magnet * 75;

    for (let i = xpShards.length - 1; i >= 0; i--) {
      const shard = xpShards[i];
      shard.age += dt;
      const dx = playerX - shard.x;
      const dy = playerY - shard.y;
      const d2 = dx * dx + dy * dy;

      if (!shard.magnetized && d2 <= pickupRSq) {
        shard.magnetized = true;
        shard.speed = 160;
      }

      if (shard.magnetized) {
        shard.speed = Math.min(magnetPullSpeed, shard.speed + 980 * dt);
        const dist = Math.sqrt(d2) || 1;
        shard.x += (dx / dist) * shard.speed * dt;
        shard.y += (dy / dist) * shard.speed * dt;
      }

      if (d2 <= (PLAYER_RADIUS + 8) * (PLAYER_RADIUS + 8)) {
        xp += shard.value;
        magnetPulse = 0.55;
        xpShards.splice(i, 1);
        ctx.audio.playScore(Math.min(8, Math.floor(shard.value / 3)));

        while (xp >= xpNeeded) {
          xp -= xpNeeded;
          level++;
          xpNeeded = xpRequiredForLevel(level);
          pendingLevelUps++;
          ctx.audio.playLevelUp();
        }
      }
    }

    syncScoreHud();
    syncDomHud();

    if (pendingLevelUps > 0 && !draftPaused && !victoryPaused && !gameOver) {
      openNextDraft();
    }
  };

  // --- Rendering (High-contrast vector geometry, minimal saves, 60fps integrated-GPU tuned) ---
  const drawRegularPolygon = (
    c: CanvasRenderingContext2D,
    x: number,
    y: number,
    radius: number,
    sides: number,
    rotation: number
  ): void => {
    c.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = rotation + (Math.PI * 2 * i) / sides;
      const px = x + Math.cos(a) * radius;
      const py = y + Math.sin(a) * radius;
      if (i === 0) c.moveTo(px, py);
      else c.lineTo(px, py);
    }
    c.closePath();
  };

  const renderGrid = (c: CanvasRenderingContext2D, w: number, h: number): void => {
    const left = camX - w * 0.5;
    const top = camY - h * 0.5;
    const right = left + w;
    const bottom = top + h;
    const isLight = theme.mode === 'light';

    // Major architectural grid lines
    const startMajorX = Math.floor(left / GRID_MAJOR) * GRID_MAJOR;
    const startMajorY = Math.floor(top / GRID_MAJOR) * GRID_MAJOR;

    c.save();
    c.strokeStyle = theme.grid;
    c.lineWidth = 1;
    c.globalAlpha = isLight ? 0.72 : 0.52;
    c.beginPath();
    for (let x = startMajorX; x <= right; x += GRID_MAJOR) {
      const sx = Math.round(x - left) + 0.5;
      c.moveTo(sx, 0);
      c.lineTo(sx, h);
    }
    for (let y = startMajorY; y <= bottom; y += GRID_MAJOR) {
      const sy = Math.round(y - top) + 0.5;
      c.moveTo(0, sy);
      c.lineTo(w, sy);
    }
    c.stroke();

    // Crisp + coordinate ticks at major intersections
    c.strokeStyle = theme.border;
    c.globalAlpha = isLight ? 0.68 : 0.38;
    c.beginPath();
    for (let x = startMajorX; x <= right; x += GRID_MAJOR) {
      const sx = Math.round(x - left) + 0.5;
      for (let y = startMajorY; y <= bottom; y += GRID_MAJOR) {
        const sy = Math.round(y - top) + 0.5;
        c.moveTo(sx - 5, sy);
        c.lineTo(sx + 5, sy);
        c.moveTo(sx, sy - 5);
        c.lineTo(sx, sy + 5);
      }
    }
    c.stroke();

    // Mode-aware minor dot matrix (dark: 0.18 / light: 0.55)
    const startDotX = Math.floor(left / GRID_MINOR) * GRID_MINOR;
    const startDotY = Math.floor(top / GRID_MINOR) * GRID_MINOR;
    c.fillStyle = theme.border;
    c.globalAlpha = isLight ? 0.55 : 0.18;
    for (let x = startDotX; x <= right; x += GRID_MINOR) {
      const sx = x - left;
      for (let y = startDotY; y <= bottom; y += GRID_MINOR) {
        const sy = y - top;
        c.fillRect(sx - 1, sy - 1, 2, 2);
      }
    }
    c.restore();
  };

  const renderXpShards = (c: CanvasRenderingContext2D): void => {
    if (xpShards.length === 0) return;
    c.save();
    for (let i = 0; i < xpShards.length; i++) {
      const s = xpShards[i];
      const isLarge = s.value >= 20;
      const isMed = s.value >= 6 && !isLarge;
      const size = isLarge ? 7.6 : isMed ? 5.8 : 4.5;
      const col = isLarge ? theme.shapes[3] : isMed ? theme.shapes[0] : theme.shapes[2];
      const sy = s.y + Math.sin(s.age * 4.5 + i) * 1.2;

      c.beginPath();
      c.moveTo(s.x, sy - size);
      c.lineTo(s.x + size * 0.76, sy);
      c.lineTo(s.x, sy + size);
      c.lineTo(s.x - size * 0.76, sy);
      c.closePath();

      c.globalAlpha = theme.mode === 'light' ? 0.3 : 0.28;
      c.fillStyle = col;
      c.fill();

      c.globalAlpha = 1;
      c.strokeStyle = col;
      c.lineWidth = isLarge ? 2 : 1.5;
      c.stroke();

      if (isLarge || isMed) {
        c.beginPath();
        c.arc(s.x, sy, isLarge ? 2.1 : 1.4, 0, Math.PI * 2);
        c.fillStyle = col;
        c.fill();
      }
    }
    c.restore();
  };

  const renderEnemy = (c: CanvasRenderingContext2D, e: Enemy): void => {
    const baseCol = enemyColor(e.kind);
    const flashing = e.hitFlash > 0;
    const isLight = theme.mode === 'light';

    // Charger / Boss lunge afterimage trail (capped at 5 pts, no per-point save)
    if (e.lungeTrail.length > 1) {
      c.save();
      c.strokeStyle = theme.danger;
      c.lineCap = 'round';
      for (let t = 0; t < e.lungeTrail.length - 1; t++) {
        const frac = (t + 1) / e.lungeTrail.length;
        c.globalAlpha = frac * 0.36;
        c.lineWidth = e.radius * 0.65 * frac;
        c.beginPath();
        c.moveTo(e.lungeTrail[t].x, e.lungeTrail[t].y);
        c.lineTo(e.lungeTrail[t + 1].x, e.lungeTrail[t + 1].y);
        c.stroke();
      }
      c.restore();
    }

    // Charger / Boss 0.6s dashed red aim-line telegraph
    if ((e.kind === 'charger' || e.kind === 'boss') && e.aiState === 'telegraph') {
      const progress = 1 - Math.max(0, e.aiTimer / CHARGER_TELEGRAPH_TIME);
      const lineLen = e.kind === 'boss' ? 380 : 320;
      c.save();
      c.strokeStyle = theme.danger;
      c.lineWidth = 1.8 + progress * 1.3;
      c.globalAlpha = 0.42 + progress * 0.54;
      c.setLineDash([8, 6]);
      c.beginPath();
      c.moveTo(e.x, e.y);
      c.lineTo(e.x + e.chargeDirX * lineLen, e.y + e.chargeDirY * lineLen);
      c.stroke();
      c.setLineDash([]);

      // Contracting lock-on ring
      c.beginPath();
      c.arc(e.x, e.y, e.radius + (1 - progress) * 24 + 4, 0, Math.PI * 2);
      c.lineWidth = 1.7;
      c.stroke();
      c.restore();
    }

    c.save();
    c.translate(e.x, e.y);
    c.rotate(e.angle);

    const strokeCol = flashing ? theme.ink : baseCol;
    const fillAlpha = flashing ? 0.68 : isLight ? 0.22 : 0.25;
    const coreAlpha = flashing ? 0.92 : isLight ? 0.5 : 0.58;

    if (e.kind === 'chaser' || e.kind === 'shard') {
      const r = e.radius;
      // Outer armored swept-wing silhouette
      c.beginPath();
      c.moveTo(r * 1.24, 0);
      c.lineTo(-r * 0.88, -r * 0.88);
      c.lineTo(-r * 0.44, 0);
      c.lineTo(-r * 0.88, r * 0.88);
      c.closePath();
      c.globalAlpha = fillAlpha;
      c.fillStyle = strokeCol;
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = strokeCol;
      c.lineWidth = e.kind === 'shard' ? 1.6 : 2;
      c.stroke();

      // Layered inner dart core
      if (!flashing) {
        c.beginPath();
        c.moveTo(r * 0.65, 0);
        c.lineTo(-r * 0.36, -r * 0.34);
        c.lineTo(-r * 0.16, 0);
        c.lineTo(-r * 0.36, r * 0.34);
        c.closePath();
        c.globalAlpha = coreAlpha;
        c.fillStyle = baseCol;
        c.fill();
      }
    } else if (e.kind === 'splitter') {
      const r = e.radius;
      const box = r * 0.86;
      // Outer armored square
      c.globalAlpha = fillAlpha;
      c.fillStyle = strokeCol;
      c.fillRect(-box, -box, box * 2, box * 2);
      c.globalAlpha = 1;
      c.strokeStyle = strokeCol;
      c.lineWidth = 2.1;
      c.strokeRect(-box, -box, box * 2, box * 2);

      // Layered inset core diamond + fracture seams
      if (!flashing) {
        const inner = r * 0.52;
        c.beginPath();
        c.moveTo(0, -inner);
        c.lineTo(inner, 0);
        c.lineTo(0, inner);
        c.lineTo(-inner, 0);
        c.closePath();
        c.globalAlpha = coreAlpha * 0.72;
        c.fillStyle = baseCol;
        c.fill();
        c.globalAlpha = 0.85;
        c.lineWidth = 1.4;
        c.stroke();

        c.globalAlpha = 0.65;
        c.lineWidth = 1.25;
        c.beginPath();
        c.moveTo(-box, 0);
        c.lineTo(-inner, 0);
        c.moveTo(inner, 0);
        c.lineTo(box, 0);
        c.moveTo(0, -box);
        c.lineTo(0, -inner);
        c.moveTo(0, inner);
        c.lineTo(0, box);
        c.stroke();
      }
    } else if (e.kind === 'orbiter') {
      const r = e.radius;
      // Outer crystalline diamond
      c.beginPath();
      c.moveTo(r * 1.18, 0);
      c.lineTo(0, -r * 0.86);
      c.lineTo(-r * 1.18, 0);
      c.lineTo(0, r * 0.86);
      c.closePath();
      c.globalAlpha = fillAlpha;
      c.fillStyle = strokeCol;
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = strokeCol;
      c.lineWidth = 2;
      c.stroke();

      // Inner layered rhombus + orbital wing ticks
      if (!flashing) {
        c.beginPath();
        c.moveTo(r * 0.56, 0);
        c.lineTo(0, -r * 0.42);
        c.lineTo(-r * 0.56, 0);
        c.lineTo(0, r * 0.42);
        c.closePath();
        c.globalAlpha = coreAlpha;
        c.fillStyle = baseCol;
        c.fill();

        // Subtle wing arcs
        c.globalAlpha = 0.65;
        c.lineWidth = 1.4;
        c.beginPath();
        c.moveTo(-r * 0.35, -r * 1.05);
        c.lineTo(r * 0.35, -r * 1.05);
        c.moveTo(-r * 0.35, r * 1.05);
        c.lineTo(r * 0.35, r * 1.05);
        c.stroke();
      }

      if (e.shootCharge > 0) {
        c.globalAlpha = 0.95;
        c.beginPath();
        c.arc(r * 0.36, 0, 2.2 + e.shootCharge * 2.8, 0, Math.PI * 2);
        c.fillStyle = theme.ink;
        c.fill();
      }
    } else if (e.kind === 'charger') {
      const r = e.radius;
      const activeThreat = e.aiState === 'telegraph' || e.aiState === 'lunge';
      const outline = flashing ? theme.ink : activeThreat ? theme.danger : baseCol;

      // Heavy armored outer hexagon
      drawRegularPolygon(c, 0, 0, r, 6, 0);
      c.globalAlpha = fillAlpha;
      c.fillStyle = outline;
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = outline;
      c.lineWidth = 2.3;
      c.stroke();

      if (!flashing) {
        // Inner armored hexagon bevel
        drawRegularPolygon(c, 0, 0, r * 0.68, 6, 0);
        c.globalAlpha = 0.5;
        c.lineWidth = 1.25;
        c.strokeStyle = outline;
        c.stroke();

        // Forward spearhead core
        c.beginPath();
        c.moveTo(r * 0.64, 0);
        c.lineTo(-r * 0.32, -r * 0.36);
        c.lineTo(-r * 0.14, 0);
        c.lineTo(-r * 0.32, r * 0.36);
        c.closePath();
        c.globalAlpha = 0.95;
        c.fillStyle = activeThreat ? theme.danger : baseCol;
        c.fill();
      }
    } else {
      // Mini-Boss Octagonal Fortress
      const r = e.radius;
      const bossStroke = flashing ? theme.ink : baseCol;

      // Rotating segmented outer shield ring (3 arcs)
      c.strokeStyle = flashing ? theme.ink : theme.danger;
      c.globalAlpha = 0.65;
      c.lineWidth = 2.2;
      for (let seg = 0; seg < 3; seg++) {
        const a0 = visualClock * 1.4 + (Math.PI * 2 * seg) / 3;
        c.beginPath();
        c.arc(0, 0, r + 6.5, a0, a0 + 1.15);
        c.stroke();
      }

      // Main armored octagon
      drawRegularPolygon(c, 0, 0, r, 8, 0);
      c.globalAlpha = fillAlpha;
      c.fillStyle = bossStroke;
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = bossStroke;
      c.lineWidth = 2.8;
      c.stroke();

      if (!flashing) {
        // Inner octagonal armor rim
        drawRegularPolygon(c, 0, 0, r * 0.76, 8, Math.PI / 8);
        c.globalAlpha = 0.45;
        c.lineWidth = 1.4;
        c.strokeStyle = baseCol;
        c.stroke();

        // Counter-rotating danger diamond core
        drawRegularPolygon(c, 0, 0, r * 0.5, 4, -e.angle * 2.2);
        c.globalAlpha = 0.25;
        c.fillStyle = theme.danger;
        c.fill();
        c.globalAlpha = 0.95;
        c.strokeStyle = theme.danger;
        c.lineWidth = 2;
        c.stroke();

        c.beginPath();
        c.arc(0, 0, 5.5, 0, Math.PI * 2);
        c.fillStyle = theme.danger;
        c.fill();
      }
    }

    c.restore();

    // Compact HP micro-bar for damaged multi-hit enemies (non-boss)
    if (e.kind !== 'boss' && e.hp < e.maxHp && e.maxHp >= 30) {
      const bw = e.radius * 1.9;
      const bx = e.x - bw * 0.5;
      const by = e.y + e.radius + 5;
      c.fillStyle = theme.surface;
      c.fillRect(bx, by, bw, 3);
      c.fillStyle = baseCol;
      c.fillRect(bx, by, bw * Math.max(0, e.hp / e.maxHp), 3);
    }
  };

  const renderWeaponsAndPlayer = (c: CanvasRenderingContext2D): void => {
    const isLight = theme.mode === 'light';

    // 1. Crisp Double-Ring Nova Shockwaves
    if (novaWaves.length > 0) {
      const col = theme.shapes[3];
      c.save();
      for (let i = 0; i < novaWaves.length; i++) {
        const w = novaWaves[i];
        const alpha = Math.max(0, w.life / w.maxLife);
        const innerR = Math.max(6, w.radius - (12 + w.level * 2));

        // Translucent energy band between outer & inner ring
        c.strokeStyle = col;
        c.globalAlpha = alpha * (isLight ? 0.16 : 0.2);
        c.lineWidth = Math.max(4, w.radius - innerR);
        c.beginPath();
        c.arc(w.x, w.y, (w.radius + innerR) * 0.5, 0, Math.PI * 2);
        c.stroke();

        // Outer crisp wavefront
        c.globalAlpha = alpha * 0.94;
        c.lineWidth = 2.2 + (w.level >= 3 ? 0.9 : 0);
        if (w.level >= 4) {
          drawRegularPolygon(c, w.x, w.y, w.radius, 8, (1 - alpha) * 0.45);
          c.stroke();
        } else {
          c.beginPath();
          c.arc(w.x, w.y, w.radius, 0, Math.PI * 2);
          c.stroke();
        }

        // Crisp secondary harmonic inner ring (all levels)
        c.globalAlpha = alpha * 0.58;
        c.lineWidth = 1.5;
        c.beginPath();
        c.arc(w.x, w.y, innerR, 0, Math.PI * 2);
        c.stroke();

        // 8 radial shock ticks along perimeter
        c.globalAlpha = alpha * 0.7;
        c.lineWidth = 1.6;
        c.beginPath();
        for (let t = 0; t < 8; t++) {
          const a = (Math.PI * 2 * t) / 8 + (1 - alpha) * 0.35;
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          c.moveTo(w.x + ca * innerR, w.y + sa * innerR);
          c.lineTo(w.x + ca * w.radius, w.y + sa * w.radius);
        }
        c.stroke();
      }
      c.restore();
    }

    // Fields left by an evolved nova, under everything else the ship fires
    if (novaFields.length > 0) {
      c.save();
      c.fillStyle = theme.shapes[3];
      c.strokeStyle = theme.shapes[3];
      for (const f of novaFields) {
        const fade = Math.min(1, f.life / 0.6, (f.maxLife - f.life) / 0.25);
        const spin = visualClock * 0.35;
        drawRegularPolygon(c, f.x, f.y, f.radius, 8, spin);
        c.globalAlpha = fade * (isLight ? 0.13 : 0.1);
        c.fill();
        c.globalAlpha = fade * 0.55;
        c.lineWidth = 1.6;
        c.setLineDash([10, 7]);
        c.stroke();
        c.setLineDash([]);
        // Embers closing in on the middle as the field burns down
        drawRegularPolygon(c, f.x, f.y, f.radius * (f.life / f.maxLife), 8, -spin);
        c.globalAlpha = fade * 0.32;
        c.stroke();
      }
      c.restore();
    }

    // 2. Crackling Ricochet Beams
    if (beamVisuals.length > 0) {
      const col = theme.shapes[1];
      c.save();
      c.lineCap = 'round';
      c.lineJoin = 'round';
      for (let i = 0; i < beamVisuals.length; i++) {
        const b = beamVisuals[i];
        const alpha = Math.max(0, b.life / b.maxLife);

        c.beginPath();
        for (const path of b.cracklePaths) {
          c.moveTo(path[0].x, path[0].y);
          for (let k = 1; k < path.length; k++) c.lineTo(path[k].x, path[k].y);
        }

        // Outer translucent channel
        c.strokeStyle = col;
        c.globalAlpha = alpha * (isLight ? 0.24 : 0.34);
        c.lineWidth = b.level >= 3 ? 7.5 : 5.5;
        c.stroke();

        // Main crackling voltage stroke
        c.globalAlpha = alpha * 0.95;
        c.lineWidth = b.level >= 5 ? 2.6 : 2;
        c.stroke();

        // High-contrast crisp inner filament (dark mode uses ink; light mode uses deep saturated core)
        c.strokeStyle = isLight ? col : theme.ink;
        c.globalAlpha = alpha * (isLight ? 0.9 : 0.72);
        c.lineWidth = 1;
        c.stroke();

        // Geometric diamond sparks at each impact node
        c.fillStyle = col;
        c.globalAlpha = alpha;
        for (let k = 1; k < b.nodes.length; k++) {
          const pt = b.nodes[k];
          const nr = (3.4 + b.level * 0.45) * alpha + 1.4;
          c.beginPath();
          c.moveTo(pt.x, pt.y - nr);
          c.lineTo(pt.x + nr, pt.y);
          c.lineTo(pt.x, pt.y + nr);
          c.lineTo(pt.x - nr, pt.y);
          c.closePath();
          c.fill();
        }
      }
      c.restore();
    }

    // 3. Player Projectiles (Pulse Bolts) with Tapered Energy Trails
    if (projectiles.length > 0) {
      const pulseCol = theme.shapes[0];
      // Pass 1: Tapered energy trails (single save/restore for all projectiles)
      c.save();
      c.strokeStyle = pulseCol;
      c.lineCap = 'round';
      for (let i = 0; i < projectiles.length; i++) {
        const p = projectiles[i];
        const tLen = p.trail.length;
        if (tLen >= 2) {
          for (let k = 0; k < tLen - 1; k++) {
            const frac = (k + 1) / tLen;
            c.globalAlpha = frac * (isLight ? 0.42 : 0.55);
            c.lineWidth = (p.level >= 4 ? 3.8 : 2.8) * frac;
            c.beginPath();
            c.moveTo(p.trail[k].x, p.trail[k].y);
            c.lineTo(p.trail[k + 1].x, p.trail[k + 1].y);
            c.stroke();
          }
          // Connect last trail sample to live bolt position
          c.globalAlpha = isLight ? 0.52 : 0.65;
          c.lineWidth = p.level >= 4 ? 3.6 : 2.6;
          c.beginPath();
          c.moveTo(p.trail[tLen - 1].x, p.trail[tLen - 1].y);
          c.lineTo(p.x, p.y);
          c.stroke();
        }
      }
      c.restore();

      // Pass 2: Crisp geometric bolt heads
      for (let i = 0; i < projectiles.length; i++) {
        const p = projectiles[i];
        const angle = Math.atan2(p.vy, p.vx);
        const head = p.radius;
        c.save();
        c.translate(p.x, p.y);
        c.rotate(angle);
        c.beginPath();
        if (p.homing > 0) {
          // Finned seeker
          c.moveTo(head * 1.9, 0);
          c.lineTo(-head * 0.2, -head * 0.5);
          c.lineTo(-head * 1.2, -head * 1.15);
          c.lineTo(-head * 0.7, 0);
          c.lineTo(-head * 1.2, head * 1.15);
          c.lineTo(-head * 0.2, head * 0.5);
        } else if (p.level >= 5) {
          c.moveTo(head * 1.55, 0);
          c.lineTo(0, -head * 0.84);
          c.lineTo(-head * 0.95, 0);
          c.lineTo(0, head * 0.84);
        } else {
          c.moveTo(head * 1.45, 0);
          c.lineTo(-head * 0.88, -head * 0.74);
          c.lineTo(-head * 0.45, 0);
          c.lineTo(-head * 0.88, head * 0.74);
        }
        c.closePath();
        c.fillStyle = pulseCol;
        c.fill();

        // Crisp bright inner spine
        c.strokeStyle = isLight ? pulseCol : theme.ink;
        c.globalAlpha = isLight ? 0.9 : 0.75;
        c.lineWidth = 1.2;
        c.beginPath();
        c.moveTo(-head * 0.4, 0);
        c.lineTo(head * 0.95, 0);
        c.stroke();
        c.restore();
      }
    }

    // 4. Orbiting Blades with Sweeping Blade Arcs
    const bStats = build.stats.blades;
    const drawBladeRing = (radius: number, angle: number, spin: 1 | -1): void => {
      const bladeCol = theme.shapes[5];
      c.save();
      // Subtle dashed orbit track
      c.strokeStyle = bladeCol;
      c.globalAlpha = isLight ? 0.28 : 0.22;
      c.lineWidth = 1.2;
      c.setLineDash([5, 7]);
      c.beginPath();
      c.arc(playerX, playerY, radius, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);

      // Sweeping blade motion arcs behind each satellite
      const sweepRad = 0.42 + bStats.level * 0.05;
      c.lineCap = 'round';
      for (let b = 0; b < bStats.count; b++) {
        const a = angle + (Math.PI * 2 * b) / bStats.count;
        // Outer wide soft arc
        c.globalAlpha = isLight ? 0.2 : 0.24;
        c.lineWidth = bStats.bladeSize * 0.72;
        c.beginPath();
        c.arc(playerX, playerY, radius, a - sweepRad * spin, a - 0.04 * spin, spin < 0);
        c.stroke();

        // Tight bright leading edge arc
        c.globalAlpha = isLight ? 0.48 : 0.58;
        c.lineWidth = 2.2;
        c.beginPath();
        c.arc(playerX, playerY, radius + 1.5, a - sweepRad * 0.65 * spin, a, spin < 0);
        c.stroke();
      }
      c.restore();

      // Multi-layered beveled blade polygons
      for (let b = 0; b < bStats.count; b++) {
        const a = angle + (Math.PI * 2 * b) / bStats.count;
        const bx = playerX + Math.cos(a) * radius;
        const by = playerY + Math.sin(a) * radius;
        const s = bStats.bladeSize;

        c.save();
        c.translate(bx, by);
        c.rotate(a + Math.PI * 0.5 * spin);
        c.beginPath();
        if (bStats.level >= 3) {
          c.moveTo(s * 1.32, 0);
          c.lineTo(0, -s * 0.72);
          c.lineTo(-s * 1.05, 0);
          c.lineTo(0, s * 0.72);
        } else {
          c.moveTo(s * 1.2, 0);
          c.lineTo(-s * 0.84, -s * 0.72);
          c.lineTo(-s * 0.46, 0);
          c.lineTo(-s * 0.84, s * 0.72);
        }
        c.closePath();
        c.globalAlpha = 0.34;
        c.fillStyle = bladeCol;
        c.fill();
        c.globalAlpha = 1;
        c.strokeStyle = bladeCol;
        c.lineWidth = 1.9;
        c.stroke();

        // Inner blade ridge
        c.beginPath();
        c.moveTo(s * 0.65, 0);
        c.lineTo(-s * 0.42, 0);
        c.strokeStyle = isLight ? bladeCol : theme.ink;
        c.globalAlpha = 0.75;
        c.lineWidth = 1.2;
        c.stroke();
        c.restore();
      }
    };
    if (bStats.level > 0) drawBladeRing(bStats.radius, bladeAngle, 1);
    if (bStats.outerRadius > 0) {
      drawBladeRing(bStats.outerRadius, -bladeAngle * OUTER_SPIN, -1);
    }

    // 5. Pickup Magnet Subtle Halo
    if (build.levels.magnet > 0 || magnetPulse > 0) {
      c.save();
      c.strokeStyle = theme.shapes[2];
      c.globalAlpha = (build.levels.magnet > 0 ? 0.11 : 0) + magnetPulse * 0.2;
      c.lineWidth = 1.25;
      c.setLineDash([4, 8]);
      c.beginPath();
      c.arc(playerX, playerY, build.stats.pickupRadius, 0, Math.PI * 2);
      c.stroke();
      c.setLineDash([]);
      c.restore();
    }

    // 6. Player Capped Thruster Trail (max 6 pts)
    if (playerTrail.length >= 2) {
      c.save();
      c.strokeStyle = theme.accent;
      c.lineCap = 'round';
      for (let i = 0; i < playerTrail.length - 1; i++) {
        const frac = (i + 1) / playerTrail.length;
        c.globalAlpha = frac * (isLight ? 0.22 : 0.3);
        c.lineWidth = 7.5 * frac;
        c.beginPath();
        c.moveTo(playerTrail[i].x, playerTrail[i].y);
        c.lineTo(playerTrail[i + 1].x, playerTrail[i + 1].y);
        c.stroke();
      }
      c.globalAlpha = isLight ? 0.26 : 0.34;
      c.lineWidth = 7;
      c.beginPath();
      c.moveTo(playerTrail[playerTrail.length - 1].x, playerTrail[playerTrail.length - 1].y);
      c.lineTo(playerX, playerY);
      c.stroke();
      c.restore();
    }

    // 7. Player Multi-Layered Geometric Vector Core
    const blinkHide = invulnTimer > 0 && Math.floor(invulnTimer * 20) % 2 === 0;
    const coreColor = blinkHide ? theme.danger : theme.accent;

    c.save();
    c.translate(playerX, playerY);

    // Idle breathing halo before first move
    if (!started) {
      const pulse = 0.5 + 0.5 * Math.sin(idleTime * 3.2);
      c.strokeStyle = theme.accent;
      c.globalAlpha = 0.2 + pulse * 0.24;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(0, 0, PLAYER_RADIUS + 8 + pulse * 6, 0, Math.PI * 2);
      c.stroke();
    }

    // Rotating outer energy ring (3 segmented arcs)
    c.strokeStyle = coreColor;
    c.globalAlpha = isLight ? 0.45 : 0.56;
    c.lineWidth = 1.6;
    const outerRingR = PLAYER_RADIUS + 5.2;
    for (let seg = 0; seg < 3; seg++) {
      const a0 = playerRingAngle + (Math.PI * 2 * seg) / 3;
      c.beginPath();
      c.arc(0, 0, outerRingR, a0, a0 + 1.12);
      c.stroke();
    }

    // Invulnerability crisp shield halo during 0.6s i-frames
    if (invulnTimer > 0) {
      c.strokeStyle = theme.danger;
      c.globalAlpha = 0.8;
      c.lineWidth = 2.1;
      c.beginPath();
      c.arc(0, 0, PLAYER_RADIUS + 8.5, 0, Math.PI * 2);
      c.stroke();
    }

    c.rotate(playerFacing);

    // Thruster wake chevrons when moving
    const speedMag = Math.hypot(playerVx, playerVy);
    if (speedMag > 45) {
      const chevrons = Math.min(3, 1 + Math.floor(build.levels.speed / 2));
      c.strokeStyle = theme.accent;
      c.lineWidth = 1.6;
      for (let k = 0; k < chevrons; k++) {
        const offset = -PLAYER_RADIUS - 5.5 - k * 5.2;
        c.globalAlpha = 0.55 - k * 0.14;
        c.beginPath();
        c.moveTo(offset + 3.2, -4.2);
        c.lineTo(offset, 0);
        c.lineTo(offset + 3.2, 4.2);
        c.stroke();
      }
    }

    // Outer armored octagonal chassis
    drawRegularPolygon(c, 0, 0, PLAYER_RADIUS, 8, Math.PI / 8);
    c.globalAlpha = isLight ? 0.2 : 0.28;
    c.fillStyle = coreColor;
    c.fill();
    c.globalAlpha = 1;
    c.strokeStyle = coreColor;
    c.lineWidth = 2.2;
    c.stroke();

    // Inner chamfer ring
    drawRegularPolygon(c, 0, 0, PLAYER_RADIUS * 0.72, 8, Math.PI / 8);
    c.globalAlpha = isLight ? 0.28 : 0.34;
    c.strokeStyle = theme.ink;
    c.lineWidth = 1;
    c.stroke();

    // Directional nose spear + crisp core heart
    c.globalAlpha = 1;
    c.beginPath();
    c.moveTo(PLAYER_RADIUS * 0.88, 0);
    c.lineTo(-PLAYER_RADIUS * 0.44, -PLAYER_RADIUS * 0.44);
    c.lineTo(-PLAYER_RADIUS * 0.2, 0);
    c.lineTo(-PLAYER_RADIUS * 0.44, PLAYER_RADIUS * 0.44);
    c.closePath();
    c.fillStyle = theme.ink;
    c.fill();

    // Core center energy pip
    c.beginPath();
    c.arc(1.5, 0, 2.5, 0, Math.PI * 2);
    c.fillStyle = coreColor;
    c.fill();
    c.restore();
  };

  const renderEnemyShots = (c: CanvasRenderingContext2D): void => {
    if (enemyShots.length === 0) return;
    for (let i = 0; i < enemyShots.length; i++) {
      const s = enemyShots[i];
      const col = theme.shapes[s.colorIndex] ?? theme.danger;
      const a = Math.atan2(s.vy, s.vx);
      c.save();
      c.translate(s.x, s.y);
      c.rotate(a);
      c.beginPath();
      c.moveTo(s.radius * 1.45, 0);
      c.lineTo(0, -s.radius * 0.88);
      c.lineTo(-s.radius * 1.15, 0);
      c.lineTo(0, s.radius * 0.88);
      c.closePath();
      c.globalAlpha = 0.34;
      c.fillStyle = col;
      c.fill();
      c.globalAlpha = 1;
      c.strokeStyle = col;
      c.lineWidth = 1.8;
      c.stroke();
      c.restore();
    }
  };

  /**
   * Renders clamped screen-edge directional indicator arrows for off-screen
   * Mini-Bosses (prominent danger chevron + distance) and nearby Charger elites.
   */
  const renderOffscreenIndicators = (c: CanvasRenderingContext2D, w: number, h: number): void => {
    // Clear of the HUD, whose size is in screen pixels
    const safeLeft = 28 / zoom;
    const safeRight = w - 28 / zoom;
    const safeTop = 78 / zoom;
    const safeBottom = h - 76 / zoom;
    if (safeRight <= safeLeft || safeBottom <= safeTop) return;

    const cx = w * 0.5;
    const cy = h * 0.5;
    const halfBoxX = (safeRight - safeLeft) * 0.5;
    const halfBoxY = (safeBottom - safeTop) * 0.5;
    const boxCx = (safeLeft + safeRight) * 0.5;
    const boxCy = (safeTop + safeBottom) * 0.5;

    const eliteCandidates: Array<{ enemy: Enemy; distSq: number }> = [];

    for (let i = 0; i < enemies.length; i++) {
      const e = enemies[i];
      if (e.hp <= 0) continue;
      if (e.kind !== 'boss' && e.kind !== 'charger') continue;

      const sx = e.x - camX + cx;
      const sy = e.y - camY + cy;
      // Only show indicator when enemy is outside the visible viewport
      if (sx >= 14 && sx <= w - 14 && sy >= 14 && sy <= h - 14) continue;

      const dx = sx - boxCx;
      const dy = sy - boxCy;
      eliteCandidates.push({ enemy: e, distSq: dx * dx + dy * dy });
    }

    if (eliteCandidates.length === 0) return;

    // Sort bosses first, then nearest chargers (cap chargers at 4 for clean HUD)
    eliteCandidates.sort((a, b) => {
      if (a.enemy.kind === 'boss' && b.enemy.kind !== 'boss') return -1;
      if (b.enemy.kind === 'boss' && a.enemy.kind !== 'boss') return 1;
      return a.distSq - b.distSq;
    });

    let chargerShown = 0;
    const pulse = 0.5 + 0.5 * Math.sin(visualClock * 6.5);

    for (let i = 0; i < eliteCandidates.length; i++) {
      const e = eliteCandidates[i].enemy;
      const isBoss = e.kind === 'boss';
      if (!isBoss) {
        if (chargerShown >= 4) continue;
        chargerShown++;
      }

      const sx = e.x - camX + cx;
      const sy = e.y - camY + cy;
      const dx = sx - boxCx;
      const dy = sy - boxCy;
      const angle = Math.atan2(dy, dx);

      // Intersect ray from safe-box center with safe-box edges
      const tx = Math.abs(dx) > 0.001 ? halfBoxX / Math.abs(dx) : Infinity;
      const ty = Math.abs(dy) > 0.001 ? halfBoxY / Math.abs(dy) : Infinity;
      const t = Math.min(tx, ty);
      const px = boxCx + dx * t;
      const py = boxCy + dy * t;

      const col = isBoss || e.aiState === 'telegraph' ? theme.danger : theme.shapes[3];
      const size = isBoss ? 11 : 7.5;

      c.save();
      c.translate(px, py);
      c.rotate(angle);
      c.globalAlpha = isBoss ? 0.78 + pulse * 0.22 : 0.78;

      // Primary directional arrowhead
      c.beginPath();
      c.moveTo(size, 0);
      c.lineTo(-size * 0.75, -size * 0.72);
      c.lineTo(-size * 0.32, 0);
      c.lineTo(-size * 0.75, size * 0.72);
      c.closePath();
      c.fillStyle = col;
      c.fill();
      c.strokeStyle = col;
      c.lineWidth = 1.6;
      c.stroke();

      // Secondary trailing chevron for bosses
      if (isBoss) {
        c.globalAlpha = 0.5 + pulse * 0.35;
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(-size * 0.95, -size * 0.65);
        c.lineTo(-size * 0.35, 0);
        c.lineTo(-size * 0.95, size * 0.65);
        c.stroke();
      }
      c.restore();

      if (isBoss) {
        const distUnits = Math.round(Math.hypot(e.x - playerX, e.y - playerY) / 10);
        const labelX = px - Math.cos(angle) * 26;
        const labelY = py - Math.sin(angle) * 22;
        drawLabel(c, `BOSS ${distUnits}m`, labelX, labelY, {
          color: theme.danger,
          fontSize: 10.5 / zoom,
          fontWeight: 800,
          align: 'center',
          baseline: 'middle',
          mono: true,
          alpha: 0.92,
        });
      }
    }
  };

  const renderDamageVignette = (c: CanvasRenderingContext2D, w: number, h: number): void => {
    if (damageFlash <= 0) return;
    const edge = Math.min(w, h) * 0.14;
    const alpha = damageFlash * 0.34;
    c.save();
    c.fillStyle = theme.danger;

    c.globalAlpha = alpha;
    c.fillRect(0, 0, w, edge * 0.35);
    c.fillRect(0, h - edge * 0.35, w, edge * 0.35);
    c.fillRect(0, 0, edge * 0.35, h);
    c.fillRect(w - edge * 0.35, 0, edge * 0.35, h);

    c.globalAlpha = alpha * 0.45;
    c.fillRect(0, edge * 0.35, w, edge * 0.65);
    c.fillRect(0, h - edge, w, edge * 0.65);
    c.fillRect(edge * 0.35, edge * 0.35, edge * 0.65, h - edge * 0.7);
    c.fillRect(w - edge, edge * 0.35, edge * 0.65, h - edge * 0.7);
    c.restore();
  };

  const render = (): void => {
    const { ctx: c } = surface;
    c.fillStyle = theme.canvasBg;
    c.fillRect(0, 0, surface.width, surface.height);
    c.save();
    c.scale(zoom, zoom);
    const w = viewW;
    const h = viewH;

    renderGrid(c, w, h);

    // World-space layer with screen shake
    c.save();
    fx.shake.apply(c);
    c.translate(w * 0.5 - camX, h * 0.5 - camY);

    renderXpShards(c);
    for (let i = 0; i < enemies.length; i++) {
      renderEnemy(c, enemies[i]);
    }
    renderEnemyShots(c);
    renderWeaponsAndPlayer(c);
    fx.render(c);

    c.restore();

    // Off-screen directional arrows for active Mini-Bosses & Charger elites
    if (started && !gameOver) {
      renderOffscreenIndicators(c, w, h);
    }

    // Subtle steering cursor reticle for mouse-hold / mouse-follow mode
    if ((pointerDown || mouseFollowEnabled) && hasPointerPos && canSimulate()) {
      c.save();
      c.strokeStyle = theme.accent;
      c.globalAlpha = 0.58;
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(pointerScreenX, pointerScreenY, 8, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.arc(pointerScreenX, pointerScreenY, 2, 0, Math.PI * 2);
      c.fillStyle = theme.accent;
      c.fill();
      c.restore();
    }

    // 1-line diegetic onboarding whisper (fades after first move)
    if (whisperAlpha > 0.01) {
      drawLabel(c, isTouch() ? 'Hold and drag to move' : 'WASD / Arrows or Hold Mouse to move', w * 0.5, h * 0.5 + 52, {
        color: theme.inkMuted,
        fontSize: 13.5 / zoom,
        fontWeight: 600,
        align: 'center',
        baseline: 'middle',
        alpha: whisperAlpha * 0.9,
      });
    }

    renderDamageVignette(c, w, h);
    c.restore();
  };

  // --- Event Listeners ---
  const onFollowToggle = (): void => {
    followBtn.blur();
    mouseFollowEnabled = !mouseFollowEnabled;
    ctx.audio.playClick();
    syncFollowButton();
  };
  followBtn.addEventListener('click', onFollowToggle);

  const onKeyDown = (e: KeyboardEvent): void => {
    if (destroyed) return;

    if (draftPaused && !shellPaused && !gameOver && !victoryPaused && !e.repeat) {
      if (e.code === 'Digit1' || e.code === 'Numpad1') {
        e.preventDefault();
        selectDraftChoice(0);
        return;
      }
      if (e.code === 'Digit2' || e.code === 'Numpad2') {
        e.preventDefault();
        selectDraftChoice(1);
        return;
      }
      if (e.code === 'Digit3' || e.code === 'Numpad3') {
        e.preventDefault();
        selectDraftChoice(2);
        return;
      }
      if (e.code === 'Digit4' || e.code === 'Numpad4') {
        e.preventDefault();
        rerollDraft();
        return;
      }
    }

    // Also track movement keys during a draft, so one pressed there works once it closes
    if (!canSimulate() && (!draftPaused || shellPaused)) return;

    if (
      e.code === 'KeyW' ||
      e.code === 'KeyA' ||
      e.code === 'KeyS' ||
      e.code === 'KeyD' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      heldKeys.add(e.code);
    }
  };

  const onKeyUp = (e: KeyboardEvent): void => {
    heldKeys.delete(e.code);
  };

  const onWindowBlur = (): void => {
    clearInputState();
  };

  const onPointerDown = (e: PointerEvent): void => {
    if (e.button !== 0 || !canSimulate()) return;
    const pos = getPointerPos(surface.canvas, e);
    pointerScreenX = pos.x / zoom;
    pointerScreenY = pos.y / zoom;
    hasPointerPos = true;
    pointerDown = true;
    try {
      surface.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture is unsupported
    }
    if (!started) activateRun();
  };

  const onPointerMove = (e: PointerEvent): void => {
    const pos = getPointerPos(surface.canvas, e);
    pointerScreenX = pos.x / zoom;
    pointerScreenY = pos.y / zoom;
    hasPointerPos = true;
  };

  const onPointerUp = (e: PointerEvent): void => {
    pointerDown = false;
    try {
      if (surface.canvas.hasPointerCapture(e.pointerId)) {
        surface.canvas.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const onPointerLeave = (): void => {
    if (!pointerDown) {
      hasPointerPos = false;
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onWindowBlur);
  surface.canvas.addEventListener('pointerdown', onPointerDown);
  surface.canvas.addEventListener('pointermove', onPointerMove);
  surface.canvas.addEventListener('pointerup', onPointerUp);
  surface.canvas.addEventListener('pointercancel', onPointerUp);
  surface.canvas.addEventListener('pointerleave', onPointerLeave);

  // Initialize first run
  syncFollowButton();
  resetRun();

  return {
    pause() {
      shellPaused = true;
      submitRun();
      clearInputState();
      syncLoop();
    },
    resume() {
      shellPaused = false;
      syncLoop();
      render();
    },
    restart() {
      resetRun();
    },
    losesRun: () => score > 0 && !gameOver,
    resize(w, h) {
      surface.resize(w, h);
      updateView();
      render();
    },
    onThemeChange(next) {
      theme = next;
      syncBadges();
      if (draftPaused) {
        renderDraftCards();
      }
      render();
    },
    destroy() {
      submitRun();
      destroyed = true;
      loop.stop();
      clearInputState();
      followBtn.removeEventListener('click', onFollowToggle);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
      surface.canvas.removeEventListener('pointerdown', onPointerDown);
      surface.canvas.removeEventListener('pointermove', onPointerMove);
      surface.canvas.removeEventListener('pointerup', onPointerUp);
      surface.canvas.removeEventListener('pointercancel', onPointerUp);
      surface.canvas.removeEventListener('pointerleave', onPointerLeave);
      surface.destroy();
      root.remove();
    },
  };
}
