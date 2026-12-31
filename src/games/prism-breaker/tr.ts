import { createText } from '../../core/i18n';

/** Turkish texts of this game */
export const t = createText({
  'Wave {n}': 'Dalga {n}',
  'WAVE {n}': 'DALGA {n}',
  'NEW BEST!': 'YENİ REKOR!',
  'Prism Shattered': 'Top Kalmadı',
  Score: 'Puan',
  Wave: 'Dalga',
  'Best Combo': 'En İyi Kombo',
  'Play Again': 'Tekrar Oyna',
  'Press {space} or {enter} to retry': 'Tekrar için {space} ya da {enter}',
  Space: 'Boşluk',
  '×{n} COMBO ({hits})': '×{n} KOMBO ({hits})',
  'Reached Wave {n} ({name}) · {count} prisms shattered':
    '{n}. dalgaya ulaştın ({name}) · {count} prizma kırdın',
  '{n} LIFE LEFT': '{n} CAN KALDI',
  '{n} LIVES LEFT': '{n} CAN KALDI',
  'LAST PRISM LOST': 'SON TOP DA GİTTİ',
  'Touch above the paddle to aim, let go to launch': 'Nişan için raketin üstüne dokun, fırlatmak için bırak',
  'Slide the paddle to move it': 'Raketi kaydırarak hareket ettir',
  'Move Mouse or A / D to steer · Drag to aim · Click or Space to launch':
    'Fare ya da A / D ile yönlendir · Nişan için sürükle · Fırlatmak için tıkla ya da Boşluk',
  'Multi-ball': 'Çoklu top',
  'Wide paddle': 'Geniş raket',
  Piercing: 'Delici',
  Laser: 'Lazer',
  'Multi-ball: two more balls': 'Çoklu top: iki top daha',
  'Wide paddle: catches more': 'Geniş raket: daha çok top yakalar',
  'Piercing: balls fly through prisms': 'Delici: toplar prizmaların içinden geçer',
  'Laser: tap or hold to fire': 'Lazer: ateş için dokun ya da basılı tut',
  'Laser: click or Space to fire': 'Lazer: ateş için tıkla ya da Boşluk',
  'Prism Arch': 'Prizma Kemeri',
  'Diamond Matrix': 'Elmas Izgara',
  'Twin Pillars': 'İkiz Sütunlar',
  'Hexagonal Core': 'Altıgen Çekirdek',
  'Diagonal Cascades': 'Çapraz Basamaklar',
  'Citadel Vault': 'Kale Kasası',
  'Crossfire X': 'Çapraz Ateş',
  'Grand Kaleidoscope': 'Büyük Kaleydoskop',
  'MULTI-BALL!': 'ÇOKLU TOP!',
  'WIDE PADDLE!': 'GENİŞ RAKET!',
  'PIERCING!': 'DELİCİ!',
  'LASER PULSE!': 'LAZER!',
  'WAVE {n} CLEAR! +{bonus}': '{n}. DALGA BİTTİ! +{bonus}',
});

export type Text = Parameters<typeof t>[0];
