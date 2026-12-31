import type { Text } from './tr';
import type { BeamColor, Dir, LevelDef, TargetColor, Tile } from './raytrace';

function empty(): Tile {
  return { kind: 'empty', rot: 0, rotatable: false };
}

interface PlacedTile {
  x: number;
  y: number;
  tile: Tile;
  solRot?: Dir;
}

function buildLevel(
  id: number,
  name: Text,
  width: number,
  height: number,
  par: number,
  placements: PlacedTile[],
  hint?: Text
): LevelDef {
  const tiles: Tile[] = Array.from({ length: width * height }, () => empty());
  const solutionRotations: Record<number, Dir> = {};

  for (const p of placements) {
    const idx = p.y * width + p.x;
    tiles[idx] = { ...p.tile };
    if (p.solRot !== undefined) {
      solutionRotations[idx] = p.solRot;
    } else if (p.tile.rotatable) {
      solutionRotations[idx] = p.tile.rot;
    }
  }

  return {
    id,
    name,
    hint,
    width,
    height,
    par,
    tiles,
    solutionRotations,
  };
}

const wall = (x: number, y: number): PlacedTile => ({
  x,
  y,
  tile: { kind: 'wall', rot: 0, rotatable: false },
});

const source = (x: number, y: number, rot: Dir, color: BeamColor = 'cyan'): PlacedTile => ({
  x,
  y,
  tile: { kind: 'source', rot, rotatable: false, color },
});

const target = (x: number, y: number, color: TargetColor = 'any'): PlacedTile => ({
  x,
  y,
  tile: { kind: 'target', rot: 0, rotatable: false, color },
});

const filter = (x: number, y: number, color: BeamColor): PlacedTile => ({
  x,
  y,
  tile: { kind: 'filter', rot: 0, rotatable: false, color },
});

const mirror = (x: number, y: number, initRot: Dir, solRot: Dir): PlacedTile => ({
  x,
  y,
  tile: { kind: 'mirror', rot: initRot, rotatable: true },
  solRot,
});

const fixedMirror = (x: number, y: number, rot: Dir): PlacedTile => ({
  x,
  y,
  tile: { kind: 'mirror', rot, rotatable: false },
});

const splitter = (x: number, y: number, initRot: Dir, solRot: Dir): PlacedTile => ({
  x,
  y,
  tile: { kind: 'splitter', rot: initRot, rotatable: true },
  solRot,
});

// Direction shorthand: N=0, E=1, S=2, W=3
// Mirror rot: 0 = '/' (N<->E, S<->W), 1 = '\' (N<->W, E<->S)
// Splitter rot: open on [rot, (rot+1)%4, (rot+3)%4], closed back on (rot+2)%4
//   rot=0 (┴): open N,E,W | closed S
//   rot=1 (├): open N,E,S | closed W
//   rot=2 (┬): open E,S,W | closed N
//   rot=3 (┤): open N,S,W | closed E

