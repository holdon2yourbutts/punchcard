import { useState } from 'react';
import { setPartner, updateSharing } from '../data/sharing';
import { useUserData } from '../data/userData';
import Fold from '../ui/Fold';
import { href } from '../ui/route';
import { money } from '../ui/format';

/**
 * Sharing with a partner (functions/sharing.js). The owner names her Google account and picks which accounts she sees;
 * single transactions are hidden from Transactions. A partner sees who shares with her, read-only.
 */
export default function SharingView() {
  const { readOnly, sharing, bankAll } = useUserData();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  if (readOnly) {
    return (
      <section className="card">
        <h2>Shared with you</h2>
        <p>You're seeing someone's finances read-only: paychecks, bills, balances and the transactions they share with you. Nothing can be changed from this phone.</p>
        <p className="muted small">Ask Claude is your own: your conversations are private to you, and Claude sees only what's shared with you.</p>
      </section>
    );
  }

  const partner = sharing?.partnerEmail ?? null;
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
  const invite = () => run(() => setPartner(email.trim()), `Shared with ${email.trim()}. She signs in to Punchcard with that Google account.`).then(() => setEmail(''));
  const stop = () => {
    if (!confirm(`Stop sharing with ${partner}? Her app stops showing your finances right away. Her own Ask Claude chats stay hers.`)) return;
    void run(() => setPartner(null), 'Sharing stopped.');
  };
  const setAccount = (id: string, on: boolean) => run(() => updateSharing({ accounts: { [id]: on } }), on ? 'She can see that account now.' : 'That account is hidden from her now.');
  const vendors = sharing?.hiddenVendors ?? [];
  const showVendor = (k: string) => run(() => updateSharing({ unhideVendors: [k] }), `"${k}" transactions are visible to her again.`);
  const unhideAll = () => run(() => updateSharing({ unhide: Object.keys(sharing?.hiddenTxns ?? {}) }), 'Every hidden transaction is visible to her again.');

  return (
    <>
      <Fold card title="Partner" summary={partner ?? 'Not shared'}>
        {partner ? (
          <>
            <p>
              Shared with <strong>{partner}</strong>, read-only.
            </p>
            <p className="muted small">
              She sees your paychecks, schedule, bills and budgets, and the accounts switched on below. She can't change anything. She has her own Ask
              Claude, with its own daily limit; neither of you can see the other's chats.
            </p>
            <button className="ghost" onClick={stop} disabled={busy}>Stop sharing</button>
          </>
        ) : (
          <>
            <p className="muted small">
              Give your partner a read-only view of your finances on her own phone. She signs in with her Google account; you choose which bank accounts she
              sees.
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

      {partner && (
        <Fold card title="Accounts she sees" summary={`${accounts.filter((a) => sharing?.accounts[a.id]).length} of ${accounts.length}`}>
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
              ? `${hiddenCount} transaction${hiddenCount === 1 ? '' : 's'} hidden from her. `
              : 'To hide single transactions, select them in Transactions and tap Hide Transaction. '}
            {hiddenCount > 0 && <button type="button" className="code-link" onClick={unhideAll} disabled={busy}>Show them all again</button>}
          </p>
          {vendors.length > 0 ? (
            <>
              <p className="muted small">Vendors hidden from her: every transaction with these words, now and future.</p>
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
