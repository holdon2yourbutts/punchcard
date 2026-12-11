import { describe, expect, it } from 'vitest';
import { pickQuote, QUOTES, quoteThemes, THEME_LINES, type QuoteTheme } from './quotes';

const calm = { owed: 0, overBudget: false, safeNegative: false, billsShort: false, hasKids: false, saving: false };

describe('quoteThemes', () => {
  it('leads with what is most pressing', () => {
    expect(quoteThemes({ ...calm, overBudget: true, owed: 300, hasKids: true })).toEqual(['spending', 'debt', 'family', 'discipline']);
    expect(quoteThemes({ ...calm, billsShort: true })).toEqual(['planning', 'discipline']);
  });
  it('falls back to patience and saving when things are calm', () => {
    expect(quoteThemes(calm)).toEqual(['patience', 'saving', 'discipline']);
  });
});

describe('pickQuote', () => {
  const themes: QuoteTheme[] = ['debt', 'family', 'discipline'];
  it('fits the theme it was picked for', () => {
    for (let n = 1; n <= 30; n++) {
      const p = pickQuote(n, themes);
      expect(p.quote.themes).toContain(p.theme);
    }
  });
  it('mostly uses the lead theme but rotates in the others', () => {
    const picks = Array.from({ length: 30 }, (_, i) => pickQuote(i + 1, themes).theme);
    expect(picks.filter((t) => t === 'debt').length).toBe(20);
    expect(new Set(picks)).toEqual(new Set(themes));
  });
  it('gives a different quote on each open', () => {
    const texts = Array.from({ length: 12 }, (_, i) => pickQuote(i + 1, themes).quote.text);
    for (let i = 1; i < texts.length; i++) expect(texts[i]).not.toBe(texts[i - 1]);
  });
  it('goes through a theme’s whole list before repeating', () => {
    const pool = QUOTES.filter((q) => q.themes.includes('discipline'));
    const texts = new Set(Array.from({ length: pool.length }, (_, i) => pickQuote(i + 1, ['discipline']).quote.text));
    expect(texts.size).toBe(pool.length);
  });
  it('has quotes and a line for every theme', () => {
    for (const t of Object.keys(THEME_LINES) as QuoteTheme[]) expect(QUOTES.some((q) => q.themes.includes(t))).toBe(true);
  });
});

describe('the quote list', () => {
  it('has at least 300 quotes, no duplicates, and plenty for every theme', () => {
    expect(QUOTES.length).toBeGreaterThanOrEqual(300);
    expect(new Set(QUOTES.map((q) => q.text)).size).toBe(QUOTES.length);
    for (const t of Object.keys(THEME_LINES) as QuoteTheme[]) expect(QUOTES.filter((q) => q.themes.includes(t)).length).toBeGreaterThanOrEqual(8);
  });
});
