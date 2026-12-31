import { Lot } from './layout';
import type { VehicleKind } from './physics';
import type { Group, Level } from './sim';
import { TARGET_SECONDS } from './targets';
import type { Text } from './tr';

export interface LevelDef extends Level {
  readonly name: Text;
  /** Seconds to beat for the third star */
  readonly target: number;
  /** Shown while a new thing appears for the first time */
  readonly hint?: Text;
}

type Draw = (lot: Lot) => Lot;
type Start = readonly [x: number, y: number, deg: number];

const LEVEL_DEFS: LevelDef[] = [];

const add =
  (group: Group) =>
  (name: Text, w: number, h: number, vehicle: VehicleKind, start: Start, draw: Draw, hint?: Text): void => {
    const lot = draw(new Lot(group, LEVEL_DEFS.length + 1));
    LEVEL_DEFS.push({
      ...lot.finish(w, h, vehicle, start),
      name,
      hint,
      target: TARGET_SECONDS[LEVEL_DEFS.length],
    });
  };

const easy = add('easy');
const medium = add('medium');
const hard = add('hard');

const VAN = { w: 3.1, len: 7 };
const VAN_HARD = { w: 2.8, len: 6.7 };
const SMALL = { w: 2.4, len: 4 };

// ============================================================================
// Easy: wide spaces, one new thing at a time
// ============================================================================

easy('First Space', 24, 14.5, 'car', [4, 10, 0], (l) => l.row(24, 5.5, 90, 0, 'xTx').planter(0, 0, 14, 4),
  'Drive into the marked space and stop.');

easy('Turn In', 26, 15, 'car', [4, 11, 0], (l) => l.row(4, 0, 0, 270, 'x.xxTx').planter(23, 0, 3, 5));

easy('Other Side', 28, 18, 'car', [24, 9, 180], (l) =>
  l.row(2, 0, 0, 270, 'xx.xxsx').row(2, 18, 0, 90, 'xxTxx.x'));

easy('Round the Corner', 29, 20, 'car', [4, 16.5, 270], (l) =>
  l.planter(8, 8, 9, 12).row(29, 6.5, 90, 0, 'x.Tx').row(9, 0, 0, 270, '...', { len: 2 }));

easy('At an Angle', 30, 16, 'car', [4, 11.5, 0], (l) =>
  l.row(6, 0, 0, 300, 'xx.xTx').planter(0, 14.6, 30, 1.4), 'These spaces are at an angle: turn a little later.');

easy('Little Car', 24, 16, 'small', [4, 13, 0], (l) =>
  l.row(5, 0, 0, 270, 'xsxTsx', { w: 2.8 }).planter(8, 8.4, 7, 2.6).row(24, 7, 90, 0, 's.', { len: 4.6 }),
  'The small car is shorter and turns in less room.');

easy('Slalom', 42, 14, 'car', [3.5, 6, 0], (l) =>
  l.row(42, 4.5, 90, 0, 'oTo')
    .cones([10, 0.8], [10, 2.4], [10, 4], [10, 5.6], [10, 7.2], [19, 13.2], [19, 11.6], [19, 10], [19, 8.4], [19, 6.8], [28, 0.8], [28, 2.4], [28, 4], [28, 5.6], [28, 7.2]),
  'Cones count as a hit too.');

easy('Behind the Wall', 30, 20, 'car', [4, 16, 0], (l) =>
  l.wall(0, 11.5, 20, 11.5).row(3, 0, 0, 270, 'xTxx.x').planter(26, 0, 4, 4));

easy('Reverse In', 26, 16, 'car', [13, 10, 90], (l) =>
  l.row(5.5, 0, 0, 270, 'xxBxx').planter(0, 0, 4, 16).planter(22, 0, 4, 16),
  'The arrow shows where the front must point. Reverse in here.');

easy('Full House', 32, 24, 'car', [4, 20.6, 0], (l) =>
  l.row(4, 0, 0, 270, 'xxsxxxx').row(4, 17.8, 0, 90, 'xvxsxTx', { len: 5.5 }).planter(4, 17.9, 21, 0.6).planter(29.6, 0, 2.4, 12));

easy('Side Street', 36, 12, 'car', [4, 5, 0], (l) =>
  l.kerb(1, 10.4, 0, 'xxTx', { len: 8.6 }).planter(0, 0, 36, 2.4),
  'Parallel parking: drive past the space, then reverse in at an angle.');

