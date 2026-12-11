// Tiny hash router: #/ (home), #/pay/2026-12-01, #/bills, #/budget, #/flow, #/transactions/Groceries, #/day/2026-12-05,
// #/schedules, #/year/2026, #/more, #/settings, #/settings/bank.
// Hash URLs work with the PWA's static hosting and keep the back button and bookmarks working.
import { useSyncExternalStore } from 'react';
import { isDate } from '../engine/dates';

export type Route =
  | { view: 'home' }
  | { view: 'bills' }
  | { view: 'budget' }
  | { view: 'transactions'; category?: string }
  | { view: 'pay'; period?: string }
  | { view: 'day'; date?: string }
  | { view: 'schedules' }
  | { view: 'year'; year?: number }
  | { view: 'flow' }
  /** A partner's Paychecks tab (src/views/PaychecksView.tsx). */
  | { view: 'paychecks' }
  /** What a partner sent the owner (src/views/InboxView.tsx). */
  | { view: 'inbox' }
  | { view: 'more' }
  | { view: 'settings'; section?: SettingsSection };

export type SettingsSection = 'personal' | 'pay' | 'paycheck' | 'taxes' | 'bank' | 'dates' | 'notifications' | 'sharing';
export const SETTINGS_SECTIONS: SettingsSection[] = ['personal', 'pay', 'paycheck', 'taxes', 'bank', 'dates', 'notifications', 'sharing'];
export const SETTINGS_LABELS: Record<SettingsSection, string> = {
  personal: 'Personal info',
  pay: 'Pay rate',
  paycheck: 'Paycheck deposits',
  taxes: 'Taxes & deductions',
  bank: 'Bank connection',
  dates: 'Important dates',
  notifications: 'Notifications',
  sharing: 'Sharing',
};

const safeDecode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return undefined;
  }
};

export function parseRoute(hash: string): Route {
  const [view, arg] = hash.replace(/^#\/?/, '').split('/');
  switch (view) {
    case 'day': return { view: 'day', date: isDate(arg) ? arg : undefined };
    case 'schedules': return { view: 'schedules' };
    case 'year': return { view: 'year', year: /^\d{4}$/.test(arg ?? '') ? Number(arg) : undefined };
    case 'settings': return { view: 'settings', section: SETTINGS_SECTIONS.find((x) => x === arg) };
    case 'flow': return { view: 'flow' };
    case 'paychecks': return { view: 'paychecks' };
    case 'inbox': return { view: 'inbox' };
    case 'more': return { view: 'more' };
    case 'bills': return { view: 'bills' };
    case 'budget': return { view: 'budget' };
    case 'transactions': return { view: 'transactions', category: arg ? safeDecode(arg) : undefined };
    case 'pay': return { view: 'pay', period: isDate(arg) ? arg : undefined };
    default: return { view: 'home' };
  }
}

export function href(r: Route): string {
  switch (r.view) {
    case 'pay': return r.period ? `#/pay/${r.period}` : '#/pay';
    case 'day': return r.date ? `#/day/${r.date}` : '#/day';
    case 'year': return r.year ? `#/year/${r.year}` : '#/year';
    case 'home': return '#/';
    case 'settings': return r.section ? `#/settings/${r.section}` : '#/settings';
    case 'transactions': return r.category ? `#/transactions/${encodeURIComponent(r.category)}` : '#/transactions';
    default: return `#/${r.view}`;
  }
}

export const navigate = (r: Route) => { window.location.hash = href(r); };

const subscribe = (cb: () => void) => {
  window.addEventListener('hashchange', cb);
  return () => window.removeEventListener('hashchange', cb);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
