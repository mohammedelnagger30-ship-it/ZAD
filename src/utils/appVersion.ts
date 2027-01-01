/**
 * Returns the version injected by Vite/release builds.
 *
 * Keeping this in one place prevents release screens from drifting to stale
 * hard-coded numbers or inconsistent development fallbacks.
 */
export function getRawAppVersion(): string | null {
  const version = import.meta.env?.VITE_APP_VERSION?.trim();
  return version || null;
}

export function getAppVersion(): string {
  return getRawAppVersion() || 'نسخة التطوير';
}
