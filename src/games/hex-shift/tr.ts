import { createText } from '../../core/i18n';

/** Turkish texts of this game */
export const t = createText({
  Max: 'En Büyük',
  Moves: 'Hamle',
  Undo: 'Geri Al',
  'Swipe or tap an arrow to slide · Merge to 2048': 'Kaydır ya da bir oka dokun · 2048’e ulaş',
  'Slide with Q W E / A S D, drag, or click outer chevrons · Merge to 2048':
    'Q W E / A S D, sürükleme ya da kenardaki oklarla kaydır · 2048’e ulaş',
  'Max {n}': 'En büyük {n}',
  '2048 Reached': '2048’e Ulaştın',
  'Hex Shift Mastery': 'Hex Shift Ustası',
  'You forged the {n} hex tile! Keep pushing into Endless mode or start a fresh honeycomb.':
    '{n} taşını yaptın! Sonsuz modda devam et ya da yeni bir petekle başla.',
  Score: 'Puan',
  'Max Tile': 'En Büyük Taş',
  'Continue Endless': 'Devam Et',
  'New Game': 'Yeni Oyun',
  'Start a new game?': 'Yeni oyun başlasın mı?',
  'Your current game ({score} points, {n} move) will be lost.':
    'Şu anki oyunun ({score} puan, {n} hamle) silinecek.',
  'Your current game ({score} points, {n} moves) will be lost.':
    'Şu anki oyunun ({score} puan, {n} hamle) silinecek.',
  'Keep Playing': 'Oynamaya Devam Et',
  'New Personal Best': 'Yeni Rekor',
  'Undo Last Move': 'Son Hamleyi Geri Al',
  'No Moves Left': 'Hamle Kalmadı',
  'The honeycomb is locked. Review your final run, undo the last slide, or deal a fresh grid.':
    'Petek kilitlendi. Son hamleyi geri al ya da yeni bir oyuna başla.',
  'Play Again': 'Tekrar Oyna',
});

export type Text = Parameters<typeof t>[0];
