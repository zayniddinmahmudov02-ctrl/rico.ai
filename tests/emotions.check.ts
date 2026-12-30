import { describe, expect, it } from 'vitest';
import { EMOTIONS, expressionAt, takeMoodTag } from '../src/face/emotions';
import { scriptSentences } from '../src/features/script2video';

describe('emotsiyalar', () => {
  it('yigirmadan ortiq, nomlari takrorlanmaydi', () => {
    expect(EMOTIONS.length).toBeGreaterThan(20);
    expect(new Set(EMOTIONS.map((e) => e.label)).size).toBe(EMOTIONS.length);
  });

  it('ifoda asta almashadi, klipdan tashqarida xotirjam', () => {
    const moods = [{ at: 1, emotion: 'quvonch' as const }, { at: 3, emotion: 'gamgin' as const }];
    expect(expressionAt(moods, 0.5).smile).toBe(0);
    expect(expressionAt(moods, 2.5).smile).toBeGreaterThan(0.8);
    expect(expressionAt(moods, 3.1).smile).toBeLessThan(expressionAt(moods, 2.99).smile);
    expect(expressionAt(moods, 3.1).smile).toBeGreaterThan(expressionAt(moods, 4).smile);
    expect(expressionAt(moods, 4).smile).toBeLessThan(-0.6);
    expect(expressionAt(undefined, 4)).toEqual(expressionAt([], 0));
  });

  it('matndagi belgi mimikani tanlaydi, ovoz tovushlari joyida qoladi', () => {
    expect(takeMoodTag('[hayrat] Voy!')).toEqual({ emotion: 'hayrat', text: 'Voy!' });
    expect(takeMoodTag('[G‘amgin] Afsus.')).toEqual({ emotion: 'gamgin', text: 'Afsus.' });
    expect(takeMoodTag('[ko\'z qisish] Ha.').emotion).toBe('kozqisish');
    expect(takeMoodTag('[laugh] Ha.')).toEqual({ emotion: null, text: '[laugh] Ha.' });
  });

  it('ssenariy gaplari: belgi o‘z gapiga, ovozda va subtitrda chiqmaydi, kulgi bir marta eshitiladi', () => {
    const text = 'Salom. [kulgi] Zo‘r! [kulgi] Yana zo‘r. [jiddiy] 5 ta shart bor.';
    const [s] = scriptSentences([{ text, assetId: null, emotion: 'tabassum' }], 'narrator/book');
    expect(s.map((x) => x.emotion)).toEqual(['tabassum', 'kulgi', 'kulgi', 'jiddiy']);
    expect(s.map((x) => x.text)).toEqual(['Salom.', 'Zo‘r!', 'Yana zo‘r.', '5 ta shart bor.']);
    expect(s[1].spoken.startsWith('[laugh] ')).toBe(true);
    expect(s[2].spoken.startsWith('[')).toBe(false);
    expect(s[3].spoken).toContain('beshta');
    expect(s[3].spoken).not.toContain('[');
    expect([s[3].role, s[3].manner]).toEqual(['assistant_formal', 'serious']);
  });
});
