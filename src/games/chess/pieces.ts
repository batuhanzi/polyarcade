import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK } from './rules';
import { t } from './tr';

export const PIECE_NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'] as const;

const BASE = '<polygon points="10,39.5 10,35.5 13,32 32,32 35,35.5 35,39.5"/>';
const STEM = '<polygon points="19,23 26,23 30.5,32 14.5,32"/>';

/** Classic silhouettes cut with straight edges; coloured by CSS through .ch-piece */
const SHAPES: Record<number, string> = {
  [PAWN]: `${STEM}<polygon points="15.5,20.5 29.5,20.5 27,23.5 18,23.5"/>
    <polygon points="20,7.5 25,7.5 28.5,11 28.5,16 25,20 20,20 16.5,16 16.5,11"/>${BASE}`,
  [KNIGHT]: `<polygon points="14,32 15.5,26 22,19.5 15.5,20.5 11.5,24 8,20.5 9.5,15.5 16,9.5 17,4.5 21.5,8 28.5,10.5 33.5,18 34,32"/>
    <polygon class="ch-detail-fill" points="16.5,12.5 19.5,12.5 18,15"/>
    <polyline class="ch-detail" points="26,13.5 29.5,19 30,28"/>${BASE}`,
  [BISHOP]: `${STEM}<polygon points="15.5,20.5 29.5,20.5 27,23.5 18,23.5"/>
    <polygon points="22.5,6 29,13 29,17 26.5,20.5 18.5,20.5 16,17 16,13"/>
    <polygon points="22.5,1.8 24.7,4 22.5,6.2 20.3,4"/>
    <polyline class="ch-detail" points="26.2,10.5 22,15.5"/>${BASE}`,
  [ROOK]: `<polygon points="16,18 29,18 31,32 14,32"/>
    <polygon points="11,7 16.5,7 16.5,10.5 20,10.5 20,7 25,7 25,10.5 28.5,10.5 28.5,7 34,7 34,14.5 30,18 15,18 11,14.5"/>${BASE}`,
  [QUEEN]: `<polygon points="7,12 14.5,20.5 14.5,8 20,18 22.5,6 25,18 30.5,8 30.5,20.5 38,12 32,32 13,32"/>
    <polygon points="22.5,2 24.8,4.3 22.5,6.6 20.2,4.3"/>
    <polyline class="ch-detail" points="14.5,27.5 30.5,27.5"/>${BASE}`,
  [KING]: `<polygon points="20.7,2.5 24.3,2.5 24.3,5.7 27.5,5.7 27.5,9 24.3,9 24.3,14 20.7,14 20.7,9 17.5,9 17.5,5.7 20.7,5.7"/>
    <polygon points="8,17 14,12.5 19.5,13.5 22.5,17.5 25.5,13.5 31,12.5 37,17 32,32 13,32"/>
    <polyline class="ch-detail" points="14.5,27.5 30.5,27.5"/>${BASE}`,
};

export function pieceSvg(piece: number): string {
  const side = piece > 0 ? 'is-white' : 'is-black';
  return `<svg class="ch-piece-svg ${side}" viewBox="0 0 45 45" aria-hidden="true">${SHAPES[Math.abs(piece)]}</svg>`;
}

export function pieceName(piece: number): string {
  const name = PIECE_NAMES[Math.abs(piece)];
  return name ? t(piece > 0 ? 'white {piece}' : 'black {piece}', { piece: t(name) }) : '';
}