easy('Barrier', 32, 15, 'car', [4, 10.5, 0], (l) =>
  l.wall(13, 0, 13, 7).wall(13, 14, 13, 15).gate(13, 14, 13, 7, 6, 4, 0).row(16.5, 0, 0, 270, 'x.xTx'),
  'The barrier opens and closes. Wait for green.');

easy('Pillars', 32, 21, 'car', [4, 10.5, 0], (l) =>
  l.row(4, 0, 0, 270, 'xx.xxx.x').row(4, 21, 0, 90, 'x.xxxTxx')
    .pillars([10, 6.6], [16, 6.6], [22, 6.6], [10, 14.4], [16, 14.4], [22, 14.4]));

easy('U-Turn', 32, 23, 'car', [4, 4, 0], (l) =>
  l.planter(0, 8, 22, 3).row(3, 23, 0, 90, 'xTxxsx').row(9, 0, 0, 270, '    ooo', { len: 2 }));

easy('Back Out', 30, 18, 'car', [10.5, 2.9, 270], (l) =>
  l.row(3, 0, 0, 270, 'xx.xxsx').row(6, 18, 0, 90, 'x.xxTxx'),
  'Look where the front swings when you reverse out.');

easy('Back to the Fence', 32, 17, 'car', [4, 9, 0], (l) =>
  l.row(4, 17, 0, 90, 'xx.xxBxx').planter(0, 0, 32, 3));

easy('Roundabout', 34, 26, 'car', [4, 13, 0], (l) =>
  l.island(16, 13, 4.6).row(34, 7, 90, 0, 'xxTx').row(7, 0, 0, 270, 'x.xxsx', { len: 5 }).row(7, 26, 0, 90, 'xx.xxx', { len: 5 }));

easy('Slanted Street', 36, 21, 'car', [32, 10.5, 180], (l) =>
  l.row(8, 0, 0, 240, 'xxFx.x').row(4, 21, 0, 120, 'x.xxxx').planter(0, 0, 3, 6));

easy('Two Barriers', 38, 18, 'car', [4, 13.5, 0], (l) =>
  l.wall(12, 0, 12, 10).gate(12, 17.4, 12, 10, 6, 4, 0).wall(12, 17.4, 12, 18)
    .wall(24, 8, 24, 18).gate(24, 0.6, 24, 8, 6, 4, 4).wall(24, 0, 24, 0.6).row(38, 5, 90, 0, 'xxTx'));

easy('Market Day', 40, 25, 'car', [4, 21, 0], (l) =>
  l.building(0, 0, 9, 15).row(12, 0, 0, 270, 'xsx.xxxx').row(12, 16.8, 0, 90, 'xxBxsx').planter(12, 16.9, 18, 1).row(40, 9, 90, 0, 'x.xx')
    .cones([33, 22], [33, 23.5]));

// ============================================================================
// Medium: reverse and parallel parking, traffic, people, the van and ice
// ============================================================================

medium('Kerbside', 36, 11.5, 'car', [4, 5.6, 0], (l) =>
  l.kerb(3, 10, 0, 'xxFxx', { len: 6.6 }).planter(0, 0, 36, 2.6),
  'Two hits end the try now. Stop beside the car in front, then reverse in.');

medium('Reverse Row', 32, 17, 'car', [28, 8, 180], (l) =>
  l.row(3, 0, 0, 270, 'xxBxxxxxx').row(3, 17, 0, 90, 'xxx.xsxxx'));

medium('Delivery Van', 34, 20, 'van', [5, 10.5, 0], (l) =>
  l.row(6, 0, 0, 270, 'vxTvx', VAN).row(5, 20, 0, 90, 'xxx.xxxx').planter(30, 0, 4, 5),
  'The van is long: it needs a wider turn and its tail swings out.');

medium('Narrow Lane', 34, 20, 'car', [3, 17, 270], (l) =>
  l.building(6, 5.5, 18, 14.5).row(34, 6, 90, 0, 'xxTxx').wall(0, 0.2, 24, 0.2));

medium('First Crossing', 34, 24, 'car', [6, 21, 270], (l) =>
  l.traffic('x.x', -4, 13.2, 38, 13.2, 5).planter(10, 17, 24, 7).planter(0, 17, 2.6, 7).row(8, 0, 0, 270, 'xx.xxTxx'),
  'Cars need room to stop. Wait for a gap in the traffic.');

medium('Zebra Crossing', 36, 17, 'car', [4, 9.5, 0], (l) =>
  l.building(0, 0, 14, 5.5).building(0, 14, 14, 3).walker(16, 3, 16, 16, 1.4, 0.2).walker(17.8, 16, 17.8, 3, 1.2, 0.6).row(20, 0, 0, 270, 'xxxTx').row(20, 17, 0, 90, 'xx.x'),
  'Never hit a person: that ends the try at once.');

