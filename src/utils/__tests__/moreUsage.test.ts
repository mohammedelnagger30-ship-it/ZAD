import { describe, it, expect, beforeEach } from '@jest/globals';
import {
  FREQUENT_LIMIT,
  NEW_BADGE_DAYS,
  hideScholarBanner,
  isScholarBannerHidden,
  markMoreBadgeSeen,
  moreItemId,
  rankMoreItems,
  readMoreUsage,
  recordMoreUsage,
  visibleNewBadgeIds,
} from '@/utils/moreUsage';

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date('2026-03-10T12:00:00Z').getTime();

interface Item {
  screen: string;
  params?: Record<string, unknown>;
  label: string;
  badge?: string;
}

const items: Item[] = [
  { screen: 'huwaini', label: 'الشيخ', badge: 'جديد' },
  { screen: 'search', label: 'البحث الشامل' },
  { screen: 'adhkar', label: 'الأذكار اليومية' },
  { screen: 'tasbih', label: 'المسبحة' },
  { screen: 'planner', label: 'خطة الحفظ' },
  { screen: 'bookmarks', label: 'محفوظاتي', badge: 'جديد' },
  { screen: 'nawafil', label: 'النوافل', badge: 'جديد' },
  { screen: 'library', params: { section: 'audio' }, label: 'التلاوات' },
  { screen: 'library', params: { section: 'tafsir' }, label: 'التفاسير' },
];

const defaults = ['adhkar', 'tasbih', 'planner', 'search'];

beforeEach(() => {
  localStorage.clear();
});

describe('moreItemId', () => {
  it('keeps library sections apart while plain screens keep their name', () => {
    expect(moreItemId({ screen: 'adhkar' })).toBe('adhkar');
    expect(moreItemId(items[7])).toBe('library:audio');
    expect(moreItemId(items[8])).toBe('library:tafsir');
  });
});

describe('usage counters', () => {
  it('increments per section and survives a fresh read', () => {
    recordMoreUsage({ screen: 'tasbih' });
    recordMoreUsage({ screen: 'tasbih' });
    recordMoreUsage(items[7]);
    expect(readMoreUsage()).toEqual({ tasbih: 2, 'library:audio': 1 });
  });

  it('starts over instead of throwing on corrupt storage', () => {
    localStorage.setItem('qura:more-usage', 'not json');
    recordMoreUsage({ screen: 'adhkar' });
    expect(readMoreUsage()).toEqual({ adhkar: 1 });
  });
});

describe('rankMoreItems', () => {
  it('fills the row with the four defaults when nobody used anything', () => {
    expect(rankMoreItems(items, defaults, {}).map((item) => item.label)).toEqual([
      'الأذكار اليومية',
      'المسبحة',
      'خطة الحفظ',
      'البحث الشامل',
    ]);
  });

  it('ranks real use first and keeps the row exactly four long', () => {
    const counts = { nawafil: 5, 'library:audio': 2, adhkar: 1 };
    const ranked = rankMoreItems(items, defaults, counts);
    expect(ranked).toHaveLength(FREQUENT_LIMIT);
    expect(ranked.slice(0, 2).map((item) => item.label)).toEqual(['النوافل', 'التلاوات']);
  });

  it('breaks ties by the order the page shows the sections', () => {
    expect(rankMoreItems(items, defaults, { search: 1, adhkar: 1 }).slice(0, 2).map((item) => item.label))
      .toEqual(['البحث الشامل', 'الأذكار اليومية']);
  });
});

describe('new badges', () => {
  it('shows at most two, retires on first open, and lets the next one in', () => {
    expect(visibleNewBadgeIds(items, NOW)).toEqual(new Set(['huwaini', 'bookmarks']));
    markMoreBadgeSeen({ screen: 'bookmarks' }, NOW);
    expect(visibleNewBadgeIds(items, NOW)).toEqual(new Set(['huwaini', 'nawafil']));
  });

  it('expires after fourteen days even for sections never opened', () => {
    visibleNewBadgeIds(items, NOW);
    expect(visibleNewBadgeIds(items, NOW + (NEW_BADGE_DAYS - 1) * DAY)).toEqual(
      new Set(['huwaini', 'bookmarks']),
    );
    expect(visibleNewBadgeIds(items, NOW + NEW_BADGE_DAYS * DAY).size).toBe(0);
  });
});

describe('scholar banner', () => {
  it('remembers being hidden', () => {
    expect(isScholarBannerHidden()).toBe(false);
    hideScholarBanner();
    expect(isScholarBannerHidden()).toBe(true);
  });
});
