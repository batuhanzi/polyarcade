import type { Text } from './tr';

export type PerkId =
  | 'heavy-strike'
  | 'opening-guard'
  | 'blade-swap'
  | 'long-stride'
  | 'spiked-walls'
  | 'toughness'
  | 'core-plating'
  | 'second-thoughts'
  | 'core-repair';

/** How often each upgrade was taken in this run */
export type PerkLevels = Partial<Record<PerkId, number>>;

export interface PerkDef {
  id: PerkId;
  name: Text;
  text: Text;
  /** Times it can be taken */
  max: number;
}

export const PERKS: readonly PerkDef[] = [
  { id: 'heavy-strike', name: 'Heavy Strike', text: "The Striker's push hits for 1 more.", max: 2 },
  { id: 'opening-guard', name: 'Opening Guard', text: 'All Wardens start each wave with a shield.', max: 1 },
  { id: 'blade-swap', name: 'Blade Swap', text: 'An enemy the Shifter swaps with takes 1 damage.', max: 2 },
  { id: 'long-stride', name: 'Long Stride', text: 'All Wardens can move 1 tile further.', max: 1 },
  { id: 'spiked-walls', name: 'Spiked Walls', text: 'Enemies take 1 more damage from every crash.', max: 2 },
  { id: 'toughness', name: 'Toughness', text: 'All Wardens have 1 more health.', max: 2 },
  { id: 'core-plating', name: 'Core Plating', text: 'The core gets 1 more health, now and at most.', max: 2 },
  { id: 'second-thoughts', name: 'Second Thoughts', text: 'One more undo in every wave.', max: 2 },
  { id: 'core-repair', name: 'Core Repair', text: 'Restore 1 lost core health.', max: Infinity },
];

export const perkOf = (id: PerkId): PerkDef => PERKS.find((p) => p.id === id)!;

export const OFFER_COUNT = 3;

/** Up to three different upgrades that would do something for this run */
export function rollPerks(levels: PerkLevels, coreDamaged: boolean, rng: () => number): PerkId[] {
  const open = PERKS.filter(
    (p) => (levels[p.id] ?? 0) < p.max && (p.id !== 'core-repair' || coreDamaged)
  ).map((p) => p.id);
  const offers: PerkId[] = [];
  while (offers.length < OFFER_COUNT && open.length > 0) {
    offers.push(open.splice(Math.floor(rng() * open.length), 1)[0]);
  }
  return offers;
}