medium('Cold Morning', 36, 16, 'car', [4, 11, 0], (l) =>
  l.icy(11, 7, 11, 8).row(7, 0, 0, 270, 'xxx.xxxTx').planter(0, 14.8, 36, 1.2),
  'Ice: the car slides on and brakes slowly. Take it gently.');

medium('Van at the Kerb', 42, 13, 'van', [5, 6, 0], (l) =>
  l.kerb(3, 11.4, 0, 'xvFx', { len: 9, w: 2.8 }).planter(0, 0, 42, 2.4));

medium('Slanted Reverse', 36, 18, 'car', [4, 9.5, 0], (l) =>
  l.row(6, 0, 0, 240, 'xxxBxxx').row(3, 18, 0, 60, 'xx.xxxsx', { len: 5 }));

medium('Barrier Run', 42, 15, 'car', [4, 9.5, 0], (l) =>
  l.wall(11, 0, 11, 6).wall(11, 13, 11, 15).gate(11, 13, 11, 6, 4, 4, 0)
    .wall(20, 0, 20, 6).wall(20, 13, 20, 15).gate(20, 13, 20, 6, 4, 4, 4)
    .wall(29, 0, 29, 6).wall(29, 13, 29, 15).gate(29, 13, 29, 6, 4, 4, 0)
    .row(42, 5.4, 90, 0, 'xFx'));

medium('School Street', 40, 14, 'car', [4, 6.5, 0], (l) =>
  l.kerb(6, 12.4, 0, 'x xFx', { len: 6.6 }).building(0, 0, 40, 2.6).walker(15.5, 3.2, 15.5, 13, 1.2, 0).walker(17.2, 3.2, 17.2, 13, 1.5, 0.5));

medium('Pillar Garage', 36, 24, 'car', [4, 20.5, 0], (l) =>
  l.wall(0, 17, 27, 17).row(4.5, 0, 0, 270, 'xx.xxxxxxx').row(4.5, 16.8, 0, 90, 'xxBxxxx')
    .pillars([9.9, 5.8], [15.3, 5.8], [20.7, 5.8], [26, 5.8], [23.8, 11]));

medium('Main Road', 38, 25, 'car', [32, 22, 270], (l) =>
  l.traffic('x.xv.', -5, 15.5, 43, 15.5, 5).traffic('x.x..', 43, 12, -5, 12, 5.5, 0.3)
    .planter(0, 18.6, 29, 6.4).planter(35, 18.6, 3, 6.4).row(3, 0, 0, 270, 'xxTxxx.xxxx'));

medium('Loading Bay', 34, 20, 'van', [5, 15, 0], (l) =>
  l.building(0, 0, 8, 10).building(23.6, 0, 10.4, 10).row(8.1, 0, 0, 270, 'vvBvv', { w: 3.1, len: 7.4 }).planter(0, 18.6, 34, 1.4));

medium('Frozen Corner', 34, 22, 'car', [4, 18, 0], (l) =>
  l.building(0, 0, 19, 13.5).icy(20, 13, 12, 8).row(34, 1.5, 90, 0, 'xxTx').row(19.2, 1, 90, 180, 'xxx', { len: 5 }));

medium('Small Gap', 32, 11, 'small', [4, 5.4, 0], (l) =>
  l.kerb(4, 9.7, 0, 'sxFsx', { len: 4.9, w: 2.2 }).planter(0, 0, 32, 2.6));

medium('Zigzag', 38, 26, 'car', [4, 3.6, 0], (l) =>
  l.wall(0, 7, 30, 7).wall(9, 14.5, 38, 14.5).row(38, 0.8, 90, 0, 's', SMALL).row(12, 26, 0, 90, 'xxxxxBxx', { len: 5.2 }).cones([18, 10.8], [27, 9]));

medium('Rush Hour', 40, 24, 'car', [4, 21, 0], (l) =>
  l.planter(0, 14.5, 12, 3.2).traffic('x.xx.', 14.6, 28, 14.6, -4, 4.5).traffic('xx..x', 18, -4, 18, 28, 4.5, 0.15)
    .row(24, 0, 0, 270, 'xxxxx').row(24, 24, 0, 90, 'xxx.x').row(40, 9, 90, 0, 'xFx'));