export const HANDCRAFTED_LEVELS: readonly LevelDef[] = [
  // Level 1: Single mirror reflection
  // Source (0,2) E -> Mirror (3,2) sol='/'(0) turns N -> Target (3,0)
  buildLevel(
    1,
    'First Bounce',
    5,
    5,
    1,
    [
      source(0, 2, 1, 'cyan'),
      mirror(3, 2, 1, 0),
      target(3, 0, 'any'),
    ],
    'Click highlighted tiles to rotate · Right-click rotates counter-clockwise'
  ),

  // Level 2: Double reflection around a barrier
  // Source (0,1) E -> Mirror (4,1) sol='\'(1) turns S -> Mirror (4,4) sol='/'(0) turns W -> Target (1,4)
  buildLevel(2, 'Double Bounce', 6, 5, 2, [
    source(0, 1, 1, 'cyan'),
    wall(2, 2),
    wall(2, 3),
    mirror(4, 1, 0, 1),
    mirror(4, 4, 1, 0),
    target(1, 4, 'cyan'),
  ]),

  // Level 3: Fixed relay mirror + rotatable mirrors
  // Source (0,4) E -> Mirror (2,4) sol='/'(0) turns N -> FixedMirror (2,1) '\'(1) turns W? No: N hitting '\' goes W!
  // Wait: N hitting '/' goes E! So FixedMirror (2,1) '/' (0) turns N->E -> Mirror (5,1) sol='\'(1) turns S -> Target (5,4)
  buildLevel(
    3,
    'Fixed Relay',
    6,
    5,
    2,
    [
      source(0, 4, 1, 'cyan'),
      mirror(2, 4, 1, 0),
      fixedMirror(2, 1, 0),
      mirror(5, 1, 0, 1),
      wall(3, 3),
      wall(4, 3),
      target(5, 4, 'cyan'),
    ],
    'Pinned tiles with rivets are fixed relays — route your beam through them'
  ),

  // Level 4: Zig-zag corridor
  // Source (0,0) E -> M(4,0) '\'(1) -> S -> M(4,2) '/'(0) -> W -> M(1,2) '\'(1) -> S -> M(1,5) '\'(1)? S hitting '\' goes E! -> Target (5,5)
  buildLevel(4, 'Zig-Zag Relay', 6, 6, 3, [
    source(0, 0, 1, 'cyan'),
    wall(2, 1),
    wall(3, 1),
    wall(3, 3),
    wall(3, 4),
    mirror(4, 0, 0, 1),
    mirror(4, 2, 1, 0),
    fixedMirror(1, 2, 0),
    mirror(1, 5, 0, 1),
    target(5, 5, 'cyan'),
  ]),

  // Level 5: First T-Splitter
  // Source (0,2) E -> Splitter (3,2) sol=3 (┤: open W,N,S) splits N & S
  //   N -> Target (3,0)
  //   S -> Mirror (3,4) sol='\'(1) (S hitting '\' -> E) -> Target (5,4)
  buildLevel(
    5,
    'Beam Splitter',
    6,
    5,
    2,
    [
      source(0, 2, 1, 'cyan'),
      splitter(3, 2, 2, 3),
      target(3, 0, 'cyan'),
      mirror(3, 4, 0, 1),
      target(5, 4, 'cyan'),
    ],
    'T-Splitters divide incoming beams out both open ports'
  ),

  // Level 6: Twin Branches (straight + perpendicular split)
  // Source (0,3) E -> Splitter (2,3) sol=0 (┴: open N,E,W; entering W -> exits N & E)
  //   Branch N: (2,0) Mirror sol='/'(0) (N->E) -> Target (6,0)
  //   Branch E: (5,3) Mirror sol='\'(1) (E->S) -> (5,5) FixedMirror '/'(0) (S->W) -> Target (2,5)
  buildLevel(6, 'Twin Branches', 7, 6, 3, [
    source(0, 3, 1, 'cyan'),
    splitter(2, 3, 3, 0),
    wall(2, 4),
    wall(4, 1),
    wall(4, 2),
    mirror(2, 0, 1, 0),
    target(6, 0, 'cyan'),
    mirror(5, 3, 0, 1),
    fixedMirror(5, 5, 0),
    target(2, 5, 'any'),
  ]),

  // Level 7: Chromatic Lens (Amber filter)
  // Direct shortcut E from (0,1) hits wall at (3,1) or Amber target with Cyan!
  // Better: Source (0,1) E -> Mirror (2,1) sol='\'(1) turns S -> Mirror (2,4) sol='\'(1) (S->E) -> Filter Amber (4,4) -> Mirror (5,4) sol='/'(0) (E->N) -> Target Amber (5,1)
  // Note: If player rotates (2,1) to '/', beam goes N off-board.
  buildLevel(
    7,
    'Chromatic Lens',
    6,
    5,
    3,
    [
      source(0, 1, 1, 'cyan'),
      mirror(2, 1, 0, 1),
      wall(3, 2),
      mirror(2, 4, 0, 1),
      filter(4, 4, 'amber'),
      mirror(5, 4, 1, 0),
      target(5, 1, 'amber'),
    ],
    'Route beams through colored filters to match target colors'
  ),

  // Level 8: Dual Spectrum (split into Cyan + Magenta)
  // Source (0,2) E -> Splitter (2,2) sol=2 (┬: open E,S,W; entering W -> exits E & S)
  //   Branch E: continues E -> Mirror (5,2) sol='/'(0) (E->N) -> Target Cyan (5,0)
  //   Branch S: Filter Magenta (2,4) -> Mirror (2,5) sol='\'(1) (S->E) -> Target Magenta (6,5)
  buildLevel(8, 'Dual Spectrum', 7, 6, 3, [
    source(0, 2, 1, 'cyan'),
    splitter(2, 2, 1, 2),
    mirror(5, 2, 1, 0),
    target(5, 0, 'cyan'),
    wall(4, 3),
    filter(2, 4, 'magenta'),
    mirror(2, 5, 0, 1),
    target(6, 5, 'magenta'),
  ]),

  // Level 9: Beam Crossing (beams intersect cleanly at an empty cell!)
  // Source (0,3) E -> Splitter (1,3) fixed=2 (┬: E & S)
  //   Branch E: (5,3) Mirror sol='/'(0) (E->N) -> (5,1) Mirror sol='\'(1) (N->W) -> (3,1) Mirror sol='/'(0) (W->S) -> crosses (3,3) going S! -> Filter Amber (3,4) -> Target Amber (3,5)
  //   Branch S: (1,5) Mirror sol='\'(1) (S->E) -> wait that hits (3,5) from W! Let's route Branch S cleanly:
  // Let's make the crossing super clean:
  // Source (0,2) E -> Splitter (2,2) sol=0 (┴: open N,E,W -> exits N & E)
  //   Branch N: (2,0) Mirror sol='/'(0) (N->E) -> (5,0) Mirror sol='\'(1) (E->S) -> crosses (5,2)! -> Filter Amber (5,4) -> Target Amber (5,5)
  //   Branch E: passes straight through (5,2) going E -> (6,2) Mirror sol='\'(1) (E->S)? Let's go E->N! Or straight to Target Cyan (6,2)!
  //   Wait: if Branch E hits Target Cyan (6,2) right away, let's add a reflection so it requires a move:
  //   Branch E: passes (5,2) -> (6,2) Mirror sol='/'(0) (E->N) -> Target Cyan (6,0)? Wait (5,0) is Mirror!
  //   So (6,2) Mirror sol='\'(1) (E->S) -> (6,5) Mirror? No, (6,4) Mirror? Let's put Target Cyan at (6,5) and wall/mirror at (6,2)!
  //   Let's check beam crossing at (5,2):
  //     Horizontal Cyan beam travels E from (2,2) across (3,2), (4,2), (5,2) to (6,2) Mirror sol='\'(1) -> S to Target Cyan (6,5).
  //     Vertical Cyan beam travels S from (5,0) across (5,1), (5,2), (5,3) into Filter Amber (5,4) -> Target Amber (5,5).
  //   Let's check if (2,0), (5,0), (6,2), (2,2) are all needed:
  //     (2,2) Splitter: init=1, sol=0 (1 click CCW or 3 CW -> let's set init=3 so 1 CW click!)
  //     (2,0) Mirror: init=1, sol=0 (1 click)
  //     (5,0) Mirror: init=0, sol=1 (1 click)
  //     (6,2) Mirror: init=0, sol=1 (1 click)
  //   Par = 4! And beams cross right at (5,2)!
  buildLevel(
    9,
    'Prism Crossing',
    7,
    6,
    4,
    [
      source(0, 2, 1, 'cyan'),
      splitter(2, 2, 3, 0),
      mirror(2, 0, 1, 0),
      mirror(5, 0, 0, 1),
      wall(3, 1),
      wall(3, 4),
      filter(5, 4, 'amber'),
      target(5, 5, 'amber'),
      mirror(6, 2, 0, 1),
      target(6, 5, 'cyan'),
    ],
    'Laser beams can cross through empty tiles without blocking each other'
  ),

  // Level 10: Tri-Beam Cascade (1 source -> 2 splitters -> 3 colored targets!)
  // Source (0,3) E (cyan) -> Splitter1 (2,3) sol=0 (┴: exits N & E)
  //   Branch N: (2,1) Mirror sol='/'(0) (N->E) -> Filter Amber (4,1) -> Target Amber (6,1)
  //   Branch E: Splitter2 (4,3) sol=2 (┬: open E,S,W; entering W -> exits E & S)
  //     Branch E2: (6,3) Mirror sol='\'(1) (E->S) -> Target Cyan (6,6)
  //     Branch S2: Filter Magenta (4,5) -> Mirror (4,6) sol='/'(0) (S->W) -> Target Magenta (1,6)
  buildLevel(10, 'Tri-Beam Cascade', 7, 7, 5, [
    source(0, 3, 1, 'cyan'),
    splitter(2, 3, 3, 0),
    mirror(2, 1, 1, 0),
    filter(4, 1, 'amber'),
    target(6, 1, 'amber'),
    splitter(4, 3, 1, 2),
    mirror(6, 3, 0, 1),
    target(6, 6, 'cyan'),
    filter(4, 5, 'magenta'),
    mirror(4, 6, 1, 0),
    target(1, 6, 'magenta'),
    wall(1, 2),
    wall(5, 4),
  ]),

  // Level 11: Dual Emitters (2 simultaneous sources: Cyan + Magenta)
  // Source1 (0,1) E (cyan) -> Mirror (3,1) sol='\'(1) (E->S) -> Splitter (3,4) sol=2? No, entering N (going S): need open N!
  //   Splitter (3,4) sol=0 (┴: open N,E,W; entering N -> exits E & W)
  //     West: Target Cyan (0,4)
  //     East: Mirror (6,4) sol='\'(1) (E->S) -> Target Any (6,6)
  // Source2 (6,0) S (magenta) -> Mirror (6,2) sol='/'(0) (S->W) -> crosses (3,2) going W! -> Mirror (1,2) sol='/'(0) (W->S) -> Mirror (1,6) sol='\'(1) (S->E) -> Target Magenta (4,6)
  // Let's check for collisions:
  //   Source1 path: (0,1)-(3,1)-(3,2)-(3,3)-(3,4) -> W to (0,4); E to (6,4) -> S to (6,6).
  //   Source2 path: (6,0)-(6,1)-(6,2) -> W across (5,2),(4,2),(3,2),(2,2) to (1,2) -> S across (1,3),(1,4) WAIT!
  //   (1,4) is on the W path from (3,4) to (0,4)! That's an empty cell crossing — totally fine!
  //   Wait: Source2 continues S from (1,2) across (1,3),(1,4),(1,5) to (1,6) -> E across (2,6),(3,6) to Target Magenta (4,6).
  //   Zero tile conflicts! Two clean beam crossings at (3,2) and (1,4)!
  //   Rotatable tiles: M(3,1), S(3,4), M(6,4), M(6,2), M(1,2), M(1,6) -> 6 rotatable tiles, let's fix M(1,2) to keep par = 5!
  buildLevel(11, 'Dual Emitters', 7, 7, 5, [
    source(0, 1, 1, 'cyan'),
    mirror(3, 1, 0, 1),
    splitter(3, 4, 3, 0),
    target(0, 4, 'cyan'),
    mirror(6, 4, 0, 1),
    target(6, 6, 'any'),
    source(6, 0, 2, 'magenta'),
    mirror(6, 2, 1, 0),
    fixedMirror(1, 2, 0),
    mirror(1, 6, 0, 1),
    target(4, 6, 'magenta'),
    wall(4, 3),
    wall(2, 5),
  ]),

  // Level 12: Filter Chain (Cyan -> Amber filter -> split -> one hits Amber, other goes through Magenta filter -> hits Magenta!)
  // Source (0,2) E (cyan) -> Mirror (1,2) sol='\'(1) (E->S) -> Mirror (1,4) sol='\'(1) (S->E) -> Filter Amber (3,4) ->
  // Splitter (5,4) sol=0 (┴: open N,E,W; entering W -> exits N & E)
  //   Branch N (amber): (5,1) Mirror sol='/'(0) (N->E) -> Target Amber (7,1)
  //   Branch E (amber): (7,4) Mirror sol='\'(1) (E->S) -> (7,5) Mirror sol='/'(0) (S->W) -> Filter Magenta (5,5) -> Target Magenta (2,5)
  // Also let's add a fixed splitter at (1,2) or keep simple? Wait: check moves:
  //   M(1,2) sol=1 init=0 (1)
  //   M(1,4) sol=1 init=0 (1)
  //   S(5,4) sol=0 init=3 (1)
  //   M(5,1) sol=0 init=1 (1)
  //   M(7,4) sol=1 init=0 (1)
  //   M(7,5) sol=0 init=1 (1) -> Let's fix M(7,5) so par = 5!
  buildLevel(12, 'Chromatic Cascade', 8, 6, 5, [
    source(0, 2, 1, 'cyan'),
    mirror(1, 2, 0, 1),
    mirror(1, 4, 0, 1),
    filter(3, 4, 'amber'),
    splitter(5, 4, 3, 0),
    mirror(5, 1, 1, 0),
    target(7, 1, 'amber'),
    mirror(7, 4, 0, 1),
    fixedMirror(7, 5, 0),
    filter(5, 5, 'magenta'),
    target(2, 5, 'magenta'),
    wall(3, 2),
    wall(4, 2),
  ]),

  // Level 13: Feedback Maze (2 splitters + walls + 3 colored targets)
  // Source (0,3) E (amber) -> Splitter1 (2,3) sol=3 (┤: open W,N,S -> exits N & S)
  //   Branch N (amber): (2,1) Mirror sol='/'(0) (N->E) -> Splitter2 (5,1) sol=2 (┬: open E,S,W; entering W -> exits E & S)
  //     E2 (amber): Target Amber (7,1)
  //     S2 (amber): Filter Cyan (5,3) -> (5,5) Mirror sol='\'(1)? S hitting '\' -> E -> Target Cyan (7,5)
  //   Branch S (amber): (2,5) Mirror sol='\'(1) (S->E) -> Filter Magenta (3,5) -> Mirror (4,5) sol='\'(1) (E->S) -> (4,6) Mirror sol='/'(0) (S->W) -> Target Magenta (1,6)
  // Wait let's check (4,5) -> (5,5) collision: Branch S turns S at (4,5), never touches (5,5)!
  // Let's check rotatable tiles:
  //   S(2,3) sol=3 init=2 (1)
  //   M(2,1) sol=0 init=1 (1)
  //   S(5,1) sol=2 init=1 (1)
  //   M(5,5) sol=1 init=0 (1)
  //   M(2,5) sol=1 init=0 (1)
  //   M(4,5) sol=1 init=0 (1)
  //   M(4,6) fixed='/'(0)
  // Par = 6!
  buildLevel(13, 'Prism Labyrinth', 8, 7, 6, [
    source(0, 3, 1, 'amber'),
    splitter(2, 3, 2, 3),
    mirror(2, 1, 1, 0),
    splitter(5, 1, 1, 2),
    target(7, 1, 'amber'),
    filter(5, 3, 'cyan'),
    mirror(5, 5, 0, 1),
    target(7, 5, 'cyan'),
    mirror(2, 5, 0, 1),
    filter(3, 5, 'magenta'),
    mirror(4, 5, 0, 1),
    fixedMirror(4, 6, 0),
    target(1, 6, 'magenta'),
    wall(3, 2),
    wall(4, 2),
    wall(6, 3),
  ]),

  // Level 14: Color Switchboard (2 sources, 2 splitters, 4 targets!)
  // Source1 (0,1) E (cyan) -> Splitter1 (2,1) sol=2 (┬: open E,S,W -> exits E & S)
  //   E1 (cyan): Mirror (6,1) sol='\'(1) (E->S) -> Target Cyan (6,4)
  //   S1 (cyan): Filter Magenta (2,3) -> Mirror (2,5) sol='\'(1) (S->E) -> Target Magenta (5,5)
  // Source2 (7,6) W (amber) -> Mirror (4,6) sol='\'(1) (W->N) -> Splitter2 (4,3) sol=2 (┬: open E,S,W; entering S -> exits E & W)
  //   Wait: at (4,3), entering from S (going N) with rot=2 (open E,S,W) exits E & W!
  //   W2 (amber): Wait (2,3) is Filter Magenta! If W2 goes W from (4,3) -> passes (3,3) -> enters Filter Magenta (2,3) -> becomes Magenta -> goes W to Target Any (0,3)!
  //     OH! That's SO COOL! The Magenta filter at (2,3) is shared perpendicularly by BOTH beams!
  //     Wait: let's verify:
  //       Beam S1 goes S through Filter Magenta (2,3) -> becomes Magenta -> goes S to (2,5) -> E to Target Magenta (5,5).
  //       Beam W2 goes W through Filter Magenta (2,3) -> becomes Magenta -> goes W to Target Any (0,3) (or even Target Magenta (0,3)!).
  //   E2 (amber): goes E from (4,3) across (5,3),(6,3) [crossing Beam E1 at (6,3)!] -> Mirror (7,3) sol='/'(0) (E->N) -> Target Amber (7,0)
  // Let's verify every cell for conflicts!
  //   E1: (2,1) -> (6,1) -> S across (6,2),(6,3) -> Target Cyan (6,4).
  //   S1: (2,1) -> (2,2) -> Filter(2,3) -> (2,4) -> M(2,5) -> E across (3,5),(4,5) -> Target Magenta (5,5).
  //   Source2: (7,6) -> W across (6,6),(5,6) -> M(4,6) -> N across (4,5) [crosses S1!], (4,4) -> Splitter2 (4,3).
  //   W2: (4,3) -> (3,3) -> Filter(2,3) -> (1,3) -> Target Any (0,3).
  //   E2: (4,3) -> (5,3) -> (6,3) [crosses E1!] -> M(7,3) -> N across (7,2),(7,1) -> Target Amber (7,0).
  //   ZERO conflicts, 2 crossings + 1 shared filter!
  //   Rotatable tiles: S(2,1), M(6,1), M(2,5), M(4,6), S(4,3), M(7,3) -> 6 rotatable tiles, par = 6!
  buildLevel(14, 'Color Switchboard', 8, 7, 6, [
    source(0, 1, 1, 'cyan'),
    splitter(2, 1, 1, 2),
    mirror(6, 1, 0, 1),
    target(6, 4, 'cyan'),
    filter(2, 3, 'magenta'),
    mirror(2, 5, 0, 1),
    target(5, 5, 'magenta'),
    source(7, 6, 3, 'amber'),
    mirror(4, 6, 0, 1),
    splitter(4, 3, 1, 2),
    target(0, 3, 'any'),
    mirror(7, 3, 1, 0),
    target(7, 0, 'amber'),
    wall(4, 0),
    wall(0, 5),
    wall(7, 4),
  ]),

  // Level 15: Grand Circuit (8x8 finale! 2 sources, 2 splitters, all 3 colors + neutral = 4 targets)
  // Source1 (0,2) E (cyan) -> Mirror (2,2) sol='/'(0) (E->N) -> Mirror (2,0) sol='/'(0) (N->E) ->
  //   Splitter1 (5,0) sol=2 (┬: open E,S,W; entering W -> exits E & S)
  //     E1 (cyan): Mirror (7,0) sol='\'(1) (E->S) -> Filter Amber (7,2) -> Mirror (7,4) sol='/'(0) (S->W) -> Target Amber (5,4)
  //     S1 (cyan): travels S from (5,0) across (5,1),(5,2) -> Mirror (5,3) sol='/'(0) (S->W) -> crosses (3,3) -> Target Cyan (1,3)
  // Source2 (0,7) E (magenta) -> Mirror (3,7) sol='/'(0) (E->N) ->
  //   Splitter2 (3,5) sol=2 (┬: open E,S,W; entering S -> exits E & W)
  //     W2 (magenta): Mirror (1,5) sol='\'(1) (W->N) -> wait (1,3) is Target Cyan! Let's put W2 -> Mirror (0,5) sol='\'(1) (W->N) -> Target Magenta (0,4)!
  //       Wait: (0,5) -> N to (0,4) is clean! Let's check: Source1 is at (0,2), no conflict!
  //     E2 (magenta): travels E from (3,5) -> Filter Cyan (4,5)? Or keep Magenta -> Mirror (6,5) sol='\'(1) (E->S) -> Mirror (6,7) sol='\'(1)? S hitting '\' -> E -> Target Any (7,7)!
  // Let's trace every cell of Level 15 to verify ZERO overlaps:
  //   S1 chain:
  //     (0,2) Source E -> (1,2) -> M(2,2) '/' -> (2,1) -> M(2,0) '/' -> (3,0),(4,0) -> Splitter1 (5,0) rot=2
  //     E1: (6,0) -> M(7,0) '\' -> (7,1) -> Filter Amber (7,2) -> (7,3) -> M(7,4) '/' -> (6,4) -> Target Amber (5,4)
  //     S1: (5,1),(5,2) -> M(5,3) '/' -> (4,3),(3,3),(2,3) -> Target Cyan (1,3)
  //   S2 chain:
  //     (0,7) Source E -> (1,7),(2,7) -> M(3,7) '/' -> (3,6) -> Splitter2 (3,5) rot=2
  //     W2: (2,5),(1,5) -> M(0,5) '\' -> Target Magenta (0,4)
  //     E2: (4,5),(5,5) -> M(6,5) '\' -> (6,6) -> M(6,7) '\' -> Target Any (7,7)
  //   All tiles completely disjoint!
  //   Let's check rotatable count:
  //     Fixed: M(2,0), M(7,0), M(6,7)
  //     Rotatable (7): M(2,2), S(5,0), M(7,4), M(5,3), M(3,7), S(3,5), M(0,5), M(6,5) -> fix M(0,5) too so 7 rotatable tiles!
  //   Let's count exact rotatable tiles:
  //     1. M(2,2): init=1, sol=0
  //     2. S(5,0): init=1, sol=2
  //     3. M(7,4): init=1, sol=0
  //     4. M(5,3): init=1, sol=0
  //     5. M(3,7): init=1, sol=0
  //     6. S(3,5): init=1, sol=2
  //     7. M(6,5): init=0, sol=1
  //   Par = 7!
  buildLevel(15, 'Grand Circuit', 8, 8, 7, [
    source(0, 2, 1, 'cyan'),
    mirror(2, 2, 1, 0),
    fixedMirror(2, 0, 0),
    splitter(5, 0, 1, 2),
    fixedMirror(7, 0, 1),
    filter(7, 2, 'amber'),
    mirror(7, 4, 1, 0),
    target(5, 4, 'amber'),
    mirror(5, 3, 1, 0),
    target(1, 3, 'cyan'),
    source(0, 7, 1, 'magenta'),
    mirror(3, 7, 1, 0),
    splitter(3, 5, 1, 2),
    fixedMirror(0, 5, 1),
    target(0, 4, 'magenta'),
    mirror(6, 5, 0, 1),
    fixedMirror(6, 7, 1),
    target(7, 7, 'any'),
    wall(3, 2),
    wall(4, 2),
    wall(4, 6),
    wall(1, 1),
  ]),
];

export const HANDCRAFTED_COUNT = HANDCRAFTED_LEVELS.length;
