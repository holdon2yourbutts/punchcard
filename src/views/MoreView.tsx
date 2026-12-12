import { useAuth } from '../auth/useAuth';
import { useUserData } from '../data/userData';
import { upcomingDates } from '../engine/importantDates';
import Fold from '../ui/Fold';
import { fmtDate, money } from '../ui/format';
import { href, type Route } from '../ui/route';

const LINKS: { to: Route; label: string; sub: string }[] = [
  { to: { view: 'flow' }, label: 'Cash flow', sub: 'Each month’s paychecks and bills, with your balance after each' },
  { to: { view: 'bills' }, label: 'Bills & income', sub: 'What repeats, and which paycheck pays it' },
  { to: { view: 'transactions' }, label: 'Transactions', sub: 'From your bank, with categories' },
  { to: { view: 'inbox' }, label: 'Inbox', sub: 'What your partner sent you: Claude conversations and budget plans' },
  { to: { view: 'settings' }, label: 'Settings', sub: 'Personal info, pay rate, taxes, bank, important dates' },
];

/** A partner's More: the household's money pages, and her own settings. */
const PARTNER_LINKS: { to: Route; label: string; sub: string }[] = [
  { to: { view: 'flow' }, label: 'Cash flow', sub: 'Each month’s paychecks and bills, with the balance after each' },
  { to: { view: 'bills' }, label: 'Bills & income', sub: 'What repeats, and which paycheck pays it' },
  { to: { view: 'transactions' }, label: 'Transactions', sub: 'Yours and the shared accounts, with categories' },
  { to: { view: 'inbox' }, label: 'Inbox', sub: 'What was sent to you: Claude conversations and budget plans' },
  { to: { view: 'settings' }, label: 'Settings', sub: 'Your bank, sharing, personal info, important dates' },
];

/** Birthdays, anniversaries and holidays coming in the next year, read-only. */
function UpcomingDates() {
  const { budget, env } = useUserData();
  const list = upcomingDates(budget.dates ?? [], env.today).slice(0, 8);
  if (!list.length) return null;
  return (
    <Fold card title="Important dates" summary={`Next: ${list[0].date.name}, ${fmtDate(list[0].on)}`}>
      <ul className="flowlist">
        {list.map((u) => (
          <li key={`${u.date.id}${u.on}`}>
            <span className="flow-main">
              <span className="flow-label">{u.date.name}</span>
              <span className="muted small">{fmtDate(u.on)} · {u.daysAway === 0 ? 'today' : `in ${u.daysAway} day${u.daysAway === 1 ? '' : 's'}`}</span>
            </span>
            {u.date.amount ? <span className="flow-amount">{money(u.date.amount)}</span> : null}
          </li>
        ))}
      </ul>
    </Fold>
  );
}

/** Everything that isn't a tab. */
export default function MoreView() {
  const { user, signOut } = useAuth();
  const { partner: readOnly, sharing, peerUid } = useUserData();
  return (
    <>
      <ul className="nav-list card">
        {(readOnly ? PARTNER_LINKS : LINKS.filter((l) => l.to.view !== 'inbox' || !!sharing?.partnerEmail || !!peerUid)).map((l) => (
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
      {readOnly && <UpcomingDates />}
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