medium('Hotel Garage', 38, 25, 'car', [3.4, 21, 270], (l) =>
  l.gate(0.4, 15, 6.4, 15, 4, 4, 2).wall(6.4, 15, 12, 15).building(12, 9.5, 14, 15.5).row(7, 0, 0, 270, 'xxx.xxxxxx', { len: 5 })
    .walker(9, 5.4, 9, 14.2, 1.1, 0.3).row(38, 7.5, 90, 0, 'xxxBxx'));

medium('Shopping Centre', 44, 26, 'van', [5, 22, 0], (l) =>
  l.row(0, 1, 90, 180, 'xxxx').building(10, 6, 14, 10).traffic('x.v.', 28.5, 30, 28.5, -5, 4.5)
    .walker(12, 17, 12, 25, 1.2, 0.4).row(44, 2, 90, 0, 'xvBv', { w: 3.1, len: 7.2 }).row(44, 15, 90, 0, 'x.xx').icy(17, 17, 7, 8).cones([24.5, 6.5], [24.5, 15.5]));

// ============================================================================
// Hard: one hit ends the try
// ============================================================================

hard('No Mistakes', 34, 16, 'car', [4, 8, 0], (l) =>
  l.row(4, 0, 0, 270, 'xxxxxxxBxx').row(4, 16, 0, 90, 'xxsxxvxxxx'), 'One hit ends the try now.');

hard('On the Hook', 44, 16, 'trailer', [9, 11.5, 0], (l) =>
  l.row(44, 1.5, 90, 0, 'xTx', { w: 3.2, len: 11 }).planter(0, 0, 24, 6.5).planter(33, 11.4, 11, 4.6),
  'The trailer cuts the corner: turn wide.');

hard('Black Ice', 38, 18, 'car', [4, 9, 0], (l) =>
  l.icy(10, 5.6, 18, 7).row(4, 0, 0, 270, 'xxxxxxxxxTxx').row(4, 18, 0, 90, 'xxxxsxxx.xxx'));

hard('Tight Kerb', 34, 10.6, 'car', [4, 5.2, 0], (l) =>
  l.kerb(2, 9.4, 0, 'xxxFx', { len: 6 }).planter(0, 0, 34, 2.6));

hard('Van Maze', 48, 26, 'van', [5, 22, 0], (l) =>
  l.building(0, 0, 10, 18).wall(19, 8, 19, 26).wall(28.5, 0, 28.5, 18).planter(28.7, 0, 5, 5).row(48, 1, 90, 0, 'xvFxxx', VAN_HARD));

hard('Trailer Turn', 44, 26, 'trailer', [5, 18, 270], (l) =>
  l.planter(9.5, 9, 18, 8).row(29, 26, 0, 90, 'xvFx', { w: 3.1, len: 10.4 }).row(9.5, 26, 0, 90, 'xxxxxxx').row(12, 0, 0, 270, 'ooo   oo', { len: 1.6 }));

hard('Gap in the Traffic', 42, 26, 'car', [21, 23, 270], (l) =>
  l.traffic('xx.xv.', -5, 17.6, 47, 17.6, 6).traffic('x.xx.x', 47, 14, -5, 14, 6.5, 0.1).traffic('xv.x', -5, 10.4, 47, 10.4, 5.5, 0.4)
    .planter(0, 20.6, 18.4, 5.4).planter(23.6, 20.6, 18.4, 5.4).row(6, 0, 0, 270, 'xxxxxFxxxxxx'));

hard('Frozen Garage', 36, 22, 'car', [4, 11, 0], (l) =>
  l.icy(8, 6, 22, 10).row(4, 0, 0, 270, 'xxxx.xxxxxxx').row(4, 22, 0, 90, 'xxxxxxxxBxx').pillars([11.5, 7.4], [19, 7.4], [26.5, 7.4], [11.5, 14.6], [19, 14.6], [26.5, 14.6]));

hard('Quick Barriers', 44, 24, 'car', [4, 20, 0], (l) =>
  l.wall(0, 16, 12, 16).wall(12, 0, 12, 16).gate(12, 23.6, 12, 16, 2.4, 3.6, 0).wall(22, 8, 22, 24).gate(22, 0.4, 22, 8, 2.4, 3.6, 3)
    .wall(32, 0, 32, 16).gate(32, 23.6, 32, 16, 2.4, 3.6, 1).row(44, 3, 90, 0, 'xxBxxx'));

hard('Trailer Backwards', 38, 16, 'trailer', [23, 7.4, 0], (l) =>
  l.row(0, 3.8, 90, 180, 'vBv', { w: 3.2, len: 10.8 }).planter(11, 0, 27, 3.4).planter(11, 14, 27, 2),
  'In reverse the trailer goes the other way. Steer in small taps.');

