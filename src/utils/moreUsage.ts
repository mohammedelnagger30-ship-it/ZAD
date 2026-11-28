/**
 * Local-only signals for the More page. Nothing here leaves the device: the
 * four shortcuts are ranked from taps this reader actually made, and the two
 * "جديد" badges retire once a section has been opened or two weeks have passed.
 * Keeping the rules here (instead of in the screen) makes them testable and
 * keeps a corrupt localStorage value from ever breaking the page.
 */

const USAGE_KEY = 'qura:more-usage';
const BADGE_SEEN_KEY = 'qura:more-badge-seen';
const BADGE_SINCE_KEY = 'qura:more-badges-since';
const SCHOLAR_HIDDEN_KEY = 'qura:more-scholar-banner-hidden';

export const FREQUENT_LIMIT = 4;
export const NEW_BADGE_LIMIT = 2;
export const NEW_BADGE_DAYS = 14;
const FOURTEEN_DAYS_MS = NEW_BADGE_DAYS * 24 * 60 * 60 * 1000;

export interface MoreUsageTarget {
  screen: string;
  params?: Record<string, unknown>;
}

export interface MoreUsageItem extends MoreUsageTarget {
  label: string;
  badge?: string;
}

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as T)
      : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing: the ranking simply falls back to the defaults.
  }
}

/** Library sections share a screen; the section is part of the tile's identity. */
export function moreItemId(target: MoreUsageTarget): string {
  const section = target.params?.section;
  return typeof section === 'string' && section
    ? `${target.screen}:${section}`
    : target.screen;
}

export function readMoreUsage(): Record<string, number> {
  const counts = readJson<Record<string, number>>(USAGE_KEY, {});
  return Object.fromEntries(
    Object.entries(counts).filter(
      ([id, count]) => typeof id === 'string' && Number.isFinite(count) && count > 0,
    ),
  );
}

/** Called from navigation, so opening a section anywhere counts — not just via More. */
export function recordMoreUsage(target: MoreUsageTarget): void {
  const counts = readMoreUsage();
  const id = moreItemId(target);
  counts[id] = (counts[id] ?? 0) + 1;
  writeJson(USAGE_KEY, counts);
}

/**
 * Real usage first, then the four familiar sections so the row is always full.
 * Ties keep the page's original order rather than whichever key JSON happened
 * to store first.
 */
export function rankMoreItems<T extends MoreUsageItem>(
  items: readonly T[],
  defaults: readonly string[],
  counts: Record<string, number> = readMoreUsage(),
  limit = FREQUENT_LIMIT,
): T[] {
  const byId = new Map(items.map((item) => [moreItemId(item), item]));
  const picked: T[] = [];
  const taken = new Set<string>();

  const ranked = items
    .map((item, index) => ({
      item,
      id: moreItemId(item),
      count: counts[moreItemId(item)] ?? 0,
      index,
    }))
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count || a.index - b.index);

  const take = (id: string) => {
    const item = byId.get(id);
    if (item && !taken.has(id) && picked.length < limit) {
      picked.push(item);
      taken.add(id);
    }
  };

  for (const entry of ranked) take(entry.id);
  for (const id of defaults) {
    if (picked.length >= limit) break;
    take(id);
  }
  for (const id of byId.keys()) {
    if (picked.length >= limit) break;
    take(id);
  }
  return picked;
}

export function markMoreBadgeSeen(target: MoreUsageTarget, now = Date.now()): void {
  const seen = readJson<Record<string, number>>(BADGE_SEEN_KEY, {});
  seen[moreItemId(target)] = now;
  writeJson(BADGE_SEEN_KEY, seen);
}

/**
 * The two-week clock starts when the badges are first seen, not at install
 * time — a page that was never opened still gets a fortnight to be discovered.
 */
function badgeSince(now: number): number {
  try {
    const stored = Number(localStorage.getItem(BADGE_SINCE_KEY));
    if (Number.isFinite(stored) && stored > 0) return stored;
    localStorage.setItem(BADGE_SINCE_KEY, String(now));
  } catch {
    // Without storage the badges simply show for this session.
  }
  return now;
}

export function isNewBadgeVisible(target: MoreUsageTarget, now = Date.now()): boolean {
  const id = moreItemId(target);
  const seen = readJson<Record<string, number>>(BADGE_SEEN_KEY, {});
  if (Number.isFinite(seen[id])) return false;
  return now - badgeSince(now) < FOURTEEN_DAYS_MS;
}

/** Only the first two still-fresh badges are shown, in page order. */
export function visibleNewBadgeIds<T extends MoreUsageItem>(
  items: readonly T[],
  now = Date.now(),
): Set<string> {
  const ids = new Set<string>();
  for (const item of items) {
    if (item.badge !== 'جديد') continue;
    if (isNewBadgeVisible(item, now)) ids.add(moreItemId(item));
    if (ids.size >= NEW_BADGE_LIMIT) break;
  }
  return ids;
}

export function isScholarBannerHidden(): boolean {
  try {
    return localStorage.getItem(SCHOLAR_HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

export function hideScholarBanner(): void {
  try {
    localStorage.setItem(SCHOLAR_HIDDEN_KEY, '1');
  } catch {
    // The banner stays for this session only.
  }
}
