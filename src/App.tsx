import { firebaseConfigured } from './firebase';
import { AuthProvider } from './auth/AuthProvider';
import { useAuth } from './auth/useAuth';
import SignIn from './auth/SignIn';
import { UserDataProvider } from './data/UserDataProvider';
import { href, useRoute, type Route } from './ui/route';
import PayView from './views/PayView';
import DayView from './views/DayView';
import SchedulesView from './views/SchedulesView';
import YearView from './views/YearView';
import SettingsView from './views/SettingsView';
import TaxSettingsView from './views/TaxSettingsView';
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

const TABS: { view: Route['view']; label: string }[] = [
  { view: 'pay', label: 'Pay' },
  { view: 'day', label: 'Day' },
  { view: 'schedules', label: 'Schedules' },
  { view: 'year', label: 'Year' },
  { view: 'settings', label: 'Settings' },
];

function Screen({ route }: { route: Route }) {
  switch (route.view) {
    case 'day': return <DayView key={route.date ?? 'today'} date={route.date} />;
    case 'schedules': return <SchedulesView />;
    case 'year': return <YearView year={route.year} />;
    case 'settings': return <><SettingsView /><TaxSettingsView /></>;
    default: return <PayView period={route.period} />;
  }
}

function Shell() {
  const { user, signOut } = useAuth();
  const route = useRoute();

  if (user === undefined) return <main className="center"><p className="muted">Loading…</p></main>;
  if (!user) return <SignIn />;

  return (
    <main>
      <header className="topbar">
        <h1>Punchcard</h1>
        <div className="who">
          {user.photoURL && <img src={user.photoURL} alt="" referrerPolicy="no-referrer" />}
          <span className="muted">{user.displayName ?? user.email}</span>
          <button className="ghost" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <nav className="tabs">
        {TABS.map((t) => (
          <a key={t.view} href={href({ view: t.view } as Route)} className={route.view === t.view ? 'active' : ''} aria-current={route.view === t.view ? 'page' : undefined}>{t.label}</a>
        ))}
      </nav>
      {/* key: a different user gets fresh state with none of the previous user's data */}
      <UserDataProvider key={user.uid} uid={user.uid}>
        <Screen route={route} />
      </UserDataProvider>
    </main>
  );
}
