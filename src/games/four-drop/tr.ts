import { createText } from '../../core/i18n';
import { BOARD_TR } from '../../core/board/tr';

/** Turkish texts; what the Board games share is in core/board/tr.ts */
export const t = createText({
  ...BOARD_TR,
  'Misses wins and forgets to block': 'Kazanmayı kaçırır, engellemeyi unutur',
  'Takes a win, but can miss a block': 'Kazanır, ama engellemeyi kaçırabilir',
  'Always blocks and sets simple traps': 'Hep engeller, basit tuzaklar kurar',
  'Plans several moves ahead': 'Birkaç hamle ilerisini planlar',
  'Plays its best every move': 'Her hamlede en iyisini oynar',
  'Four Drop board': 'Four Drop tahtası',
  '1st': '1.',
  'goes first': 'ilk oynar',
  yellow: 'sarı',
  purple: 'mor',
  Yellow: 'Sarı',
  Purple: 'Mor',
  'Column {n}, empty': 'Sütun {n}, boş',
  'Column {n}, full. From the bottom: {discs}': 'Sütun {n}, dolu. Alttan başlayarak: {discs}',
  'Column {n}, {height} of {rows}. From the bottom: {discs}':
    'Sütun {n}, {height} / {rows}. Alttan başlayarak: {discs}',
  'Draw: the board is full': 'Berabere: tahta doldu',
  'Four in a row. You win!': 'Dörtlü tamam. Kazandın!',
  'Four in a row. The computer wins': 'Dörtlü tamam. Bilgisayar kazandı',
  'Computer played {n}. Your move': 'Bilgisayar {n} oynadı. Hamle sende',
  'The board is full and nobody has four in a row.': 'Tahta doldu ve kimse dörtlü yapamadı.',
  'Four in a row. You beat level {n}, {name}.': 'Dörtlü tamam. {n}. seviyeyi ({name}) yendin.',
  'Four in a row for level {n}, {name}.': '{n}. seviye ({name}) dörtlü yaptı.',
  'New Four Drop game': 'Yeni Four Drop oyunu',
});

export type Text = Parameters<typeof t>[0];
