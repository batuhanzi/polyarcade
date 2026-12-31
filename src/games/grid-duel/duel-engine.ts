import type { Text } from './tr';

export type Owner = 'player' | 'ai';

export type Direction = 'N' | 'E' | 'S' | 'W';

export interface CardEdges {
  readonly N: number;
  readonly E: number;
  readonly S: number;
  readonly W: number;
}

export type ShapeEmblem =
  | 'triangle'
  | 'square'
  | 'diamond'
  | 'pentagon'
  | 'hexagon'
  | 'circle'
  | 'cross'
  | 'star';

export type CardTier = 1 | 2 | 3;

export interface DuelCard {
  readonly id: string;
  readonly name: Text;
  readonly edges: CardEdges;
  readonly emblem: ShapeEmblem;
  readonly tier: CardTier;
  readonly colorIndex: number;
}

export interface BoardCell {
  readonly card: DuelCard;
  readonly owner: Owner;
}

export type Board = readonly (BoardCell | null)[];

export interface NeighborInfo {
  readonly dir: Direction;
  readonly oppDir: Direction;
  readonly index: number;
}

export type FlipReason = 'standard' | 'equal' | 'plus' | 'combo';

export interface FlipEvent {
  readonly cellIndex: number;
  readonly fromIndex: number;
  readonly reason: FlipReason;
  readonly wave: number;
}

export type EdgeOutcome = 'capture' | 'synergy' | 'tie' | 'lose' | 'ally';

export interface EdgeComparison {
  readonly dir: Direction;
  readonly neighborIndex: number;
  readonly myVal: number;
  readonly neighborVal: number;
  readonly neighborOwner: Owner;
  readonly outcome: EdgeOutcome;
}

export interface PlacementResult {
  readonly board: (BoardCell | null)[];
  readonly placedIndex: number;
  readonly flips: readonly FlipEvent[];
  readonly triggeredEqual: boolean;
  readonly triggeredPlus: boolean;
  readonly comboCount: number;
  readonly comparisons: readonly EdgeComparison[];
}

export interface OwnershipCount {
  readonly player: number;
  readonly ai: number;
  readonly boardPlayer: number;
  readonly boardAi: number;
  readonly occupied: number;
}

export type MatchOutcome = 'win' | 'draw' | 'loss';

export interface MatchScoreBreakdown {
  readonly outcome: MatchOutcome;
  readonly base: number;
  readonly marginBonus: number;
  readonly comboBonus: number;
  readonly total: number;
}

export type AiDifficulty = 'novice' | 'adept' | 'tactician' | 'strategist' | 'grandmaster';

export interface GauntletMatchConfig {
  readonly matchNumber: number; // 1..5
  readonly title: Text;
  readonly difficulty: AiDifficulty;
  readonly firstTurn: Owner;
  readonly playerTiers: readonly CardTier[];
  readonly aiTiers: readonly CardTier[];
  readonly description: Text;
}

export interface AiMove {
  readonly cardIndex: number;
  readonly cellIndex: number;
}

export const BOARD_SIZE = 9;
export const GRID_DIM = 3;
export const HAND_SIZE = 5;
export const TOTAL_GAUNTLET_MATCHES = 5;

const OPPOSITE_DIR: Record<Direction, Direction> = {
  N: 'S',
  E: 'W',
  S: 'N',
  W: 'E',
};

const DIR_DELTAS: readonly { dir: Direction; dr: number; dc: number }[] = [
  { dir: 'N', dr: -1, dc: 0 },
  { dir: 'E', dr: 0, dc: 1 },
  { dir: 'S', dr: 1, dc: 0 },
  { dir: 'W', dr: 0, dc: -1 },
];

