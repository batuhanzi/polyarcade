import { createText } from '../../core/i18n';

/** Turkish texts of this game */
export const t = createText({
  READY: 'HAZIR',
  'NEW BEST!': 'YENİ REKOR!',
  'Time\'s Up!': 'Süre Doldu!',
  '60-second vector run complete.': '60 saniyelik tur bitti.',
  'Final Score': 'Puan',
  'Best Chain': 'En İyi Zincir',
  'Targets Sliced': 'Kesilen Hedef',
  'Play Again': 'Tekrar Oyna',
  Space: 'Boşluk',
  Press: 'Tekrar oynamak için',
  or: 'ya da',
  'to play again': 'tuşuna bas',
  '×{n} CHAIN': '×{n} ZİNCİR',
  '{n}s': '{n} sn',
  '+{n}s CHAIN!': '+{n} sn ZİNCİR!',
  'Hold and drag to aim — let go to dash': 'Nişan için basılı tutup sürükle, atılmak için bırak',
  'Hold & drag anywhere to aim — release to dash': 'Nişan için basılı tutup sürükle, atılmak için bırak',
});

export type Text = Parameters<typeof t>[0];
