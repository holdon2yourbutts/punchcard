import { useEffect, useRef, useState } from 'react';
import { firebaseConfigured } from './firebase';
import { AuthProvider } from './auth/AuthProvider';
import { useAuth } from './auth/useAuth';
import SignIn from './auth/SignIn';
import { UserDataProvider } from './data/UserDataProvider';
import { href, useRoute, type Route } from './ui/route';
import PayView from './views/PayView';
import HomeView from './views/HomeView';
import BillsView from './views/BillsView';
import DayView from './views/DayView';
import SchedulesView from './views/SchedulesView';
import YearView from './views/YearView';
import SettingsView from './views/SettingsView';
import ImportantDatesView from './views/ImportantDatesView';
import TaxSettingsView from './views/TaxSettingsView';
import PaycheckSettingsView from './views/PaycheckSettingsView';
import BankSettingsView from './views/BankSettingsView';
import TransactionsView from './views/TransactionsView';
import BudgetView from './views/BudgetView';
import ErrorBoundary from './ui/ErrorBoundary';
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

const PAGES: { view: Route['view']; label: string }[] = [
  { view: 'home', label: 'Home' },
  { view: 'budget', label: 'Budget' },
  { view: 'pay', label: 'Pay' },
  { view: 'day', label: 'Day' },
  { view: 'year', label: 'Year' },
  { view: 'bills', label: 'Bills & Income' },
  { view: 'transactions', label: 'Transactions' },
  { view: 'schedules', label: 'Schedules' },
  { view: 'settings', label: 'Settings' },
];

const current = (route: Route) => PAGES.find((p) => p.view === route.view)?.label ?? 'This page';

function Screen({ route }: { route: Route }) {
  switch (route.view) {
    case 'day': return <DayView key={route.date ?? 'today'} date={route.date} />;
    case 'schedules': return <SchedulesView />;
    case 'year': return <YearView year={route.year} />;
    case 'settings': return <><SettingsView /><PaycheckSettingsView /><ImportantDatesView /><BankSettingsView /><TaxSettingsView /></>;
    case 'bills': return <BillsView />;
    case 'budget': return <BudgetView />;
    case 'transactions': return <TransactionsView key={route.category ?? 'all'} category={route.category} />;
    case 'pay': return <PayView period={route.period} />;
    default: return <HomeView />;
  }
}

/** Hamburger menu with every page; closes on a pick, a tap outside, or Escape. */
function Menu({ route }: { route: Route }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const current = PAGES.find((p) => p.view === route.view);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  return (
    <nav className="nav" ref={ref} aria-label="Pages">
      <button className="ghost menu-button" aria-label="Menu" aria-expanded={open} aria-controls="page-menu" onClick={() => setOpen(!open)}>
        {open ? '✕' : '☰'}
      </button>
      <span className="page-title">{current?.label}</span>
      {open && (
        <ul className="menu" id="page-menu">
          {PAGES.map((p) => (
            <li key={p.view}>
              <a href={href({ view: p.view } as Route)} className={route.view === p.view ? 'active' : ''} aria-current={route.view === p.view ? 'page' : undefined} onClick={() => setOpen(false)}>
                {p.label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}

function Shell() {
  const { user, signOut } = useAuth();
  const route = useRoute();

  if (user === undefined) return <main className="center"><p className="muted">Loading…</p></main>;
  if (!user) return <SignIn />;

  return (
    <main>
      <header className="topbar">
        <Menu route={route} />
        <div className="who">
          {user.photoURL && <img src={user.photoURL} alt="" referrerPolicy="no-referrer" />}
          <span className="muted">{user.displayName ?? user.email}</span>
          <button className="ghost" onClick={signOut}>Sign out</button>
        </div>
      </header>
      {/* key: a different user gets fresh state with none of the previous user's data */}
      <UserDataProvider key={user.uid} uid={user.uid}>
        <ErrorBoundary key={route.view} name={current(route)}>
          <Screen route={route} />
        </ErrorBoundary>
      </UserDataProvider>
    </main>
  );
}
