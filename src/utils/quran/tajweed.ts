export type TajweedRule = 'madd' | 'hamza' | 'qalqala';

/**
 * The small set of word-level marks a printed mushaf can be coloured without a
 * letter-by-letter engine. This is a visual aid, not a recitation verdict: a word
 * carrying an alif, a hamza or a final quieted qalqala letter is marked so the
 * reader can look it up — never to tell them how to pronounce it.
 *
 * Keeping the rule pure makes the sheet cheap to render: the same word on forty
 * leaves resolves to the same class, and a reader with the switch off pays nothing.
 */
export function tajweedRuleForWord(word: string): TajweedRule | null {
  // Sukun (U+0652) is kept: a final quieted qalqala letter is the whole clue.
  const clean = word.replace(/[\u064B-\u0651\u0670]/g, '');
  if (/[أإءآ]/.test(clean)) return 'hamza';
  if (/[بتثجدذ]ْ$/.test(clean)) return 'qalqala';
  if (/ا/.test(clean) || /[وي]ْ/.test(clean)) return 'madd';
  return null;
}
