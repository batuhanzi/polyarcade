import { createText } from '../../core/i18n';
import { BOARD_TR } from '../../core/board/tr';

/** Turkish texts; what the Board games share is in core/board/tr.ts */
export const t = createText({
  ...BOARD_TR,
  'Grabs discs and gives corners away': 'Pul toplar, köşeleri kaptırır',
  'Likes corners, thinks one move ahead': 'Köşeleri sever, bir hamle ileri düşünür',
  'Rarely gives a corner away': 'Köşeyi kolay kolay kaptırmaz',
  'Plans ahead and plays a sharp ending': 'İleriyi planlar, oyunu iyi bitirir',
  'Thinks up to 1.5 seconds a move': 'Her hamlede 1,5 saniyeye kadar düşünür',
  'Reversi board': 'Reversi tahtası',
  '{n} discs': '{n} pul',
  'Tap again to place your disc': 'Koymak için yine dokun',
  'Computer has to pass. Go again': 'Bilgisayar pas geçti. Yine sende',
  'No legal move: you pass': 'Geçerli hamlen yok: pas',
  'You beat level {n}, {name}, by {mine} discs to {theirs}.':
    '{n}. seviyeyi ({name}) {mine} – {theirs} yendin.',
  'You and level {n}, {name}, have {mine} discs each.':
    '{n}. seviyeyle ({name}) berabere: ikinizin de {mine} pulu var.',
  'Level {n}, {name}, won by {theirs} discs to {mine}.': '{n}. seviye ({name}) {theirs} – {mine} kazandı.',
  'Neither side could move any more.': 'İki tarafın da hamlesi kalmadı.',
  'New Reversi game': 'Yeni Reversi oyunu',
});

export type Text = Parameters<typeof t>[0];
