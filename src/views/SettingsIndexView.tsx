import type { ReactNode } from 'react';
import { useUserData } from '../data/userData';
import { nextOccurrence } from '../engine/importantDates';
import { hasHousehold } from '../engine/household';
import { rateOn, sortRates } from '../engine/rates';
import { FoldSolo } from '../ui/foldSolo';
import { pushEnabledHere } from '../data/push';
import { fmtDate, money } from '../ui/format';
import { href, SETTINGS_LABELS as SECTION_LABELS, type SettingsSection } from '../ui/route';
import BankSettingsView from './BankSettingsView';
import ImportantDatesView from './ImportantDatesView';
import NotificationsView from './NotificationsView';
import SharingView from './SharingView';
import PersonalInfoView from './PersonalInfoView';
import PaycheckSettingsView from './PaycheckSettingsView';
import SettingsView from './SettingsView';
import TaxSettingsView from './TaxSettingsView';

const SCREENS: Record<SettingsSection, () => ReactNode> = {
  personal: () => <PersonalInfoView />,
  pay: () => <SettingsView />,
  paycheck: () => <PaycheckSettingsView />,
  taxes: () => <TaxSettingsView />,
  bank: () => <BankSettingsView />,
  dates: () => <ImportantDatesView />,
  notifications: () => <NotificationsView />,
  sharing: () => <SharingView />,
};

/** Settings: a short list; each section opens on its own screen. */
export default function SettingsIndexView({ section }: { section?: SettingsSection }) {
  const { rates, tax, bank, budget, env, readOnly, sharing } = useUserData();
  // A partner's Settings is just who shares with her.
  if (readOnly) return <SharingView />;
  if (section) return <FoldSolo.Provider value>{SCREENS[section]()}</FoldSolo.Provider>;

  const next = (budget.dates ?? []).map((d) => nextOccurrence(d, env.today)).filter((d): d is string => !!d).sort()[0];
  const kids = budget.household?.kids.length ?? 0;
  const subs: Record<SettingsSection, string> = {
    personal: hasHousehold(budget.household) ? (kids ? `${kids} child${kids === 1 ? '' : 'ren'}` : 'Filled in') : 'Family and ages, for better advice',
    pay: `${money(rateOn(sortRates(rates), env.today))}/hr`,
    paycheck: budget.paycheckDayEarly ? 'Deposited a day early' : 'Deposited on payday',
    taxes: tax?.showTakeHome !== false && tax ? 'Take-home shown' : 'Not set up: gross pay only',
    bank: !bank ? 'Not connected' : bank.revoked ? 'Needs reconnecting' : 'Connected',
    sharing: sharing?.partnerEmail ? `With ${sharing.partnerEmail}` : 'Read-only view for your partner',
    notifications: pushEnabledHere() ? 'On for this phone' : 'Bills, paychecks, missed punches',
    dates: budget.dates?.length ? `${budget.dates.length} date${budget.dates.length === 1 ? '' : 's'}${next ? ` · next ${fmtDate(next)}` : ''}` : 'Birthdays, anniversaries, holidays',
  };
  return (
    <ul className="nav-list card">
      {(Object.keys(SECTION_LABELS) as SettingsSection[]).map((s) => (
        <li key={s}>
          <a href={href({ view: 'settings', section: s })}>
            <span>
              <span className="nav-list-label">{SECTION_LABELS[s]}</span>
              <span className="muted small">{subs[s]}</span>
            </span>
            <span aria-hidden className="chev">›</span>
          </a>
        </li>
      ))}
    </ul>
  );
}
