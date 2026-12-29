import { chooseMove } from './ai';

export interface ThinkRequest {
  moves: string[];
  level: number;
}

self.onmessage = (e: MessageEvent<ThinkRequest>) => {
  self.postMessage(chooseMove(e.data.moves, e.data.level));
};
