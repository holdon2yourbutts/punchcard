// Tiny hash router: #/pay/2026-12-01, #/day/2026-12-05, #/schedules, #/year/2026, #/settings.
// Hash URLs work with the PWA's static hosting and keep the back button and bookmarks working.
import { useSyncExternalStore } from 'react';
import { isDate } from '../engine/dates';

export type Route =
  | { view: 'pay'; period?: string }
  | { view: 'day'; date?: string }
  | { view: 'schedules' }
  | { view: 'year'; year?: number }
  | { view: 'settings' };

export function parseRoute(hash: string): Route {
  const [view, arg] = hash.replace(/^#\/?/, '').split('/');
  switch (view) {
    case 'day': return { view: 'day', date: isDate(arg) ? arg : undefined };
    case 'schedules': return { view: 'schedules' };
    case 'year': return { view: 'year', year: /^\d{4}$/.test(arg ?? '') ? Number(arg) : undefined };
    case 'settings': return { view: 'settings' };
    default: return { view: 'pay', period: isDate(arg) ? arg : undefined };
  }
}

export function href(r: Route): string {
  switch (r.view) {
    case 'pay': return r.period ? `#/pay/${r.period}` : '#/pay';
    case 'day': return r.date ? `#/day/${r.date}` : '#/day';
    case 'year': return r.year ? `#/year/${r.year}` : '#/year';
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
