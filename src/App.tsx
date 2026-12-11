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
import PaychecksView from './views/PaychecksView';
import InboxView from './views/InboxView';
import ErrorBoundary from './ui/ErrorBoundary';
import ClaudeSheet from './ui/ClaudeSheet';
import TabIcon from './ui/TabIcon';
import QuoteSplash from './ui/QuoteSplash';
import './App.css';
import { listenForPushTaps, refreshPush } from './data/push';
import { joinHousehold, watchShareFor, type Share } from './data/sharing';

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

/** Bottom tabs: `view` is where the tab starts. */
const TABS: { view: View; label: string; icon: string }[] = [
  { view: 'home', label: 'Home', icon: 'home' },
  { view: 'pay', label: 'Work', icon: 'work' },
  { view: 'budget', label: 'Budget', icon: 'budget' },
  { view: 'more', label: 'More', icon: 'more' },
];

/** The Work tab's pages, in the order of its switcher. */
const WORK: { view: View; label: string }[] = [
  { view: 'pay', label: 'Pay' },
  { view: 'day', label: 'Day' },
  { view: 'year', label: 'Year' },
  { view: 'schedules', label: 'Schedules' },
];
const isWork = (v: View) => WORK.some((w) => w.view === v);

/**
 * A partner's tabs: the money, not the work log. Work pages (day logger, pay periods, year, schedules) open her
 * Paychecks tab instead, and Paychecks is hers alone.
 */
const PARTNER_TABS: { view: View; label: string; icon: string }[] = [
  { view: 'home', label: 'Home', icon: 'home' },
  { view: 'budget', label: 'Money', icon: 'budget' },
  { view: 'paychecks', label: 'Paychecks', icon: 'work' },
  { view: 'more', label: 'More', icon: 'more' },
];
const forViewer = (r: Route, partner: boolean): Route =>
  partner && isWork(r.view) ? { view: 'paychecks' } : partner && r.view === 'inbox' ? { view: 'more' } : !partner && r.view === 'paychecks' ? { view: 'pay' } : r;
/** The last place visited on each page, so the Work switcher goes back to the day or period you were on. */
const lastOfView = new Map<View, string>();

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
  paychecks: 'Paychecks',
  inbox: 'Inbox',
};

/** The tab a page belongs to: pages that aren't tabs live under More. */
const tabOf = (v: View): View => (isWork(v) ? 'pay' : [...TABS, ...PARTNER_TABS].some((t) => t.view === v) ? v : 'more');
const titleOf = (r: Route, partner = false) =>
  partner && r.view === 'settings' ? 'Sharing' : partner && r.view === 'budget' ? 'Money' : r.view === 'settings' && r.section ? SETTINGS_LABELS[r.section] : TITLES[r.view];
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
    case 'paychecks': return <PaychecksView />;
    case 'inbox': return <InboxView />;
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
    lastOfView.set(route.view, href(route));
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

/** Pay · Day · Year · Schedules, across the top of the Work tab. */
function WorkSwitcher({ route }: { route: Route }) {
  return (
    <nav className="subnav" aria-label="Work">
      {WORK.map((w) => {
        const on = w.view === route.view;
        return (
          <a key={w.view} href={on ? href({ view: w.view } as Route) : (lastOfView.get(w.view) ?? href({ view: w.view } as Route))} className={on ? 'on' : undefined} aria-current={on ? 'page' : undefined}>
            {w.label}
          </a>
        );
      })}
    </nav>
  );
}

/** Bottom tabs. A tab goes back to where you were in it; tapping the tab you're on goes to its top. */
function TabBar({ route, partner }: { route: Route; partner: boolean }) {
  const active = tabOf(route.view);
  return (
    <nav className="tabbar" aria-label="Pages">
      {(partner ? PARTNER_TABS : TABS).map((t) => {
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
            <TabIcon name={t.icon} />
            <span>{t.label}</span>
          </a>
        );
      })}
    </nav>
  );
}

/**
 * Whether someone shares their finances with this account (functions/sharing.js): undefined while checking. A "no"
 * read from the device copy waits briefly for the server, so a partner's first launch doesn't open an empty app.
 */
function useShare(email: string | null | undefined): Share | null | undefined {
  // The answer, with the email it's for: a different email (or none yet) reads as still checking.
  const [found, setFound] = useState<{ email: string; share: Share | null } | null>(null);
  useEffect(() => {
    if (!email) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = watchShareFor(
      email,
      (share, fromCache) => {
        clearTimeout(timer);
        if (share || !fromCache) setFound({ email, share });
        else timer = setTimeout(() => setFound({ email, share: null }), 3000);
      },
      (e) => {
        console.error('checking for a share failed', e);
        setFound({ email, share: null });
      },
    );
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [email]);
  if (email === undefined) return undefined;
  if (email === null) return null;
  return found?.email === email ? found.share : undefined;
}

/** "Jordan" from "Jordan Smith", or the start of the email when there's no name. */
const firstName = (name: string | null | undefined, email: string | null | undefined) =>
  name?.trim().split(/s+/)[0] || email?.split('@')[0] || '';

function Shell() {
  const { user } = useAuth();
  const asked = useRoute();
  const uid = user?.uid;
  const share = useShare(user === undefined ? undefined : user?.emailVerified ? user.email : null);
  // Her app links her account to the owner's household (so the owner can see what she shares). Safe to repeat.
  const joined = share?.owner;
  useEffect(() => {
    if (joined) joinHousehold().catch((e) => console.error('joining the household failed', e));
  }, [joined]);
  // Tapping a notification while the app is open goes to its screen; each launch keeps this phone's push token fresh.
  useEffect(() => listenForPushTaps(), []);
  useEffect(() => {
    if (uid) refreshPush(uid).catch((e) => console.error('refreshing push failed', e));
  }, [uid]);

  if (user === undefined) return <main className="center"><p className="muted">Loading…</p></main>;
  if (!user) return <SignIn />;
  if (share === undefined) return <main className="center"><p className="muted">Loading…</p></main>;
  const partner = !!share;
  const route = forViewer(asked, partner);

  const parent = parentOf(route);
  return (
    <main className="app">
      <header className="topbar">
        {parent && <a className="back" href={href(parent)}>‹ {titleOf(parent, partner)}</a>}
        <h1 className="page-title">{titleOf(route, partner)}</h1>
      </header>
      {!partner && isWork(route.view) && <WorkSwitcher route={route} />}
      {/* key: a different user gets fresh state with none of the previous user's data */}
      {share && <p className="shared-banner">Household with {firstName(share.ownerName, share.ownerEmail)}</p>}
      <UserDataProvider
        key={`${user.uid}:${share?.owner ?? ''}`}
        uid={share?.owner ?? user.uid}
        selfUid={user.uid}
        partner={!!share}
        ownerName={share ? firstName(share.ownerName, share.ownerEmail) : firstName(user.displayName, user.email)}
        selfName={firstName(user.displayName, user.email)}
      >
        <Pages route={route} />
        <ClaudeSheet />
      </UserDataProvider>
      <TabBar route={route} partner={partner} />
      <QuoteSplash />
    </main>
  );
}
