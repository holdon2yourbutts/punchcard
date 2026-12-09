import { Activity, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { firebaseConfigured } from './firebase';
import { AuthProvider } from './auth/AuthProvider';
import { useAuth } from './auth/useAuth';
import SignIn from './auth/SignIn';
import { UserDataProvider } from './data/UserDataProvider';
import { href, SETTINGS_LABELS, useRoute, type Route } from './ui/route';
import PayView from './views/PayView';
import HomeView from './views/HomeView';
import BillsView from './views/BillsView';
import DayView from './views/DayView';
import SchedulesView from './views/SchedulesView';
import YearView from './views/YearView';
import SettingsIndexView from './views/SettingsIndexView';
import CashFlowView from './views/CashFlowView';
import MoreView from './views/MoreView';
import TransactionsView from './views/TransactionsView';
import BudgetView from './views/BudgetView';
import ErrorBoundary from './ui/ErrorBoundary';
import ClaudeSheet from './ui/ClaudeSheet';
import TabIcon from './ui/TabIcon';
import './App.css';

export default function App() {
  if (!firebaseConfigured) {
    return (
      <main className="center">
        <h1>Punchcard</h1>
        <p className="warn">Firebase isn't set up yet.</p>
        <p className="muted">Copy .env.example to .env.local, fill in your Firebase web app's keys, then restart <code>npm run dev</code>. See the README for the steps.</p>
      </main>
    );
  }
  return (
    <AuthProvider>
      <Shell />
    </AuthProvider>
  );
}

type View = Route['view'];

const TABS: { view: View; label: string }[] = [
  { view: 'home', label: 'Home' },
  { view: 'day', label: 'Day' },
  { view: 'pay', label: 'Pay' },
  { view: 'budget', label: 'Budget' },
  { view: 'more', label: 'More' },
];

const TITLES: Record<View, string> = {
  home: 'Home',
  day: 'Day',
  pay: 'Pay',
  budget: 'Budget',
  more: 'More',
  flow: 'Cash flow',
  bills: 'Bills & income',
  transactions: 'Transactions',
  year: 'Year',
  schedules: 'Schedules',
  settings: 'Settings',
};

/** The tab a page belongs to: pages that aren't tabs live under More. */
const tabOf = (v: View): View => (TABS.some((t) => t.view === v) ? v : 'more');
const titleOf = (r: Route) => (r.view === 'settings' && r.section ? SETTINGS_LABELS[r.section] : TITLES[r.view]);
/** Where the header's back link goes, for pages a level down. */
const parentOf = (r: Route): Route | null =>
  r.view === 'settings' && r.section ? { view: 'settings' } : tabOf(r.view) === 'more' && r.view !== 'more' ? { view: 'more' } : null;

/** The last place visited in each tab, so tapping a tab goes back to where you were in it. */
const lastInTab = new Map<View, string>();

function Screen({ route }: { route: Route }) {
  switch (route.view) {
    case 'day': return <DayView key={route.date ?? 'today'} date={route.date} />;
    case 'schedules': return <SchedulesView />;
    case 'year': return <YearView year={route.year} />;
    case 'settings': return <SettingsIndexView section={route.section} />;
    case 'bills': return <BillsView />;
    case 'budget': return <BudgetView />;
    case 'flow': return <CashFlowView />;
    case 'more': return <MoreView />;
    case 'transactions': return <TransactionsView key={route.category ?? 'all'} category={route.category} />;
    case 'pay': return <PayView period={route.period} />;
    default: return <HomeView />;
  }
}

/**
 * Every page visited stays mounted, hidden when it isn't showing (React's Activity: state kept, effects paused), so
 * switching back is instant and keeps drafts and open sections. Each page also keeps its scroll position.
 */
function Pages({ route }: { route: Route }) {
  const [kept, setKept] = useState<Partial<Record<View, Route>>>({});
  const was = kept[route.view];
  if (!was || href(was) !== href(route)) setKept({ ...kept, [route.view]: route });
  const shown = { ...kept, [route.view]: route };

  const scrolls = useRef<Partial<Record<View, number>>>({});
  const viewRef = useRef(route.view);
  useEffect(() => {
    const onScroll = () => {
      scrolls.current[viewRef.current] = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  useLayoutEffect(() => {
    viewRef.current = route.view;
    window.scrollTo(0, scrolls.current[route.view] ?? 0);
  }, [route.view]);
  useEffect(() => {
    lastInTab.set(tabOf(route.view), href(route));
  });

  return (
    <>
      {(Object.entries(shown) as [View, Route][]).map(([view, r]) => (
        <Activity key={view} mode={view === route.view ? 'visible' : 'hidden'}>
          <ErrorBoundary name={titleOf(r)}>
            <Screen route={r} />
          </ErrorBoundary>
        </Activity>
      ))}
    </>
  );
}

/** Bottom tabs. A tab goes back to where you were in it; tapping the tab you're on goes to its top. */
function TabBar({ route }: { route: Route }) {
  const active = tabOf(route.view);
  return (
    <nav className="tabbar" aria-label="Pages">
      {TABS.map((t) => {
        const root = href({ view: t.view } as Route);
        const on = t.view === active;
        return (
          <a
            key={t.view}
            href={on ? root : (lastInTab.get(t.view) ?? root)}
            className={on ? 'on' : undefined}
            aria-current={on ? 'page' : undefined}
            onClick={() => {
              if (on && window.location.hash === root) window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            <TabIcon name={t.view} />
            <span>{t.label}</span>
          </a>
        );
      })}
    </nav>
  );
}

function Shell() {
  const { user } = useAuth();
  const route = useRoute();

  if (user === undefined) return <main className="center"><p className="muted">Loading…</p></main>;
  if (!user) return <SignIn />;

  const parent = parentOf(route);
  return (
    <main className="app">
      <header className="topbar">
        {parent && <a className="back" href={href(parent)}>‹ {titleOf(parent)}</a>}
        <h1 className="page-title">{titleOf(route)}</h1>
      </header>
      {/* key: a different user gets fresh state with none of the previous user's data */}
      <UserDataProvider key={user.uid} uid={user.uid}>
        <Pages route={route} />
        <ClaudeSheet />
      </UserDataProvider>
      <TabBar route={route} />
    </main>
  );
}
