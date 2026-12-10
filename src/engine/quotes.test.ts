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
  it('is the same all day and fits its theme', () => {
    const themes: QuoteTheme[] = ['debt', 'family', 'discipline'];
    const a = pickQuote('2026-12-09', themes);
    expect(pickQuote('2026-12-09', themes)).toEqual(a);
    expect(a.quote.themes).toContain(a.theme);
  });
  it('mostly uses the lead theme but rotates in the others', () => {
    const picks = Array.from({ length: 30 }, (_, i) => pickQuote(`2026-12-${String(i + 1).padStart(2, '0')}`, ['debt', 'family', 'discipline']).theme);
    expect(picks.filter((t) => t === 'debt').length).toBeGreaterThanOrEqual(19);
    expect(new Set(picks)).toEqual(new Set(['debt', 'family', 'discipline']));
  });
  it('changes from day to day', () => {
    const texts = new Set(Array.from({ length: 7 }, (_, i) => pickQuote(`2026-12-0${i + 1}`, ['discipline']).quote.text));
    expect(texts.size).toBeGreaterThan(3);
  });
  it('has quotes and a line for every theme', () => {
    for (const t of Object.keys(THEME_LINES) as QuoteTheme[]) expect(QUOTES.some((q) => q.themes.includes(t))).toBe(true);
  });
});
