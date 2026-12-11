import { useState } from 'react';
import { setPartner, updateSharing } from '../data/sharing';
import { useUserData } from '../data/userData';
import Fold from '../ui/Fold';
import { href } from '../ui/route';
import { money } from '../ui/format';

/**
 * The household (functions/sharing.js). The owner names their partner's Google account; then each of them chooses
 * which of their own accounts the other sees, and hides single transactions (Transactions → Hide Transaction) or
 * vendors. The budget, bills and income are shared either way.
 */
export default function SharingView() {
  const { partner: isPartner, sharing, bankAll, peerName } = useUserData();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  /** Who the other person is: the owner (for her), or the partner's email (for the owner). */
  const partner = isPartner ? peerName : (sharing?.partnerEmail ?? null);
  const them = isPartner ? peerName : 'her';
  const cap = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);
  const accounts = bankAll && !bankAll.revoked ? bankAll.accounts : [];
  const hiddenCount = Object.keys(sharing?.hiddenTxns ?? {}).length;
  const run = async (what: () => Promise<void>, done: string) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await what();
      setMessage(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const invite = () => run(() => setPartner(email.trim()), `Shared with ${email.trim()}. She signs in to Punchcard with that Google account, and her app joins your household.`).then(() => setEmail(''));
  const stop = () => {
    if (!confirm(`Stop sharing with ${partner}? Her app stops showing your finances right away. Her own Ask Claude chats stay hers.`)) return;
    void run(() => setPartner(null), 'Sharing stopped.');
  };
  const setAccount = (id: string, on: boolean) => run(() => updateSharing({ accounts: { [id]: on } }), on ? `${cap(them)} can see that account now.` : `That account is hidden from ${them} now.`);
  const vendors = sharing?.hiddenVendors ?? [];
  const showVendor = (k: string) => run(() => updateSharing({ unhideVendors: [k] }), `"${k}" transactions are visible to ${them} again.`);
  const unhideAll = () => run(() => updateSharing({ unhide: Object.keys(sharing?.hiddenTxns ?? {}) }), `Every hidden transaction is visible to ${them} again.`);

  return (
    <>
      {isPartner ? (
        <section className="card">
          <h2>Household with {peerName}</h2>
          <p className="muted small">
            You share the budget, bills and income with {peerName}, and both of you can change them. {peerName}'s hours, schedule, pay rate and taxes are
            changed from their phone. Below, choose which of your own accounts {peerName} sees. Your Ask Claude chats stay private to you.
          </p>
        </section>
      ) : (
      <Fold card title="Partner" summary={partner ?? 'Not shared'}>
        {partner ? (
          <>
            <p>
              Sharing the household with <strong>{partner}</strong>.
            </p>
            <p className="muted small">
              You both change the budget, bills, income and categories. She can add her own income and connect her own bank, and she sees your paychecks
              and schedule (not change them) and the accounts you switch on below; you see the accounts she shares. Each of you has your own Ask Claude,
              with its own daily limit, and neither can see the other's chats.
            </p>
            <button className="ghost" onClick={stop} disabled={busy}>Stop sharing</button>
          </>
        ) : (
          <>
            <p className="muted small">
              Run the budget together: your partner signs in with her Google account on her own phone, adds her income, can connect her own bank, and you
              both plan and track spending. Each of you chooses which of your own accounts the other sees.
            </p>
            <div className="row">
              <label>
                Her Google account
                <input type="email" inputMode="email" autoComplete="off" value={email} placeholder="name@gmail.com" onChange={(e) => setEmail(e.target.value)} />
              </label>
            </div>
            <button onClick={invite} disabled={busy || !email.includes('@')}>{busy ? 'Sharing…' : 'Share'}</button>
          </>
        )}
      </Fold>

      )}

      {partner && (
        <Fold card title={isPartner ? `Accounts ${peerName} sees` : 'Accounts she sees'} summary={`${accounts.filter((a) => sharing?.accounts[a.id]).length} of ${accounts.length}`}>
          {accounts.length ? (
            <>
              <p className="muted small">Balances and transactions. New accounts start hidden. Bills, paychecks and budgets show either way.</p>
              {accounts.map((a) => (
                <label className="check" key={a.id}>
                  <input type="checkbox" checked={!!sharing?.accounts[a.id]} disabled={busy} onChange={(e) => setAccount(a.id, e.target.checked)} />
                  <span>
                    {a.name}
                    <span className="muted small"> · {a.institution} · {money(a.balance)}</span>
                  </span>
                </label>
              ))}
            </>
          ) : (
            <p className="muted">No bank connected. <a href={href({ view: 'settings', section: 'bank' })}>Connect one</a> to share accounts.</p>
          )}
          <p className="muted small">
            {hiddenCount
              ? `${hiddenCount} transaction${hiddenCount === 1 ? '' : 's'} hidden from ${them}. `
              : 'To hide single transactions, select them in Transactions and tap Hide Transaction. '}
            {hiddenCount > 0 && <button type="button" className="code-link" onClick={unhideAll} disabled={busy}>Show them all again</button>}
          </p>
          {vendors.length > 0 ? (
            <>
              <p className="muted small">Vendors hidden from {them}: every transaction with these words, now and future.</p>
              <ul className="flowlist">
                {vendors.map((k) => (
                  <li key={k}>
                    <span className="flow-main"><span className="flow-label">"{k}"</span></span>
                    <button type="button" className="ghost" onClick={() => showVendor(k)} disabled={busy}>Show again</button>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p className="muted small">To hide a vendor (every charge from it, now and future), select one of its transactions and tap Hide Vendor.</p>
          )}
        </Fold>
      )}
      {message && <p className="status saved">✓ {message}</p>}
      {error && <p className="warn">{error}</p>}
    </>
  );
}
