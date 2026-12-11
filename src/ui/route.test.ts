import { describe, expect, it } from 'vitest';
import { href, parseRoute } from './route';

describe('routes', () => {
  it('round-trips the new pages', () => {
    for (const h of ['#/flow', '#/more', '#/settings', '#/settings/bank', '#/settings/dates', '#/settings/sharing', '#/paychecks', '#/pay/2026-12-01', '#/transactions/Dining%20out']) {
      expect(href(parseRoute(h))).toBe(h);
    }
  });

  it('ignores an unknown settings section', () => {
    expect(parseRoute('#/settings/nope')).toEqual({ view: 'settings', section: undefined });
  });
});
