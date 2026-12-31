import { createText } from '../../core/i18n';

/** Turkish texts of this game */
export const t = createText({
  'Next shape and evolution guide': 'Sıradaki şekil ve gelişim sırası',
  'Next Shape': 'Sıradaki',
  'Tier {n}': '{n}. Kademe',
  Evolution: 'Gelişim',
  drop: 'bırak',
  'Container Overflow': 'Kap Taştı',
  'Best Shape': 'En Büyük Şekil',
  Merges: 'Birleşme',
  Supernovas: 'Süpernova',
  'Play Again': 'Tekrar Oyna',
  'Press Space or Enter to retry': 'Tekrar için Boşluk ya da Enter',
  '×{n} Chain': '×{n} Zincir',
  'SUPERNOVA! +{n}': 'SÜPERNOVA! +{n}',
  'CHAIN ×{n}!': 'ZİNCİR ×{n}!',
  '{n} s above this line = game over': 'Bu çizginin üstünde {n} sn = oyun biter',
  'Drag to aim  ·  Let go to drop': 'Nişan için sürükle  ·  Bırakmak için parmağını kaldır',
  'Move pointer or A / D to aim  ·  Click or Space to drop':
    'Nişan için fare ya da A / D  ·  Bırakmak için tıkla ya da Boşluk',
  'Match identical jewel polygons to evolve up to the Star': 'Aynı şekilleri birleştir, Yıldıza kadar büyüt',
  'Game over in {n} s': 'Oyun {n} sn içinde bitecek',
  Dot: 'Nokta',
  Triangle: 'Üçgen',
  Square: 'Kare',
  Pentagon: 'Beşgen',
  Hexagon: 'Altıgen',
  Heptagon: 'Yedigen',
  Octagon: 'Sekizgen',
  Star: 'Yıldız',
  '8 Tiers': '8 Kademe',
  '★ + ★ = Supernova +{n}': '★ + ★ = Süpernova +{n}',
  '★ NEW BEST!': '★ YENİ REKOR!',
});

export type Text = Parameters<typeof t>[0];
