// Where the opening quote keeps its state on this device: the day it was last shown, and the themes Home worked out
// from the money picture (so the next first open can pick a quote before anything loads).
import { quoteThemes, THEME_LINES, type MoneySignals, type QuoteTheme } from '../engine/quotes';

export const SHOWN_KEY = 'punchcard.quote.shown';
const THEMES_KEY = 'punchcard.quote.themes';

export const readKey = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const writeKey = (key: string, value: string) => {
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

export function savedThemes(): QuoteTheme[] {
  try {
    const v = JSON.parse(readKey(THEMES_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is QuoteTheme => typeof x === 'string' && x in THEME_LINES) : [];
  } catch {
    return [];
  }
}
