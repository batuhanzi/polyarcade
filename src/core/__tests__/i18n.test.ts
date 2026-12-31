import { afterEach, describe, expect, it } from 'vitest';
import { createText, foldText, formatInteger, getLang, setLang } from '../i18n';
import { formatBestWithUnit, formatGameScore, GAMES, getGameById, localizeGame } from '../registry';
import { GAMES_TR } from '../registry-tr';

afterEach(() => setLang('en'));

describe('Languages', () => {
  it('translates, fills in values and switches at once', () => {
    const t = createText({ 'Hello {name}': 'Merhaba {name}', Bye: 'Hoşça kal' });
    expect(getLang()).toBe('en');
    expect(t('Hello {name}', { name: 'Ada' })).toBe('Hello Ada');
    setLang('tr');
    expect(t('Hello {name}', { name: 'Ada' })).toBe('Merhaba Ada');
    expect(t('Bye')).toBe('Hoşça kal');
  });

  it('groups thousands the way each language does', () => {
    expect(formatInteger(4321)).toBe('4,321');
    setLang('tr');
    expect(formatInteger(4321)).toBe('4.321');
  });

  it('finds Turkish words typed with or without their letters', () => {
    expect(foldText('SATRANÇ')).toBe('satranc');
    expect(foldText('ışık')).toBe('isik');
    expect(foldText('İKİ')).toBe('iki');
  });
});

describe('Turkish game list', () => {
  it('has every game with the same parts as in English', () => {
    expect(Object.keys(GAMES_TR).sort()).toEqual(GAMES.map((g) => g.id).sort());
    for (const meta of GAMES) {
      const tr = GAMES_TR[meta.id];
      expect(tr.rules?.length, meta.id).toBe(meta.rules?.length);
      expect(tr.controlHints.length, meta.id).toBe(meta.controlHints?.length);
      expect(tr.touchControls, meta.id).not.toMatch(/tıkla|sağ tık|fare|boşluk|enter|klavye/i);
    }
  });

  it('shows titles, scores and bests in Turkish and leaves the English list alone', () => {
    const chess = getGameById('chess')!;
    expect(localizeGame(chess)).toBe(chess);
    setLang('tr');
    expect(localizeGame(chess).title).toBe('Satranç');
    expect(localizeGame(getGameById('orbit-swarm')!).title).toBe('Orbit Swarm');
    expect(chess.title).toBe('Chess');
    expect(formatGameScore(chess, 3)).toBe('Seviye 3');
    expect(formatBestWithUnit(getGameById('vector-putt')!, 24)).toBe('24 vuruş');
    expect(formatGameScore(getGameById('gravity-flip')!, 41.25)).toBe('41,3 sn');
  });
});
