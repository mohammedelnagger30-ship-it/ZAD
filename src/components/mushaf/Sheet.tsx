import { useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from 'react';
import { ChevronRight, X } from 'lucide-react';
import { useDialogBehavior } from '@/hooks/useDialogBehavior';

interface SheetProps {
  open: boolean;
  title: string;
  onClose: () => void;
  panelRef: RefObject<HTMLDivElement>;
  /** A previous step inside the same sheet: back changes the content, X closes it. */
  onBack?: () => void;
  backLabel?: string;
  /**
   * Puts the app's dark palette on the subtree. Only the reading modes that
   * need it ask for it — the recitation card is the one piece of shared
   * chrome here that still styles itself with `dark:` variants.
   */
  darkSurface?: boolean;
  /** The tafsir step keeps a quiet bare ✕; menu sheets keep the chipped button. */
  bareClose?: boolean;
  children: ReactNode;
}

/**
 * The sheet that rises from the foot of the mushaf: a grip, a fixed head and a
 * scrolling body. The reader's ayah menu, its tafsir and the full recitation all
 * use this one window, so each of them gets the same Escape, back-button, focus,
 * drag-to-dismiss and safe-area contract instead of a private imitation of it.
 */
export function Sheet({
  open,
  title,
  onClose,
  panelRef,
  onBack,
  backLabel = 'رجوع',
  darkSurface = false,
  bareClose = false,
  children,
}: SheetProps) {
  // Registered before the early return below — hooks run unconditionally.
  useDialogBehavior(open, onClose, panelRef);

  // The grip is the only drag surface, so a swipe through a list or a scrubber
  // cannot turn into a dismissal. The threshold mirrors the player's own sheet.
  const dragStartRef = useRef<number | null>(null);
  const [dragOffset, setDragOffset] = useState(0);
  const onDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    dragStartRef.current = event.clientY;
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onDragMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current === null) return;
    setDragOffset(Math.max(0, event.clientY - dragStartRef.current));
  };
  const onDragEnd = () => {
    if (dragStartRef.current === null) return;
    const offset = dragOffset;
    dragStartRef.current = null;
    setDragOffset(0);
    if (offset > 90) onClose();
  };

  if (!open) return null;

  return (
    <div className="mushaf-sheet">
      <div className="mushaf-sheet__backdrop" onClick={onClose} aria-hidden="true" />
      <div
        className={`mushaf-sheet__panel${darkSurface ? ' dark' : ''}`}
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        data-dragging={dragOffset > 0 ? 'true' : undefined}
        style={dragOffset ? { transform: `translateY(${dragOffset}px)` } : undefined}
      >
        <div
          className="mushaf-sheet__grip"
          aria-hidden="true"
          onPointerDown={onDragStart}
          onPointerMove={onDragMove}
          onPointerUp={onDragEnd}
          onPointerCancel={onDragEnd}
        />
        <div className="mushaf-sheet__head">
          <div className="flex min-w-0 items-center gap-1">
            {onBack && (
              <button
                type="button"
                className="mushaf-sheet__back"
                onClick={onBack}
                aria-label={backLabel}
              >
                <ChevronRight size={18} aria-hidden="true" />
                <span>رجوع</span>
              </button>
            )}
            <h2 className="mushaf-sheet__title truncate">{title}</h2>
          </div>
          <button
            type="button"
            className={bareClose ? 'mushaf-sheet__close--bare' : 'mushaf-iconbtn'}
            onClick={onClose}
            aria-label="إغلاق"
            title="إغلاق"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="mushaf-sheet__body">{children}</div>
      </div>
    </div>
  );
}
