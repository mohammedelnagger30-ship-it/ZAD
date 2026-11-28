import { useEffect, useState } from 'react';
import { CloudOff } from 'lucide-react';
import { registerWebServiceWorker, subscribePwa, type PwaStatus } from '@/utils/pwa';

/** A quiet, dismissible-free notice: the reader can retry without reloading. */
export function PwaNotice() {
  const [status, setStatus] = useState<PwaStatus>(null);
  useEffect(() => subscribePwa(setStatus), []);

  if (status?.kind !== 'failed') return null;

  return (
    <div
      role="status"
      className="mb-3 flex items-start gap-3 rounded-2xl border border-gold-300 bg-gold-50 p-3 text-[13px] dark:border-gold-700 dark:bg-primary-900"
      dir="rtl"
    >
      <CloudOff size={18} className="mt-0.5 shrink-0 text-gold-600 dark:text-gold-300" aria-hidden="true" />
      <p className="flex-1 leading-relaxed text-primary-800 dark:text-primary-100">{status.message}</p>
      <button
        type="button"
        onClick={registerWebServiceWorker}
        className="shrink-0 rounded-lg bg-primary-700 px-3 py-1.5 text-[13px] font-semibold text-white transition-colors hover:bg-primary-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
      >
        إعادة المحاولة
      </button>
    </div>
  );
}