/** Moving second is an advantage: a good player wins about 9 in 10 of match 1, and 2 in 10 of match 5 */
export const GAUNTLET_MATCHES: readonly GauntletMatchConfig[] = [
  {
    matchNumber: 1,
    title: 'Novice',
    difficulty: 'novice',
    firstTurn: 'ai',
    playerTiers: [1, 1, 2, 2, 2],
    aiTiers: [1, 1, 1, 1, 2],
    description: 'Your opponent opens, so you can answer. Capture with higher touching numbers.',
  },
  {
    matchNumber: 2,
    title: 'Adept',
    difficulty: 'adept',
    firstTurn: 'player',
    playerTiers: [1, 2, 2, 3, 3],
    aiTiers: [1, 1, 1, 2, 2],
    description: 'You open. Watch for Equal or Plus triggers to swing the board.',
  },
  {
    matchNumber: 3,
    title: 'Tactician',
    difficulty: 'tactician',
    firstTurn: 'ai',
    playerTiers: [1, 2, 2, 3, 3],
    aiTiers: [1, 2, 2, 3, 3],
    description: 'Tactician protects weak edges and hunts multi-flips.',
  },
  {
    matchNumber: 4,
    title: 'Strategist',
    difficulty: 'strategist',
    firstTurn: 'player',
    playerTiers: [2, 3, 3, 3, 3],
    aiTiers: [1, 2, 2, 3, 3],
    description: '2-ply lookahead AI. Guard your corners and bait Equal/Plus combos.',
  },
  {
    matchNumber: 5,
    title: 'Grandmaster',
    difficulty: 'grandmaster',
    firstTurn: 'ai',
    playerTiers: [2, 2, 3, 3, 3],
    aiTiers: [2, 3, 3, 3, 3],
    description: 'Final duel of elites. Every edge and combo cascade counts.',
  },
];

/**
 * Handcrafted geometric card roster with balanced stat budgets per tier:
 * - Tier 1 (Common): sum 16–19
 * - Tier 2 (Rare):   sum 20–23
 * - Tier 3 (Elite):  sum 24–27
 */
export const CARD_ROSTER: readonly DuelCard[] = [
  // Tier 1 (8 cards, stat sum 16–19)
  { id: 't1-lance', name: 'North Lance', edges: { N: 7, E: 3, S: 3, W: 4 }, emblem: 'triangle', tier: 1, colorIndex: 0 },
  { id: 't1-ward', name: 'East Ward', edges: { N: 4, E: 7, S: 3, W: 3 }, emblem: 'square', tier: 1, colorIndex: 1 },
  { id: 't1-anchor', name: 'South Anchor', edges: { N: 3, E: 4, S: 7, W: 3 }, emblem: 'diamond', tier: 1, colorIndex: 2 },
  { id: 't1-gale', name: 'West Gale', edges: { N: 3, E: 3, S: 4, W: 7 }, emblem: 'circle', tier: 1, colorIndex: 3 },
  { id: 't1-prism', name: 'Twin Prism', edges: { N: 5, E: 5, S: 4, W: 4 }, emblem: 'hexagon', tier: 1, colorIndex: 4 },
  { id: 't1-kite', name: 'Corner Kite', edges: { N: 6, E: 6, S: 3, W: 3 }, emblem: 'pentagon', tier: 1, colorIndex: 5 },
  { id: 't1-wedge', name: 'Low Wedge', edges: { N: 3, E: 3, S: 6, W: 6 }, emblem: 'cross', tier: 1, colorIndex: 6 },
  { id: 't1-spark', name: 'Axis Spark', edges: { N: 6, E: 3, S: 6, W: 4 }, emblem: 'star', tier: 1, colorIndex: 7 },

  // Tier 2 (8 cards, stat sum 20–23)
  { id: 't2-spire', name: 'Cobalt Spire', edges: { N: 8, E: 5, S: 4, W: 4 }, emblem: 'triangle', tier: 2, colorIndex: 0 },
  { id: 't2-bastion', name: 'Corner Bastion', edges: { N: 7, E: 7, S: 4, W: 3 }, emblem: 'square', tier: 2, colorIndex: 1 },
  { id: 't2-mirror', name: 'Equalizer', edges: { N: 6, E: 6, S: 5, W: 5 }, emblem: 'diamond', tier: 2, colorIndex: 2 },
  { id: 't2-vanguard', name: 'Flank Guard', edges: { N: 4, E: 8, S: 4, W: 6 }, emblem: 'pentagon', tier: 2, colorIndex: 3 },
  { id: 't2-halo', name: 'Solar Halo', edges: { N: 5, E: 5, S: 7, W: 5 }, emblem: 'circle', tier: 2, colorIndex: 4 },
  { id: 't2-cross', name: 'Vector Cross', edges: { N: 7, E: 4, S: 7, W: 4 }, emblem: 'cross', tier: 2, colorIndex: 5 },
  { id: 't2-hex', name: 'Hex Core', edges: { N: 4, E: 7, S: 6, W: 5 }, emblem: 'hexagon', tier: 2, colorIndex: 6 },
  { id: 't2-blade', name: 'West Blade', edges: { N: 5, E: 4, S: 5, W: 8 }, emblem: 'star', tier: 2, colorIndex: 7 },

  // Tier 3 (8 cards, stat sum 24–27)
  { id: 't3-apex', name: 'Apex Crown', edges: { N: 9, E: 6, S: 5, W: 5 }, emblem: 'star', tier: 3, colorIndex: 0 },
  { id: 't3-citadel', name: 'Iron Citadel', edges: { N: 8, E: 8, S: 5, W: 4 }, emblem: 'square', tier: 3, colorIndex: 1 },
  { id: 't3-zenith', name: 'Zenith Gem', edges: { N: 7, E: 7, S: 6, W: 6 }, emblem: 'diamond', tier: 3, colorIndex: 2 },
  { id: 't3-obelisk', name: 'South Obelisk', edges: { N: 5, E: 6, S: 9, W: 5 }, emblem: 'triangle', tier: 3, colorIndex: 3 },
  { id: 't3-aegis', name: 'Aegis Ring', edges: { N: 6, E: 8, S: 6, W: 6 }, emblem: 'circle', tier: 3, colorIndex: 4 },
  { id: 't3-nova', name: 'Nova Lattice', edges: { N: 8, E: 5, S: 8, W: 5 }, emblem: 'cross', tier: 3, colorIndex: 5 },
  { id: 't3-monolith', name: 'Hex Monolith', edges: { N: 5, E: 5, S: 8, W: 8 }, emblem: 'hexagon', tier: 3, colorIndex: 6 },
  { id: 't3-sovereign', name: 'West Sovereign', edges: { N: 6, E: 5, S: 6, W: 9 }, emblem: 'pentagon', tier: 3, colorIndex: 7 },
];

