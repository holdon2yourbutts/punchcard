import { useEffect, useState } from 'react';
import { localToday } from '../engine/dates';
import { pickQuote, THEME_LINES } from '../engine/quotes';
import { savedThemes } from './quoteStore';

/** The fade into Home after a tap. */
const FADE_MS = 1600;

/**
 * The day's money quote, over everything each time the app starts (a full close and reopen, not switching back to it);
 * stays until tapped, then fades into Home.
 */
export default function QuoteSplash() {
  const today = localToday();
  const [state, setState] = useState<'show' | 'fading' | 'gone'>('show');
  const [{ quote, theme }] = useState(() => pickQuote(today, savedThemes()));

  useEffect(() => {
    if (state !== 'fading') return;
    const t = setTimeout(() => setState('gone'), FADE_MS);
    return () => clearTimeout(t);
  }, [state]);

  if (state === 'gone') return null;
  return (
    <div
      className={`quote-splash${state === 'fading' ? ' fading' : ''}`}
      role="dialog"
      aria-label="Today's money quote"
      onClick={() => setState('fading')}
      onKeyDown={(e) => (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') && setState('fading')}
      tabIndex={-1}
      ref={(el) => el?.focus()}
    >
      <figure>
        <blockquote>{quote.text}</blockquote>
        <figcaption>— {quote.by}</figcaption>
      </figure>
      <p className="quote-line">{THEME_LINES[theme]}</p>
      <p className="quote-skip">Tap to continue</p>
    </div>
  );
}
