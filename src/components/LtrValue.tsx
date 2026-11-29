import type { ReactNode } from 'react';

interface LtrValueProps {
  children: ReactNode;
  className?: string;
}

/**
 * Latin units, clock strings and version numbers inside an Arabic sentence need
 * their own direction. `dir="ltr"` plus `unicode-bidi: isolate` stops «٣٫٤ MB»
 * and «٠:٠٠» being reordered around the surrounding RTL words; the nowrap keeps
 * the NBSP-joined pair together when it lands at the edge of a line.
 */
export function LtrValue({ children, className = '' }: LtrValueProps) {
  return (
    <span lang="en" dir="ltr" className={`ltr-value${className ? ` ${className}` : ''}`}>
      {children}
    </span>
  );
}