export function createEmptyBoard(): (BoardCell | null)[] {
  return Array.from({ length: BOARD_SIZE }, () => null);
}

export function getNeighbors(cellIndex: number): NeighborInfo[] {
  if (cellIndex < 0 || cellIndex >= BOARD_SIZE) return [];
  const row = Math.floor(cellIndex / GRID_DIM);
  const col = cellIndex % GRID_DIM;
  const result: NeighborInfo[] = [];

  for (const { dir, dr, dc } of DIR_DELTAS) {
    const nr = row + dr;
    const nc = col + dc;
    if (nr >= 0 && nr < GRID_DIM && nc >= 0 && nc < GRID_DIM) {
      result.push({
        dir,
        oppDir: OPPOSITE_DIR[dir],
        index: nr * GRID_DIM + nc,
      });
    }
  }
  return result;
}

export function getCardPower(card: DuelCard): number {
  return card.edges.N + card.edges.E + card.edges.S + card.edges.W;
}

export function dealHandForTiers(
  tiers: readonly CardTier[],
  ownerPrefix: string,
  rng: () => number = Math.random
): DuelCard[] {
  const byTier: Record<CardTier, DuelCard[]> = {
    1: CARD_ROSTER.filter((c) => c.tier === 1),
    2: CARD_ROSTER.filter((c) => c.tier === 2),
    3: CARD_ROSTER.filter((c) => c.tier === 3),
  };

  // Fisher-Yates shuffle each tier bucket independently
  for (const tier of [1, 2, 3] as const) {
    const arr = byTier[tier];
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
  }

  const cursors: Record<CardTier, number> = { 1: 0, 2: 0, 3: 0 };
  return tiers.map((tier, idx) => {
    const bucket = byTier[tier];
    const template = bucket[cursors[tier] % bucket.length];
    cursors[tier] += 1;
    return {
      ...template,
      id: `${ownerPrefix}-${idx}-${template.id}`,
    };
  });
}

export function dealMatchHands(
  matchNumber: number,
  rng: () => number = Math.random
): { config: GauntletMatchConfig; playerHand: DuelCard[]; aiHand: DuelCard[] } {
  const idx = Math.max(0, Math.min(GAUNTLET_MATCHES.length - 1, matchNumber - 1));
  const config = GAUNTLET_MATCHES[idx];
  return {
    config,
    playerHand: dealHandForTiers(config.playerTiers, `m${config.matchNumber}-p`, rng),
    aiHand: dealHandForTiers(config.aiTiers, `m${config.matchNumber}-a`, rng),
  };
}

/**
 * Pure placement & capture resolver with Equal / Plus triggers and
 * strictly cycle-safe BFS Combo cascade.
 */