hard('Sardines', 28, 13.4, 'small', [4, 6.6, 0], (l) =>
  l.row(3, 0, 0, 270, 'sssssBssss', { w: 2.1, len: 3.8 }).row(3, 13.4, 0, 90, 'sssssssss.', { w: 2.1, len: 3.8 }));

hard('Airport', 46, 28, 'van', [5, 5, 90], (l) =>
  l.building(9, 0, 12, 9).traffic('v.x..', 25, -5, 25, 33, 5).walker(1, 12, 8.4, 12, 1.3).walker(8.4, 13.8, 1, 13.8, 1.1, 0.4).building(9, 13.5, 12, 9)
    .row(30.5, 0, 0, 270, 'xxxx', { w: 2.7 }).row(46, 7, 90, 0, 'vxvBv', VAN_HARD).row(29, 28, 0, 90, 'xxxxx'));

hard('Icy School Run', 42, 13, 'car', [4, 6, 0], (l) =>
  l.building(0, 0, 42, 2.4).icy(8, 2.6, 8, 7).kerb(5, 11.7, 0, 'xx xFx', { len: 6 }).walker(19, 3, 19, 12, 1.4, 0.2).walker(20.8, 12, 20.8, 3, 1.2, 0.7));

hard('Trailer Yard', 46, 27, 'trailer', [8, 23.5, 0], (l) =>
  l.building(0, 0, 14, 19.5).wall(21.5, 9, 21.5, 27).row(30, 0, 0, 270, 'vxoxx', { len: 5 }).planter(30, 13, 5, 14).row(37, 27, 0, 90, ' Fx', { w: 3, len: 10.2 }));

hard('Van in Reverse', 38, 17.5, 'van', [5, 9.4, 0], (l) =>
  l.row(4, 0, 0, 270, 'vxvxvvBvx', VAN_HARD).row(4, 17.5, 0, 90, 'xxxxxx.xxxxx', { len: 4.8 }));

hard('Dead End', 38, 21.5, 'car', [4, 3.7, 0], (l) =>
  l.wall(0, 7.4, 26, 7.4).building(33, 0, 5, 21.5).wall(26, 7.4, 26, 11).planter(0, 7.6, 8, 13.9).row(9, 21.5, 0, 90, 'xxBxxxx').cones([20, 1], [20, 2.2]));

hard('Frozen Barrier', 42, 20, 'car', [4, 10, 0], (l) =>
  l.icy(8, 5, 8, 10).wall(20, 0, 20, 6.2).wall(20, 13.8, 20, 20).gate(20, 13.8, 20, 6.2, 4, 3.5, 4).row(24, 0, 0, 270, 'xxxxxx').row(24, 20, 0, 90, 'xxxxBx').icy(28, 5.6, 8, 8.6));

hard('Trailer to the Dock', 40, 27, 'trailer', [9, 7.5, 0], (l) =>
  l.building(0, 13, 14.5, 14).row(14.8, 27, 0, 90, 'vBv', { w: 3.4, len: 11 }).building(25.2, 14, 14.8, 13).planter(0, 0, 40, 2.4));

hard('City Centre', 46, 28, 'car', [3.5, 24, 270], (l) =>
  l.building(7, 7, 11, 21).walker(0.6, 12, 6.4, 12, 1.2).traffic('x.xv.', 24, 33, 24, -5, 5.5).traffic('xx.x.', 20.6, -5, 20.6, 33, 5, 0.2)
    .row(7, 0, 0, 270, 'oooo', { len: 1.6 }).building(28, 0, 10, 17.5).icy(28, 18, 10, 9.4).kerb(44.6, 3, 90, 'xxFx', { len: 6 }));

hard('Last Space', 48, 28, 'car', [4, 24, 270], (l) =>
  l.wall(8.6, 7.4, 8.6, 28).gate(8.6, 0.4, 8.6, 7.4, 3, 4, 2).wall(17, 0, 17, 20).icy(9, 10, 7.6, 11)
    .traffic('x.x..', 20, 33, 20, -5, 5.5).walker(23, 27.4, 23, 19, 1.3, 0.3)
    .row(25, 0, 0, 270, 'xxxxxxxx').row(25, 16.7, 0, 90, 'xxx.xxxx').row(25, 16.9, 0, 270, 'xxxxBxxx').planter(46, 9, 2, 12));

export const LEVELS: readonly LevelDef[] = LEVEL_DEFS;
