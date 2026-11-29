import './jsdomPolyfills';
import { describe, expect, it } from '@jest/globals';
import { displaySectionTitle, hadithOfDayFrom, hasMissingSourceGrade, isArabicSectionTitle, type HadithRecord } from '@/utils/hadithService';

function hadith(id: string, text: string, grades: HadithRecord['grades'] = ['sahih']): HadithRecord {
  const [collectionId, numberText] = id.split(':');
  const number = Number(numberText);
  return {
    id,
    collectionId,
    collectionTitle: collectionId,
    number,
    arabicNumber: number,
    text,
    section: 0,
    sectionTitle: '',
    grades,
    graders: [],
  };
}

describe('hadithOfDayFrom', () => {
  const short = hadith('jami_tirmidhi:1', 'إنما الأعمال بالنيات.');
  const long = hadith('sahih_bukhari:2', 'حديث طويل '.repeat(30));

  it('selects deterministically from the available hadiths for the day', () => {
    const records = [short, long];
    const first = hadithOfDayFrom(records, new Date(2026, 0, 1));
    const later = hadithOfDayFrom(records, new Date(2026, 0, 1, 21));

    expect(first).toBe(later);
    expect(records).toContain(first);
  });

  it('prefers sahih narrations and falls back when none are graded sahih', () => {
    const weakShort = hadith('forty_qudsi:4', 'حديث قصير مشهور.', ['daif']);
    expect(hadithOfDayFrom([weakShort, short], new Date(2026, 0, 1))).toBe(short);
    expect(hadithOfDayFrom([weakShort], new Date(2026, 0, 1))).toBe(weakShort);
    expect(hadithOfDayFrom([], new Date(2026, 0, 1))).toBeNull();
  });
});

describe('displaySectionTitle', () => {
  it('shows the bundled chapters in Arabic while leaving the source title searchable', () => {
    expect(displaySectionTitle('Introduction')).toBe('المقدمة');
    expect(displaySectionTitle('The Book of Faith')).toBe('كتاب الإيمان');
    // The source has trailing spaces on a few keys.
    expect(displaySectionTitle('The Book of Prayers ')).toBe('كتاب الصلاة');
    expect(displaySectionTitle('The Book of Commentary on the Qur\'an')).toBe('كتاب التفسير');
    expect(isArabicSectionTitle('The Book of Faith')).toBe(true);
  });

  it('leaves any unmapped title untouched', () => {
    expect(displaySectionTitle('Book of Faith')).toBe('Book of Faith');
    expect(isArabicSectionTitle('Book of Faith')).toBe(false);
  });
});

describe('hasMissingSourceGrade', () => {
  const ungraded = hadith('sahih_muslim:1', 'حديث بلا درجة', []);
  const graded = hadith('jami_tirmidhi:2', 'حديث بدرجة', ['sahih']);
  graded.graders = ['Al-Albani'];

  it('stays quiet when the whole collection has no grading info', () => {
    expect(hasMissingSourceGrade(ungraded, [ungraded])).toBe(false);
  });

  it('marks a gap inside a graded collection, but never a record the source graded', () => {
    expect(hasMissingSourceGrade(ungraded, [graded])).toBe(true);
    expect(hasMissingSourceGrade(graded, [graded, ungraded])).toBe(false);
  });
});