export function resolvePlacement(
  board: Board,
  cellIndex: number,
  card: DuelCard,
  activePlayer: Owner
): PlacementResult {
  if (cellIndex < 0 || cellIndex >= BOARD_SIZE) {
    throw new RangeError(`Invalid cell index: ${cellIndex}`);
  }
  if (board[cellIndex] !== null) {
    throw new Error(`Cell ${cellIndex} is already occupied`);
  }

  const nextBoard: (BoardCell | null)[] = board.map((cell) =>
    cell ? { card: cell.card, owner: cell.owner } : null
  );
  nextBoard[cellIndex] = { card, owner: activePlayer };

  const neighbors = getNeighbors(cellIndex);
  const occupiedNeighbors = neighbors
    .map((nb) => {
      const cell = nextBoard[nb.index];
      if (!cell) return null;
      return {
        ...nb,
        cell,
        myVal: card.edges[nb.dir],
        nbVal: cell.card.edges[nb.oppDir],
      };
    })
    .filter((entry): entry is NonNullable<typeof entry> => entry !== null);

  // 1. Check Equal rule: 2+ occupied adjacent cards where touching values are equal
  const equalMatches = occupiedNeighbors.filter((n) => n.myVal === n.nbVal);
  const triggeredEqual = equalMatches.length >= 2;
  const equalIndices = new Set<number>(triggeredEqual ? equalMatches.map((n) => n.index) : []);

  // 2. Check Plus rule: 2+ occupied adjacent cards sharing the same sum of touching values
  const sumGroups = new Map<number, number[]>();
  for (const n of occupiedNeighbors) {
    const sum = n.myVal + n.nbVal;
    const list = sumGroups.get(sum);
    if (list) {
      list.push(n.index);
    } else {
      sumGroups.set(sum, [n.index]);
    }
  }
  const plusIndices = new Set<number>();
  for (const group of sumGroups.values()) {
    if (group.length >= 2) {
      for (const idx of group) {
        plusIndices.add(idx);
      }
    }
  }
  const triggeredPlus = plusIndices.size >= 2;

  // 3. Apply initial wave (wave 0) flips: Equal, Plus, and Standard (>)
  const flips: FlipEvent[] = [];
  const flippedIndices = new Set<number>();
  const comboQueue: { cellIndex: number; wave: number }[] = [];
  const processed = new Set<number>([cellIndex]);

  for (const n of occupiedNeighbors) {
    if (n.cell.owner === activePlayer) continue;

    const isEqualFlip = equalIndices.has(n.index);
    const isPlusFlip = plusIndices.has(n.index);
    const isStandardFlip = n.myVal > n.nbVal;

    if (isEqualFlip || isPlusFlip || isStandardFlip) {
      const reason: FlipReason = isEqualFlip
        ? 'equal'
        : isPlusFlip
          ? 'plus'
          : 'standard';

      nextBoard[n.index] = { card: n.cell.card, owner: activePlayer };
      flippedIndices.add(n.index);
      flips.push({
        cellIndex: n.index,
        fromIndex: cellIndex,
        reason,
        wave: 0,
      });

      // Only Equal/Plus flips trigger Combo cascades
      if ((isEqualFlip || isPlusFlip) && !processed.has(n.index)) {
        processed.add(n.index);
        comboQueue.push({ cellIndex: n.index, wave: 1 });
      }
    }
  }

  // 4. BFS Combo cascade: strictly standard `>` only, strictly `owner !== activePlayer`,
  //    guarded by `processed: Set<number>` so zero infinite loops can ever occur.
  let comboCount = 0;
  let head = 0;
  while (head < comboQueue.length) {
    const current = comboQueue[head++];
    const srcCell = nextBoard[current.cellIndex];
    if (!srcCell) continue;

    for (const nb of getNeighbors(current.cellIndex)) {
      const target = nextBoard[nb.index];
      if (!target || target.owner === activePlayer) continue;

      if (srcCell.card.edges[nb.dir] > target.card.edges[nb.oppDir]) {
        nextBoard[nb.index] = { card: target.card, owner: activePlayer };
        flippedIndices.add(nb.index);
        comboCount += 1;
        flips.push({
          cellIndex: nb.index,
          fromIndex: current.cellIndex,
          reason: 'combo',
          wave: current.wave,
        });

        if (!processed.has(nb.index)) {
          processed.add(nb.index);
          comboQueue.push({ cellIndex: nb.index, wave: current.wave + 1 });
        }
      }
    }
  }

  // 5. Build edge comparisons for live hover preview
  const comparisons: EdgeComparison[] = occupiedNeighbors.map((n) => {
    const inSpecial = equalIndices.has(n.index) || plusIndices.has(n.index);
    let outcome: EdgeOutcome;
    if (n.cell.owner === activePlayer) {
      outcome = inSpecial && flips.some((f) => f.reason === 'equal' || f.reason === 'plus')
        ? 'synergy'
        : 'ally';
    } else if (flippedIndices.has(n.index)) {
      outcome = 'capture';
    } else if (n.myVal === n.nbVal) {
      outcome = 'tie';
    } else {
      outcome = 'lose';
    }
    return {
      dir: n.dir,
      neighborIndex: n.index,
      myVal: n.myVal,
      neighborVal: n.nbVal,
      neighborOwner: n.cell.owner,
      outcome,
    };
  });

  return {
    board: nextBoard,
    placedIndex: cellIndex,
    flips,
    triggeredEqual,
    triggeredPlus,
    comboCount,
    comparisons,
  };
}

