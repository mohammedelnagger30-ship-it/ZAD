/**
 * The service worker's one user-visible state.
 *
 * Registration used to fail into `console.warn`: on a phone that meant the app
 * kept working but never became installable/offline, with no way to try again
 * without a reload. Keeping the status here lets the small notice in App retry
 * the exact same registration instead of guessing at a page refresh.
 */
export type PwaStatus = { kind: 'failed'; message: string } | { kind: 'ready' } | null;

let status: PwaStatus = null;
const listeners = new Set<(next: PwaStatus) => void>();

function publish(next: PwaStatus): void {
  status = next;
  listeners.forEach((listener) => listener(next));
}

export function subscribePwa(listener: (next: PwaStatus) => void): () => void {
  listeners.add(listener);
  listener(status);
  return () => listeners.delete(listener);
}

export function registerWebServiceWorker(): void {
  if (!('serviceWorker' in navigator) || !import.meta.env.PROD) return;

  publish(null);
  void navigator.serviceWorker
    .register('/sw.js')
    .then(() => publish({ kind: 'ready' }))
    .catch(() =>
      publish({
        kind: 'failed',
        message: 'تعذّر تجهيز العمل دون اتصال. تحقّق من الاتصال ثم أعد المحاولة؛ التطبيق يعمل الآن بالبيانات المحفوظة على الجهاز.',
      }),
    );
}
