import type { HoleDef } from './physics';

/**
 * 9 handcrafted geometric mini-golf holes in 960x560 world space.
 * Escalating mechanics:
 *  1. Straightaway      — Clean introductory lane with chamfered guide walls
 *  2. Ricochet Corner   — L-shaped dogleg with 45° angled bank wall
 *  3. Diamond Pinball   — Wide geometric arena with 3 bouncy diamond bumpers
 *  4. Dune Crossing     — Stepped S-corridor guarded by polygonal sand traps
 *  5. Turbo Alley       — U-bend runway powered by directional speed boost pads
 *  6. Warp Gate         — Twin-island chambers connected by linked warp portals
 *  7. Split Choice      — Upper boost lane vs. lower portal & sand risk-reward fork
 *  8. Prism Relay       — Dual warp portal pairs with angled deflectors & sand
 *  9. Grand Citadel     — Finale combining bumpers, sand, boost, angled walls & portal
 */
export const HOLES: readonly HoleDef[] = [
  // Hole 1 — Straightaway (Par 2)
  {
    id: 1,
    name: 'Straightaway',
    par: 2,
    outlines: [
      [
        { x: 130, y: 205 },
        { x: 165, y: 170 },
        { x: 795, y: 170 },
        { x: 830, y: 205 },
        { x: 830, y: 355 },
        { x: 795, y: 390 },
        { x: 165, y: 390 },
        { x: 130, y: 355 },
      ],
    ],
    obstacles: [
      // Two sleek triangular side baffles framing the center gate
      [
        { x: 445, y: 170 },
        { x: 515, y: 170 },
        { x: 480, y: 230 },
      ],
      [
        { x: 445, y: 390 },
        { x: 480, y: 330 },
        { x: 515, y: 390 },
      ],
    ],
    walls: [
      { ax: 445, ay: 170, bx: 480, by: 230, kind: 'angled' },
      { ax: 515, ay: 170, bx: 480, by: 230, kind: 'angled' },
      { ax: 445, ay: 390, bx: 480, by: 330, kind: 'angled' },
      { ax: 515, ay: 390, bx: 480, by: 330, kind: 'angled' },
    ],
    bumpers: [],
    sandTraps: [],
    boostPads: [],
    portals: [],
    start: { x: 215, y: 280 },
    cup: { x: 745, y: 280 },
  },

  // Hole 2 — Ricochet Corner (Par 2)
  {
    id: 2,
    name: 'Ricochet Corner',
    par: 2,
    outlines: [
      [
        { x: 165, y: 185 },
        { x: 265, y: 85 },
        { x: 795, y: 85 },
        { x: 825, y: 115 },
        { x: 825, y: 225 },
        { x: 795, y: 255 },
        { x: 355, y: 255 },
        { x: 355, y: 455 },
        { x: 325, y: 485 },
        { x: 195, y: 485 },
        { x: 165, y: 455 },
      ],
    ],
    walls: [
      // Highlighted 45° ricochet deflector right along the outer corner bevel
      { ax: 165, ay: 185, bx: 265, by: 85, kind: 'angled' },
      // Subtle angled kick along the far right wall
      { ax: 795, ay: 85, bx: 825, by: 115, kind: 'angled' },
    ],
    bumpers: [],
    sandTraps: [],
    boostPads: [],
    portals: [],
    start: { x: 260, y: 420 },
    cup: { x: 745, y: 170 },
  },

  // Hole 3 — Diamond Pinball (Par 2)
  {
    id: 3,
    name: 'Diamond Pinball',
    par: 2,
    outlines: [
      [
        { x: 110, y: 175 },
        { x: 195, y: 90 },
        { x: 765, y: 90 },
        { x: 850, y: 175 },
        { x: 850, y: 385 },
        { x: 765, y: 470 },
        { x: 195, y: 470 },
        { x: 110, y: 385 },
      ],
    ],
    walls: [
      { ax: 110, ay: 175, bx: 195, by: 90, kind: 'angled' },
      { ax: 765, ay: 90, bx: 850, by: 175, kind: 'angled' },
      { ax: 850, ay: 385, bx: 765, by: 470, kind: 'angled' },
      { ax: 195, ay: 470, bx: 110, by: 385, kind: 'angled' },
    ],
    bumpers: [
      { id: 'h3-b1', x: 400, y: 280, rx: 32, ry: 32, restitution: 1.14 },
      { id: 'h3-b2', x: 560, y: 195, rx: 28, ry: 28, restitution: 1.14 },
      { id: 'h3-b3', x: 560, y: 365, rx: 28, ry: 28, restitution: 1.14 },
    ],
    sandTraps: [],
    boostPads: [],
    portals: [],
    start: { x: 195, y: 280 },
    cup: { x: 760, y: 280 },
  },

  // Hole 4 — Dune Crossing (Par 3)
  {
    id: 4,
    name: 'Dune Crossing',
    par: 3,
    outlines: [
      [
        { x: 105, y: 290 },
        { x: 105, y: 470 },
        { x: 575, y: 470 },
        { x: 640, y: 405 },
        { x: 640, y: 285 },
        { x: 855, y: 285 },
        { x: 855, y: 95 },
        { x: 405, y: 95 },
        { x: 340, y: 160 },
        { x: 340, y: 290 },
      ],
    ],
    walls: [
      { ax: 575, ay: 470, bx: 640, by: 405, kind: 'angled' },
      { ax: 405, ay: 95, bx: 340, by: 160, kind: 'angled' },
    ],
    bumpers: [{ id: 'h4-b1', x: 495, y: 290, rx: 24, ry: 24, restitution: 1.08 }],
    sandTraps: [
      {
        points: [
          { x: 295, y: 385 },
          { x: 515, y: 385 },
          { x: 485, y: 455 },
          { x: 320, y: 455 },
        ],
      },
      {
        points: [
          { x: 455, y: 110 },
          { x: 660, y: 110 },
          { x: 635, y: 175 },
          { x: 475, y: 175 },
        ],
      },
    ],
    boostPads: [],
    portals: [],
    start: { x: 180, y: 380 },
    cup: { x: 785, y: 190 },
  },

  // Hole 5 — Turbo Alley (Par 4)
  {
    id: 5,
    name: 'Turbo Alley',
    par: 4,
    outlines: [
      [
        { x: 120, y: 95 },
        { x: 780, y: 95 },
        { x: 845, y: 160 },
        { x: 845, y: 400 },
        { x: 780, y: 465 },
        { x: 120, y: 465 },
        { x: 120, y: 315 },
        { x: 660, y: 315 },
        { x: 660, y: 245 },
        { x: 120, y: 245 },
      ],
    ],
    walls: [
      { ax: 780, ay: 95, bx: 845, by: 160, kind: 'angled' },
      { ax: 845, ay: 400, bx: 780, by: 465, kind: 'angled' },
    ],
    bumpers: [{ id: 'h5-b1', x: 460, y: 390, rx: 24, ry: 24, restitution: 1.1 }],
    sandTraps: [
      {
        points: [
          { x: 530, y: 108 },
          { x: 645, y: 108 },
          { x: 645, y: 232 },
          { x: 530, y: 232 },
        ],
      },
    ],
    boostPads: [
      {
        x: 385,
        y: 170,
        width: 155,
        height: 54,
        dirX: 1,
        dirY: 0,
        force: 1150,
      },
      {
        x: 755,
        y: 280,
        width: 110,
        height: 52,
        dirX: 0,
        dirY: 1,
        force: 920,
      },
    ],
    portals: [],
    start: { x: 195, y: 170 },
    cup: { x: 205, y: 390 },
  },

  // Hole 6 — Warp Gate (Par 3)
  {
    id: 6,
    name: 'Warp Gate',
    par: 3,
    outlines: [
      // Left island chamber
      [
        { x: 105, y: 150 },
        { x: 155, y: 100 },
        { x: 425, y: 100 },
        { x: 455, y: 130 },
        { x: 455, y: 430 },
        { x: 425, y: 460 },
        { x: 155, y: 460 },
        { x: 105, y: 410 },
      ],
      // Right island chamber
      [
        { x: 505, y: 130 },
        { x: 535, y: 100 },
        { x: 805, y: 100 },
        { x: 855, y: 150 },
        { x: 855, y: 410 },
        { x: 805, y: 460 },
        { x: 535, y: 460 },
        { x: 505, y: 430 },
      ],
    ],
    walls: [
      { ax: 805, ay: 100, bx: 855, by: 150, kind: 'angled' },
      { ax: 855, ay: 410, bx: 805, by: 460, kind: 'angled' },
    ],
    bumpers: [{ id: 'h6-b1', x: 685, y: 280, rx: 30, ry: 30, restitution: 1.12 }],
    sandTraps: [],
    boostPads: [],
    portals: [
      {
        id: 'h6-p1',
        a: { x: 375, y: 280 },
        b: { x: 575, y: 280 },
        radius: 21,
        colorIndex: 1,
      },
    ],
    start: { x: 195, y: 280 },
    cup: { x: 785, y: 280 },
  },

  // Hole 7 — Split Choice (Par 2)
  {
    id: 7,
    name: 'Split Choice',
    par: 2,
    outlines: [
      [
        { x: 100, y: 185 },
        { x: 185, y: 95 },
        { x: 775, y: 95 },
        { x: 860, y: 185 },
        { x: 860, y: 375 },
        { x: 775, y: 465 },
        { x: 185, y: 465 },
        { x: 100, y: 375 },
      ],
    ],
    obstacles: [
      // Central chamfered divider pillar creating upper boost lane & lower portal/sand lane
      [
        { x: 318, y: 225 },
        { x: 632, y: 225 },
        { x: 650, y: 243 },
        { x: 650, y: 317 },
        { x: 632, y: 335 },
        { x: 318, y: 335 },
        { x: 300, y: 317 },
        { x: 300, y: 243 },
      ],
    ],
    walls: [
      // Angled corner deflectors
      { ax: 775, ay: 95, bx: 860, by: 185, kind: 'angled' },
      { ax: 860, ay: 375, bx: 775, by: 465, kind: 'angled' },
    ],
    bumpers: [{ id: 'h7-b1', x: 715, y: 280, rx: 22, ry: 22, restitution: 1.1 }],
    sandTraps: [
      {
        points: [
          { x: 400, y: 350 },
          { x: 585, y: 350 },
          { x: 560, y: 452 },
          { x: 425, y: 452 },
        ],
      },
    ],
    boostPads: [
      {
        x: 475,
        y: 160,
        width: 175,
        height: 48,
        dirX: 1,
        dirY: 0,
        force: 1080,
      },
    ],
    portals: [
      {
        id: 'h7-p1',
        a: { x: 315, y: 405 },
        b: { x: 750, y: 380 },
        radius: 19,
        colorIndex: 5,
      },
    ],
    start: { x: 180, y: 280 },
    cup: { x: 790, y: 280 },
  },

  // Hole 8 — Prism Relay (Par 3)
  {
    id: 8,
    name: 'Prism Relay',
    par: 3,
    outlines: [
      [
        { x: 100, y: 325 },
        { x: 100, y: 475 },
        { x: 430, y: 475 },
        { x: 430, y: 365 },
        { x: 550, y: 365 },
        { x: 550, y: 475 },
        { x: 795, y: 475 },
        { x: 860, y: 410 },
        { x: 860, y: 90 },
        { x: 530, y: 90 },
        { x: 530, y: 205 },
        { x: 410, y: 205 },
        { x: 410, y: 90 },
        { x: 165, y: 90 },
        { x: 100, y: 155 },
        { x: 100, y: 255 },
        { x: 345, y: 255 },
        { x: 345, y: 325 },
      ],
    ],
    walls: [
      // Angled bounce walls inside corners
      { ax: 795, ay: 475, bx: 860, by: 410, kind: 'angled' },
      { ax: 100, ay: 155, bx: 165, by: 90, kind: 'angled' },
      // Mid barrier guiding the center gallery
      { ax: 625, ay: 215, bx: 625, by: 345, kind: 'wall' },
    ],
    bumpers: [
      { id: 'h8-b1', x: 485, y: 285, rx: 23, ry: 23, restitution: 1.12 },
      { id: 'h8-b2', x: 745, y: 280, rx: 24, ry: 24, restitution: 1.12 },
    ],
    sandTraps: [
      {
        points: [
          { x: 645, y: 385 },
          { x: 785, y: 385 },
          { x: 760, y: 460 },
          { x: 665, y: 460 },
        ],
      },
    ],
    boostPads: [],
    portals: [
      {
        id: 'h8-p1',
        a: { x: 375, y: 425 },
        b: { x: 200, y: 170 },
        radius: 19,
        colorIndex: 1,
      },
      {
        id: 'h8-p2',
        a: { x: 350, y: 145 },
        b: { x: 785, y: 360 },
        radius: 19,
        colorIndex: 5,
      },
    ],
    start: { x: 165, y: 405 },
    cup: { x: 760, y: 155 },
  },

  // Hole 9 — Grand Citadel (Par 3)
  {
    id: 9,
    name: 'Grand Citadel',
    par: 3,
    outlines: [
      [
        { x: 95, y: 330 },
        { x: 95, y: 455 },
        { x: 140, y: 495 },
        { x: 820, y: 495 },
        { x: 865, y: 450 },
        { x: 865, y: 120 },
        { x: 820, y: 75 },
        { x: 140, y: 75 },
        { x: 95, y: 120 },
        { x: 95, y: 265 },
        { x: 260, y: 265 },
        { x: 260, y: 330 },
      ],
    ],
    walls: [
      // Outer corner angled deflectors
      { ax: 820, ay: 495, bx: 865, by: 450, kind: 'angled' },
      { ax: 865, ay: 120, bx: 820, by: 75, kind: 'angled' },
      { ax: 140, ay: 75, bx: 95, by: 120, kind: 'angled' },
      // Sanctuary walls around the upper-right cup with an open entrance from the left & bottom
      { ax: 635, ay: 75, bx: 635, by: 195, kind: 'wall' },
      { ax: 635, ay: 260, bx: 755, by: 260, kind: 'wall' },
      // Lower divider separating tee runway from mid-courtyard
      { ax: 320, ay: 345, bx: 520, by: 345, kind: 'wall' },
    ],
    bumpers: [
      { id: 'h9-b1', x: 430, y: 205, rx: 26, ry: 26, restitution: 1.14 },
      { id: 'h9-b2', x: 575, y: 350, rx: 24, ry: 24, restitution: 1.14 },
    ],
    sandTraps: [
      {
        points: [
          { x: 350, y: 90 },
          { x: 540, y: 90 },
          { x: 515, y: 150 },
          { x: 375, y: 150 },
        ],
      },
      {
        points: [
          { x: 645, y: 410 },
          { x: 785, y: 410 },
          { x: 765, y: 480 },
          { x: 665, y: 480 },
        ],
      },
    ],
    boostPads: [
      {
        x: 385,
        y: 420,
        width: 155,
        height: 50,
        dirX: 1,
        dirY: 0,
        force: 1050,
      },
    ],
    portals: [
      {
        id: 'h9-p1',
        a: { x: 185, y: 165 },
        b: { x: 790, y: 330 },
        radius: 20,
        colorIndex: 1,
      },
    ],
    start: { x: 165, y: 420 },
    cup: { x: 775, y: 160 },
  },
];

export const TOTAL_PAR = HOLES.reduce((sum, h) => sum + h.par, 0);