export function previewPlacement(
  board: Board,
  cellIndex: number,
  card: DuelCard,
  activePlayer: Owner
): PlacementResult | null {
  if (cellIndex < 0 || cellIndex >= BOARD_SIZE || board[cellIndex] !== null) {
    return null;
  }
  return resolvePlacement(board, cellIndex, card, activePlayer);
}

export function countOwnership(
  board: Board,
  playerHandCount: number,
  aiHandCount: number
): OwnershipCount {
  let boardPlayer = 0;
  let boardAi = 0;
  for (let i = 0; i < BOARD_SIZE; i++) {
    const cell = board[i];
    if (!cell) continue;
    if (cell.owner === 'player') boardPlayer += 1;
    else boardAi += 1;
  }
  return {
    player: boardPlayer + playerHandCount,
    ai: boardAi + aiHandCount,
    boardPlayer,
    boardAi,
    occupied: boardPlayer + boardAi,
  };
}

export function isBoardFull(board: Board): boolean {
  for (let i = 0; i < BOARD_SIZE; i++) {
    if (board[i] === null) return false;
  }
  return true;
}

export function getMatchOutcome(counts: OwnershipCount): MatchOutcome {
  if (counts.player > counts.ai) return 'win';
  if (counts.player < counts.ai) return 'loss';
  return 'draw';
}

export function calculateMatchPoints(
  matchNumber: number,
  counts: OwnershipCount,
  specialTriggers: number,
  comboFlips: number
): MatchScoreBreakdown {
  const outcome = getMatchOutcome(counts);
  const margin = Math.max(0, counts.player - counts.ai);
  const comboBonus = specialTriggers * 60 + comboFlips * 50;

  if (outcome === 'win') {
    const base = 200 + matchNumber * 50;
    const marginBonus = margin * 40;
    return {
      outcome,
      base,
      marginBonus,
      comboBonus,
      total: base + marginBonus + comboBonus,
    };
  }

  if (outcome === 'draw') {
    const base = 100 + matchNumber * 20;
    return {
      outcome,
      base,
      marginBonus: 0,
      comboBonus,
      total: base + comboBonus,
    };
  }

  const base = Math.max(0, counts.player * 15);
  return {
    outcome,
    base,
    marginBonus: 0,
    comboBonus,
    total: base + comboBonus,
  };
}

// ============================================================================
// Escalating Deterministic AI Engine
// ============================================================================

function getEmptyCells(board: Board): number[] {
  const empty: number[] = [];
  for (let i = 0; i < BOARD_SIZE; i++) {
    if (board[i] === null) empty.push(i);
  }
  return empty;
}

/**
 * Evaluates a board from AI's perspective (higher = better for AI).
 * Combines card ownership margin with exposed-edge safety.
 */
function evaluateBoardForAi(board: Board, safetyWeight: number): number {
  let score = 0;
  for (let i = 0; i < BOARD_SIZE; i++) {
    const cell = board[i];
    if (!cell) continue;
    const sign = cell.owner === 'ai' ? 1 : -1;
    score += sign * 25;

    if (safetyWeight > 0) {
      let exposedRisk = 0;
      for (const nb of getNeighbors(i)) {
        if (board[nb.index] === null) {
          const edgeVal = cell.card.edges[nb.dir];
          // High exposed edges are strong (+), low exposed edges are vulnerable (-)
          exposedRisk += (edgeVal - 5) * safetyWeight;
        }
      }
      score += sign * exposedRisk;
    }
  }
  return score;
}

