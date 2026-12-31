import { createText } from '../../core/i18n';
import { BOARD_TR } from '../../core/board/tr';

/** Turkish texts; what the Board games share is in core/board/tr.ts */
export const t = createText({
  ...BOARD_TR,
  'Makes plenty of mistakes': 'Bol bol hata yapar',
  'Takes free pieces, misses tactics': 'Boştaki taşı alır, taktikleri kaçırır',
  'Punishes simple blunders': 'Basit hataları cezalandırır',
  'Plans a few moves ahead': 'Birkaç hamle ilerisini görür',
  'Plays its best every move': 'Her hamlede en iyisini oynar',
  'Stalemate: there is no legal move left.': 'Pat: oynanacak geçerli hamle kalmadı.',
  'Neither side has enough pieces left to give checkmate.': 'İki tarafta da mat edecek kadar taş kalmadı.',
  'The same position came up three times.': 'Aynı konum üç kez tekrarlandı.',
  'Fifty moves passed without a capture or a pawn move.': 'Elli hamle boyunca taş alınmadı, piyon oynanmadı.',
  'Chess board': 'Satranç tahtası',
  'Take Back': 'Geri Al',
  Resign: 'Terk Et',
  'You · Practice game': 'Sen · Antrenman',
  'You resigned. The computer wins': 'Terk ettin. Bilgisayar kazandı',
  'Checkmate. You win!': 'Şah mat. Kazandın!',
  'Checkmate. The computer wins': 'Şah mat. Bilgisayar kazandı',
  'You are in check': 'Şah çekildi',
  'Promote pawn': 'Piyonu terfi ettir',
  'Promote your pawn': 'Piyonun terfi ediyor',
  'Checkmate. You beat level {n}, {name}.': 'Şah mat. {n}. seviyeyi ({name}) yendin.',
  'Checkmate by level {n}, {name}.': '{n}. seviye ({name}) seni mat etti.',
  'You resigned against level {n}, {name}.': '{n}. seviyeye ({name}) karşı terk ettin.',
  'This was a practice game, so it does not count.': 'Bu bir antrenman oyunuydu, sayılmaz.',
  'New chess game': 'Yeni satranç oyunu',
  'You can’t return to the game you are playing now.': 'Şu anki oyuna geri dönemezsin.',
  'You can’t return to the game you are playing now. It won’t count in your record.':
    'Şu anki oyuna geri dönemezsin. Karnene de yazılmaz.',
  'Take back your move?': 'Hamleni geri al?',
  'You carry on in a practice game. The result you already have stays.':
    'Antrenman olarak devam edersin. Aldığın sonuç aynı kalır.',
  'This becomes a practice game: it won’t count for your highest level or your record.':
    'Oyun antrenmana döner: en yüksek seviyene ve karnene sayılmaz.',
  'Resign this game?': 'Bu oyunu terk ediyor musun?',
  'The computer wins. This is a practice game, so it does not count.':
    'Bilgisayar kazanır. Antrenman olduğu için sayılmaz.',
  'The computer wins, and it counts as a loss.': 'Bilgisayar kazanır ve yenilgi sayılır.',
  '{n} won': '{n} galibiyet',
  '{n} drawn': '{n} beraberlik',
  '{n} lost': '{n} yenilgi',
  'white {piece}': 'beyaz {piece}',
  'black {piece}': 'siyah {piece}',
  pawn: 'piyon',
  knight: 'at',
  bishop: 'fil',
  rook: 'kale',
  queen: 'vezir',
  king: 'şah',
});

export type Text = Parameters<typeof t>[0];
