import { useAuth } from '../auth/useAuth';
import { useUserData } from '../data/userData';
import { href, type Route } from '../ui/route';

const LINKS: { to: Route; label: string; sub: string }[] = [
  { to: { view: 'flow' }, label: 'Cash flow', sub: 'Each month’s paychecks and bills, with your balance after each' },
  { to: { view: 'bills' }, label: 'Bills & income', sub: 'What repeats, and which paycheck pays it' },
  { to: { view: 'transactions' }, label: 'Transactions', sub: 'From your bank, with categories' },
  { to: { view: 'settings' }, label: 'Settings', sub: 'Personal info, pay rate, taxes, bank, important dates' },
];

/** Everything that isn't a tab. */
export default function MoreView() {
  const { user, signOut } = useAuth();
  const { readOnly } = useUserData();
  return (
    <>
      <ul className="nav-list card">
        {LINKS.map((l) => (readOnly && l.to.view === 'settings' ? { ...l, sub: 'Shared with you, read-only' } : l)).map((l) => (
          <li key={l.label}>
            <a href={href(l.to)}>
              <span>
                <span className="nav-list-label">{l.label}</span>
                <span className="muted small">{l.sub}</span>
              </span>
              <span aria-hidden className="chev">›</span>
            </a>
          </li>
        ))}
      </ul>
      {user && (
        <section className="card account">
          {user.photoURL && <img src={user.photoURL} alt="" referrerPolicy="no-referrer" />}
          <span className="account-name">{user.displayName ?? user.email}</span>
          <button className="ghost" onClick={signOut}>Sign out</button>
        </section>
      )}
    </>
  );
}