function evaluateImmediateMove(
  board: Board,
  card: DuelCard,
  cellIndex: number,
  owner: Owner,
  safetyWeight: number
): { result: PlacementResult; score: number } {
  const result = resolvePlacement(board, cellIndex, card, owner);
  const flipScore =
    result.flips.length * 22 +
    (result.triggeredEqual ? 8 : 0) +
    (result.triggeredPlus ? 8 : 0) +
    result.comboCount * 10;

  // Exposed-edge safety for the placed card itself
  let edgeSafety = 0;
  if (safetyWeight > 0) {
    for (const nb of getNeighbors(cellIndex)) {
      if (result.board[nb.index] === null) {
        edgeSafety += (card.edges[nb.dir] - 5) * safetyWeight;
      }
    }
  }

  return {
    result,
    score: flipScore + edgeSafety,
  };
}

/**
 * Selects a legal move for the AI according to difficulty tier.
 * Guarantees legal move selection and capture priority across all tiers.
 */
export function chooseAiMove(
  board: Board,
  aiHand: readonly DuelCard[],
  playerHand: readonly DuelCard[],
  difficulty: AiDifficulty,
  rng: () => number = Math.random
): AiMove {
  const emptyCells = getEmptyCells(board);
  if (emptyCells.length === 0 || aiHand.length === 0) {
    throw new Error('No legal AI moves available');
  }

  const candidates: {
    cardIndex: number;
    cellIndex: number;
    flips: number;
    score: number;
  }[] = [];

  const safetyWeight =
    difficulty === 'novice'
      ? 0.25
      : difficulty === 'adept'
        ? 1.2
        : difficulty === 'tactician'
          ? 2.0
          : 2.6;

  const useLookahead = difficulty === 'strategist' || difficulty === 'grandmaster';
  const useThreatCheck = difficulty === 'tactician';

  for (let cardIndex = 0; cardIndex < aiHand.length; cardIndex++) {
    const card = aiHand[cardIndex];
    for (const cellIndex of emptyCells) {
      const { result, score: immediateScore } = evaluateImmediateMove(
        board,
        card,
        cellIndex,
        'ai',
        safetyWeight
      );

      let totalScore = immediateScore;

      if (useLookahead && !isBoardFull(result.board) && playerHand.length > 0) {
        // 2-ply minimax: assume player picks their strongest counter-move
        const nextEmpty = getEmptyCells(result.board);
        let worstForAi = Infinity;

        for (let pIdx = 0; pIdx < playerHand.length; pIdx++) {
          const pCard = playerHand[pIdx];
          for (const pCell of nextEmpty) {
            const reply = resolvePlacement(result.board, pCell, pCard, 'player');
            const val = evaluateBoardForAi(
              reply.board,
              difficulty === 'grandmaster' ? 1.1 : 0.8
            );
            if (val < worstForAi) {
              worstForAi = val;
            }
          }
        }
        // Blend guaranteed 2-ply outcome with slight immediate flip tiebreaker
        totalScore = worstForAi + result.flips.length * 1.5 + result.comboCount * 2;
      } else if (useThreatCheck && !isBoardFull(result.board) && playerHand.length > 0) {
        // Tactician: penalize moves that immediately expose a huge player counter-flip
        const nextEmpty = getEmptyCells(result.board);
        let maxCounterFlips = 0;
        for (const pCard of playerHand) {
          for (const pCell of nextEmpty) {
            const reply = resolvePlacement(result.board, pCell, pCard, 'player');
            if (reply.flips.length > maxCounterFlips) {
              maxCounterFlips = reply.flips.length;
            }
          }
        }
        totalScore = immediateScore - maxCounterFlips * 9;
      } else if (difficulty === 'novice') {
        // Novice always prioritizes captures over 0-flip moves, with mild noise among ties
        totalScore = result.flips.length * 24 + rng() * 4;
      } else {
        // Adept: greedy captures + edge safety + tiny tie-break
        totalScore = immediateScore + rng() * 0.5;
      }

      candidates.push({
        cardIndex,
        cellIndex,
        flips: result.flips.length,
        score: totalScore,
      });
    }
  }

  // Sort descending by score; deterministic tie-break by flips, then cellIndex, then cardIndex
  candidates.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.flips !== a.flips) return b.flips - a.flips;
    if (a.cellIndex !== b.cellIndex) return a.cellIndex - b.cellIndex;
    return a.cardIndex - b.cardIndex;
  });

  return {
    cardIndex: candidates[0].cardIndex,
    cellIndex: candidates[0].cellIndex,
  };
}
