import { tajweedRuleForWord } from '@/utils/quran/tajweed';

describe('tajweedRuleForWord', () => {
  it('marks a hamza word without borrowing the madd colour', () => {
    expect(tajweedRuleForWord('أَحَدٌ')).toBe('hamza');
    expect(tajweedRuleForWord('الإِيمَانُ')).toBe('hamza');
  });

  it('marks a final quieted qalqala letter', () => {
    expect(tajweedRuleForWord('يَجِدْ')).toBe('qalqala');
    expect(tajweedRuleForWord('قَدْ')).toBe('qalqala');
  });

  it('marks long vowels quietly', () => {
    expect(tajweedRuleForWord('بَشَرٌ')).toBeNull();
    expect(tajweedRuleForWord('قَالَ')).toBe('madd');
  });
});
