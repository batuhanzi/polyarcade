import { chooseColumn } from './ai';

export interface ThinkRequest {
  moves: number[];
  level: number;
}

self.onmessage = (e: MessageEvent<ThinkRequest>) => {
  self.postMessage(chooseColumn(e.data.moves, e.data.level));
};
