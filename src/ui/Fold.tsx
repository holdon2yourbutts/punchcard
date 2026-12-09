import { useContext, type ReactNode } from 'react';
import { FoldSolo } from './foldSolo';

/**
 * A section that opens and closes (native <details>, so it works with the keyboard and screen readers).
 * Closed, it shows its title and a one-line summary of what's set.
 */
const KEY = 'punchcard.fold.';

/** Was this section left open on this device? (localStorage can be unavailable, e.g. some private modes.) */
function remembered(key: string): boolean | undefined {
  try {
    const v = localStorage.getItem(KEY + key);
    return v === null ? undefined : v === '1';
  } catch {
    return undefined;
  }
}

export default function Fold({ title, summary, card = false, open, remember, children }: {
  title: string;
  summary?: ReactNode;
  card?: boolean;
  /** Start open (e.g. something just added). Closed by default. */
  open?: boolean;
  /** Remember open/closed on this device under this name. */
  remember?: string;
  children: ReactNode;
}) {
  const Heading = card ? 'h2' : 'h3';
  const solo = useContext(FoldSolo) && card;
  const initial = solo || (remember ? (remembered(remember) ?? open) : open);
  return (
    <details
      className={card ? 'fold card' : 'fold'}
      open={initial}
      onToggle={
        remember && !solo
          ? (e) => {
              try {
                localStorage.setItem(KEY + remember, e.currentTarget.open ? '1' : '0');
              } catch {
                /* not saved: it just won't be remembered */
              }
            }
          : undefined
      }
    >
      <summary>
        <span className="fold-head">
          <Heading>{title}</Heading>
          {summary && <span className="muted small fold-summary">{summary}</span>}
        </span>
        <span className="fold-arrow" aria-hidden>›</span>
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}
