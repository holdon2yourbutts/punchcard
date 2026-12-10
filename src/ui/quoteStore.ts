// The themes Home worked out from the money picture, kept on this device so the next start can pick a quote before
// anything loads.
import { quoteThemes, THEME_LINES, type MoneySignals, type QuoteTheme } from '../engine/quotes';

const THEMES_KEY = 'punchcard.quote.themes';

const readKey = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const writeKey = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private mode or storage full: the quote just shows again next open.
  }
};

/** Home calls this with today's money picture. */
export function rememberQuoteThemes(signals: MoneySignals) {
  writeKey(THEMES_KEY, JSON.stringify(quoteThemes(signals)));
}

const OPENS_KEY = 'punchcard.quote.opens';

/** Counts this start and returns the count, so each open gets the next quote. */
export function nextOpen(): number {
  const n = (Number(readKey(OPENS_KEY)) || 0) + 1;
  writeKey(OPENS_KEY, String(n));
  return n;
}

export function savedThemes(): QuoteTheme[] {
  try {
    const v = JSON.parse(readKey(THEMES_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is QuoteTheme => typeof x === 'string' && x in THEME_LINES) : [];
  } catch {
    return [];
  }
}
