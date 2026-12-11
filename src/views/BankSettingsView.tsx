import { useState } from 'react';
import { connectBank, disconnectBank, syncBank } from '../data/bankApi';
import { ACCOUNT_ROLES, accountRoles, roleLabel, STATEMENT_DAYS, type AccountRole, type CardPlan } from '../engine/accounts';
import { useUserData } from '../data/userData';
import { money } from '../ui/format';
import Fold from '../ui/Fold';
import { href } from '../ui/route';

const when = (ms: number) =>
  new Date(ms).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

/**
 * Connect a bank through SimpleFIN Bridge: paste a setup token, and the server (Cloud Functions) trades it for a
 * private access link that never comes back to the device. Balances and transactions refresh every morning.
 */
export default function BankSettingsView() {
  const { bankAll: bank, bankPrefs, saveBankPrefs } = useUserData();
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState<'' | 'connect' | 'sync' | 'disconnect'>('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const run = async (kind: typeof busy, work: () => Promise<string>) => {
    setBusy(kind);
    setMessage('');
    setError('');
    try {
      setMessage(await work());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy('');
    }
  };

  const connect = () =>
    run('connect', async () => {
      await connectBank(token);
      setToken('');
      return 'Connected.';
    });
  const refresh = () =>
    run('sync', async () => {
      const r = await syncBank();
      return r.skipped && r.nextAt ? `Refreshed under an hour ago. SimpleFIN allows about one refresh an hour; try after ${when(r.nextAt)}.` : 'Refreshed.';
    });
  const disconnect = () => {
    if (!confirm('Disconnect your bank? Punchcard forgets the access link and the downloaded balances and transactions.')) return;
    run('disconnect', async () => {
      await disconnectBank();
      // Forget roles for this connection's accounts only (the other person's stay).
      const mine = new Set((bank?.accounts ?? []).map((a) => a.id));
      await saveBankPrefs({ checkingAccount: null, accountRoles: Object.fromEntries(Object.entries(bankPrefs.accountRoles ?? {}).filter(([id]) => !mine.has(id))) });
      return 'Disconnected. Also remove Punchcard from the apps list at bridge.simplefin.org.';
    });
  };

  const roles = accountRoles(bankPrefs, bank?.accounts ?? []);
  const setRole = (id: string, role: AccountRole | '') => {
    // The first time, keep the old checking pick as Everyday.
    const next: Record<string, AccountRole> = Object.fromEntries([...roles].filter((e): e is [string, AccountRole] => !!e[1]));
    if (role) next[id] = role;
    else delete next[id];
    saveBankPrefs({ accountRoles: next }).catch(() => setError("Couldn't save. Check your connection and try again."));
  };
  const counts = ACCOUNT_ROLES.filter((r) => r.value !== 'ignore')
    .map((r) => [r.value, [...roles.values()].filter((x) => x === r.value).length] as const)
    .filter(([, n]) => n > 0)
    .map(([r]) => roleLabel(r));
  const summary = !bank
    ? 'Not connected'
    : bank.revoked
      ? 'Needs reconnecting'
      : `${bank.accounts.length} account${bank.accounts.length === 1 ? '' : 's'}${counts.length ? ` · ${counts.join(', ')}` : ''}`;
  const hasEveryday = [...roles.values()].includes('everyday');
  const cardAccounts = (bank?.accounts ?? []).filter((a) => roles.get(a.id) === 'card');
  const plans = bankPrefs.cardPlans ?? {};
  const setPlan = (id: string, patch: Partial<CardPlan>) => {
    setError('');
    const next = { ...plans[id], ...patch };
    // Firestore rejects undefined: leave unset fields out.
    const clean = Object.fromEntries(Object.entries(next).filter((e) => e[1] !== undefined)) as CardPlan;
    saveBankPrefs({ cardPlans: { ...plans, [id]: clean } }).catch(() => setError("Couldn't save. Check your connection and try again."));
  };

  return (
    <Fold card title="Bank connection" summary={summary}>
      <div className="about-bank small">
        <p>
          <strong>How it works:</strong> Punchcard connects through <strong>SimpleFIN Bridge</strong>, an independent service that links to your
          banks and credit unions and shares balances and transactions, read-only. You sign in to your banks at SimpleFIN, never in Punchcard, so
          Punchcard never sees your bank logins and can't move money.
        </p>
        <p className="muted">
          Add or remove banks, fix a bank that needs signing in again, or turn off Punchcard's access in your SimpleFIN account. Changes show up
          here at the next refresh.
        </p>
        <a className="button-link" href="https://bridge.simplefin.org" target="_blank" rel="noreferrer">Open SimpleFIN Bridge ↗</a>
      </div>
      {!bank ? (
        <>
          <p className="muted small">
            See your real balance on Coming up, have bills tick themselves off when they clear, confirm paychecks landed, and see what you spend
            outside bills. Read-only: nothing can move money.
          </p>
          <ol className="small steps">
            <li>
              At <a href="https://bridge.simplefin.org" target="_blank" rel="noreferrer">bridge.simplefin.org</a>, connect your bank, then make a{' '}
              <strong>setup token</strong> for a new app.
            </li>
            <li>Paste the token here and connect. It works once.</li>
          </ol>
          <label>
            Setup token
            <textarea className="token" rows={3} value={token} onChange={(e) => setToken(e.target.value)} placeholder="aHR0cHM6Ly9i…" spellCheck={false} autoComplete="off" />
          </label>
          <div className="row-buttons">
            <button onClick={connect} disabled={!token.trim() || !!busy}>{busy === 'connect' ? 'Connecting…' : 'Connect'}</button>
          </div>
          <p className="muted small">
            Punchcard's server trades the token for a private access link and keeps it there; it never comes back to this device.
          </p>
        </>
      ) : (
        <>
          {bank.errors.map((e) => <p className="warn" key={e}>{e}</p>)}
          <table className="accounts">
            <thead><tr><th>Account</th><th className="num">Balance</th><th>Used for</th></tr></thead>
            <tbody>
              {bank.accounts.map((a) => (
                <tr key={a.id}>
                  <td>
                    {a.name}
                    {a.institution && <span className="muted small"> · {a.institution}</span>}
                  </td>
                  <td className="num">
                    {money(a.balance)}
                    {a.available !== null && a.available !== a.balance && <div className="muted small">{money(a.available)} available</div>}
                  </td>
                  <td>
                    <select value={roles.get(a.id) ?? ''} onChange={(e) => setRole(a.id, e.target.value as AccountRole | '')} aria-label={`What ${a.name} is for`}>
                      <option value="">Other</option>
                      {ACCOUNT_ROLES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!hasEveryday && bank.accounts.length > 0 && <p className="muted small">Set your Everyday account (where paychecks land) to see what's free until payday.</p>}
          {cardAccounts.length > 0 && (
            <div className="card-plans">
              <h3>Credit card payments</h3>
              <p className="muted small">
                Only a payment due before your next paycheck comes off Free until payday. The bank doesn't share statements, so the statement balance is
                estimated: what you owe now, less purchases since the statement closed (about {STATEMENT_DAYS} days before the due date).
              </p>
              {cardAccounts.map((a) => {
                const p = plans[a.id] ?? {};
                return (
                  <div className="card-plan" key={a.id}>
                    <strong>{a.name}</strong>
                    <label>
                      Payment due
                      <select value={p.dueDay ?? ''} onChange={(e) => setPlan(a.id, { dueDay: e.target.value ? Number(e.target.value) : undefined })}>
                        <option value="">Not set (whole balance counts now)</option>
                        {Array.from({ length: 31 }, (_, i) => i + 1).map((d) => (
                          <option key={d} value={d}>{d === 31 ? 'Last day of the month' : `The ${d}${d === 1 || d === 21 ? 'st' : d === 2 || d === 22 ? 'nd' : d === 3 || d === 23 ? 'rd' : 'th'}`}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      You pay
                      <select value={p.pays ?? 'statement'} onChange={(e) => setPlan(a.id, { pays: e.target.value as CardPlan['pays'] })}>
                        <option value="statement">The statement balance</option>
                        <option value="full">The full balance</option>
                        <option value="fixed">A set amount</option>
                      </select>
                    </label>
                    {p.pays === 'fixed' && (
                      <label>
                        Amount
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="1"
                          defaultValue={p.amount ?? ''}
                          onBlur={(e) => setPlan(a.id, { amount: Number(e.target.value) > 0 ? Number(e.target.value) : undefined })}
                        />
                      </label>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          <dl className="roles small">
            {ACCOUNT_ROLES.map((r) => (
              <div key={r.value}><dt>{r.label}</dt><dd className="muted">{r.hint}</dd></div>
            ))}
            <div><dt>Other</dt><dd className="muted">Transactions count as spending; the balance isn't used.</dd></div>
          </dl>
          <p className="muted small">
            Updated {bank.syncedAt ? when(bank.syncedAt) : 'never'} · refreshes every morning · last 60 days of transactions
          </p>
          <p className="small"><a href={href({ view: 'transactions' })}>See transactions and set categories</a></p>
          <label className="check">
            <input
              type="checkbox"
              checked={bankPrefs.autoSort}
              onChange={(e) => saveBankPrefs({ autoSort: e.target.checked }).catch(() => setError("Couldn't save. Check your connection and try again."))}
            />
            Sort new merchants with Claude each morning
          </label>
          <p className="muted small">
            After the morning refresh, merchants still on an automatic guess go to Claude once each. It never changes a category you set.
            Most mornings there's nothing new, so it costs a few cents a month.
          </p>
          <div className="row-buttons">
            <button className="ghost" onClick={refresh} disabled={!!busy}>{busy === 'sync' ? 'Refreshing…' : 'Refresh now'}</button>
            <button className="ghost" onClick={disconnect} disabled={!!busy}>{busy === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}</button>
          </div>
        </>
      )}
      {error && <p className="warn">{error}</p>}
      {message && <p className="status saved">✓ {message}</p>}
    </Fold>
  );
}
