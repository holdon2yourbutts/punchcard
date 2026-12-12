import { useState } from 'react';
import { assignCategory, categoryList, categoryOf, hasKeyword, keywordChoices, suggestKeyword, nearestDue, NOT_SPENDING, suggestedWords, withKeyword, type BankTxn, type BillLink, type CategorySource } from '../engine/bank';
import { useUserData } from '../data/userData';
import { settled } from '../data/store';
import { fmtDate, money } from '../ui/format';
import { href, navigate } from '../ui/route';
import ClaudeCategorize from '../ui/ClaudeCategorize';
import AutoSortedNote from '../ui/AutoSortedNote';
import ReceiptScan from '../ui/ReceiptScan';
import SplitEditor from '../ui/SplitEditor';
import { isOffBank, offBankEntries, resolveSplits, type Split } from '../engine/splits';
import ReceiptsList from '../ui/ReceiptsList';
import { hiddenFromPartner, ownTransactions, updateSharing, vendorsHiding } from '../data/sharing';

const ALL = '';
const NEW = '__new__';
const AUTO = '__auto__';
const UNLINK = '__unlink__';
/** Filter value for charges linked to bills. */
const BILLS = 'Bills';
const BILL = 'bill:';
/** Picking a category (not linking a bill): keywords apply. */
const categoryMode = (pick: string) => pick !== UNLINK && !pick.startsWith(BILL);

/**
 * Bank transactions (the last 60 days from SimpleFIN), filterable by category. Tap transactions to select them, then
 * pick a category, optionally with keywords from their descriptions so every transaction with those words (past and
 * future) follows, or link them to a bill so the bill shows what was actually paid.
 */
export default function TransactionsView({ category }: { category?: string }) {
  const { bank, bankPrefs, saveBankPrefs, budget, saveBudget, splits, receipts, sharing, partner: isPartner, peerName } = useUserData();
  /** Sharing with a partner: transactions can be hidden from her (only in accounts she can see). */
  const partner = isPartner || sharing?.partnerEmail ? peerName || 'your partner' : null;
  /** This person's own transactions: theirs to hide, split or attach receipts to (the other's are theirs). */
  const ownIds = new Set(ownTransactions(bank).map((t) => t.id));
  const isHiddenTxn = (t: BankTxn) => !!sharing && hiddenFromPartner(t, sharing.hiddenTxns);
  /** Hidden because of its vendor (Hide Vendor), rather than one by one. */
  const vendorHidden = (t: BankTxn) => !!sharing && vendorsHiding(t, sharing.hiddenVendors).length > 0;
  const [sharingBusy, setSharingBusy] = useState(false);
  /** The charge being split by hand. */
  const [splitting, setSplitting] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  /** Days folded shut. */
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [pick, setPick] = useState('');
  /** Keyword words picked for the selection; null = the suggestion. */
  const [picked, setPicked] = useState<string[] | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  /** A save that was queued offline and then turned down once back online. */
  const failLater = () => setError("That didn’t save once you were back online. Check it and try again.");

  if (!bank) {
    return (
      <section className="card">
        <a className="back-link" href={href({ view: 'home' })}>‹ Home</a>
        <h2>Transactions</h2>
        {<p className="muted">
          Connect your bank in <a href={href({ view: 'settings', section: 'bank' })}>Settings → Bank</a> to see transactions here.
        </p>}
      </section>
    );
  }

  const accountName = new Map(bank.accounts.map((a) => [a.id, a.partner ? `${a.name} (${peerName || 'partner'})` : a.name]));
  const categories = categoryList(bankPrefs);
  const q = search.trim().toLowerCase();
  const links = bankPrefs.billLinks;
  const billName = new Map(budget.bills.map((b) => [b.id, b.name || 'Unnamed bill']));
  // Receipts paid with cash or another account show among the charges, by date (not selectable: open them under Receipts).
  const offBank = offBankEntries(receipts);
  const resolved = new Map([...resolveSplits(bank.transactions, splits), ...offBank.splits]);
  const shown = [...bank.transactions, ...offBank.txns]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((t) => ({ t, ...categoryOf(t, bankPrefs), link: links[t.id] as BillLink | undefined, split: resolved.get(t.id) }))
    .filter((x) => (category === BILLS ? !!x.link : category ? (x.split ? x.split.parts.some((p) => p.category === category) : x.category === category) && !x.link : true) && (!q || x.t.description.toLowerCase().includes(q) || !!x.split?.items?.some((i) => i.name.toLowerCase().includes(q))));
  const pickedBill = pick.startsWith(BILL) ? budget.bills.find((b) => b.id === pick.slice(BILL.length)) : undefined;
  const billDues = pickedBill ? [...new Set(bank.transactions.filter((t) => selected.has(t.id)).map((t) => nearestDue(pickedBill, t.date)))] : [];
  const anyLinked = [...selected].some((id) => links[id]);
  const chosen = bank.transactions.filter((t) => selected.has(t.id));
  const wordOptions = keywordChoices(chosen);
  // Default: the keyword rule the first one already follows, else the suggested merchant word.
  const firstRule = chosen.length ? categoryOf(chosen[0], bankPrefs).keyword : undefined;
  const defaultWords = firstRule && firstRule.split(' ').every((w) => wordOptions.includes(w)) ? firstRule.split(' ') : suggestedWords(chosen);
  const words = (picked ?? defaultWords).filter((w) => wordOptions.includes(w));
  /** The keyword phrase, in description order: "" = only the selected transactions. */
  const keyword = categoryMode(pick) ? wordOptions.filter((w) => words.includes(w)).join(' ') : '';
  const matching = withKeyword(keyword, bank.transactions, chosen);
  /** Rows that change too, tinted. */
  const tinted = new Set(matching.map((t) => t.id));
  const toggleWord = (w: string) => setPicked(words.includes(w) ? words.filter((x) => x !== w) : [...words, w]);
  // In a category, a split charge counts only its part in that category.
  const out = shown.filter((x) => x.t.amount < 0).reduce((s, x) => s + (category && x.split ? x.split.parts.filter((p) => p.category === category).reduce((a, p) => a + p.amount, 0) : -x.t.amount), 0);
  const splitTxn = splitting ? bank.transactions.find((t) => t.id === splitting) : undefined;

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
    setPicked(null);
    setMessage('');
  };

  const saveLinks = async (billLinks: Record<string, BillLink>, done: string) => {
    setError('');
    try {
      await settled(saveBankPrefs({ billLinks }), failLater);
      setMessage(done);
      setSelected(new Set());
      setPicked(null);
      setPick('');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  /** The vendor the picked words name ("Also every transaction with:"), for Hide Vendor. */
  const vendor = wordOptions.filter((w) => words.includes(w)).join(' ');

  /** Hide every transaction from these vendors (keywords), now and future, or show them again. */
  const hideVendor = async (keywords: string[], hide: boolean) => {
    setSharingBusy(true);
    setError('');
    try {
      await updateSharing(hide ? { hideVendors: keywords } : { unhideVendors: keywords });
      const n = bank.transactions.filter((t) => keywords.some((k) => hasKeyword(t.description, k))).length;
      const names = keywords.map((k) => `"${k}"`).join(', ');
      setMessage(hide ? `Every ${names} transaction is hidden from ${partner}, now and future (${n} right now).` : `${names} transactions are visible to ${partner} again.`);
      setSelected(new Set());
      setPick('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSharingBusy(false);
    }
  };

  /** Hide the chosen transactions from the partner, or show them again. */
  const hideFromPartner = async (txns: BankTxn[], hide: boolean) => {
    setSharingBusy(true);
    setError('');
    try {
      const ids = txns.map((t) => t.id);
      await updateSharing(hide ? { hide: ids } : { unhide: Object.keys(sharing?.hiddenTxns ?? {}).filter((id) => ids.includes(id) || txns.some((t) => hiddenFromPartner(t, { [id]: sharing!.hiddenTxns[id] }))) });
      const n = `${txns.length} transaction${txns.length === 1 ? '' : 's'}`;
      setMessage(hide ? `${n} hidden from ${partner}.` : `${n} visible to ${partner} again.`);
      setSelected(new Set());
      setPick('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSharingBusy(false);
    }
  };

  const apply = async () => {
    const n = `${chosen.length} charge${chosen.length === 1 ? '' : 's'}`;
    if (pick === UNLINK) {
      const next = { ...links };
      for (const t of chosen) delete next[t.id];
      return saveLinks(next, `${n} unlinked from ${chosen.length === 1 ? 'its bill' : 'their bills'}.`);
    }
    if (pickedBill) {
      const next = { ...links };
      for (const t of chosen) {
        const due = nearestDue(pickedBill, t.date);
        if (!due) {
          setError(`${pickedBill.name} has no due date within six weeks of ${fmtDate(t.date)}. Check its dates in Bills & Income.`);
          return;
        }
        next[t.id] = { bill: pickedBill.id, due };
      }
      // Learn who it was paid to, so future charges from them pay the bill on their own.
      const known = pickedBill.payees ?? [];
      const learned = [...new Set(chosen.filter((t) => !known.some((p) => hasKeyword(t.description, p))).map((t) => suggestKeyword(t.description)).filter(Boolean))];
      if (learned.length) {
        await settled(saveBudget({ bills: budget.bills.map((b) => (b.id === pickedBill.id ? { ...b, payees: [...known, ...learned] } : b)) }), failLater);
      }
      return saveLinks(next, `${n} linked to ${pickedBill.name}.${learned.length ? ` From now on, "${learned.join('", "')}" charges pay it on their own.` : ''} Coming up now shows what was actually paid.`);
    }
    let target: string | null = pick;
    if (pick === NEW) {
      target = prompt('New category name')?.trim() ?? '';
      if (!target) return;
    }
    if (pick === AUTO) target = null;
    if (target === null && !confirm(keyword ? `Go back to automatic categories for these transactions, and remove the "${keyword}" rule?` : 'Go back to automatic categories for these transactions?')) return;
    setError('');
    try {
      await settled(saveBankPrefs(assignCategory(bankPrefs, chosen, target, keyword || null, bank.transactions)), failLater);
      const count = chosen.length + matching.length;
      setMessage(`${count} transaction${count === 1 ? '' : 's'} ${target ? `set to ${target}` : 'back to automatic'}${keyword ? (target ? `, and future ones with "${keyword}"` : `; the "${keyword}" rule is removed`) : ''}.`);
      setSelected(new Set());
      setPicked(null);
      setPick('');
    } catch (e) {
      console.error(e);
      setError("Couldn't save. Check your connection and try again.");
    }
  };

  // Group by date, newest first (transactions arrive sorted).
  const days: { date: string; items: typeof shown }[] = [];
  for (const x of shown) {
    const last = days.at(-1);
    if (last && last.date === x.t.date) last.items.push(x);
    else days.push({ date: x.t.date, items: [x] });
  }

  return (
    <>
      <section className="card">
        <a className="back-link" href={href({ view: 'home' })}>‹ Home</a>
        <h2>Transactions</h2>
        <div className="row">
          <label>
            Category
            <select value={category ?? ALL} onChange={(e) => navigate({ view: 'transactions', category: e.target.value || undefined })}>
              <option value={ALL}>All</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
              <option value={BILLS}>Linked to bills</option>
            </select>
          </label>
          <label>
            Search
            <input type="search" value={search} placeholder="e.g. Safeway" onChange={(e) => setSearch(e.target.value)} />
          </label>
        </div>
        <p className="muted small">
          {shown.length} transaction{shown.length === 1 ? '' : 's'}
          {out > 0 && ` · ${money(out)} out`} · last 60 days.{` Tap transactions to select them, then set a category or the bill they pay${partner ? ', or hide them from your partner' : ''}.`}
        </p>
        {bankPrefs.autoSorted && bankPrefs.autoSorted.items.length > 0 && (
          <AutoSortedNote
            sorted={bankPrefs.autoSorted}
            onUndo={(keyword) => {
              const items = bankPrefs.autoSorted!.items.filter((x) => x.keyword !== keyword);
              saveBankPrefs({ ...assignCategory(bankPrefs, [], null, keyword, bank.transactions), autoSorted: items.length ? { ...bankPrefs.autoSorted!, items } : null })
                .then(() => setMessage(`Undid "${keyword}". Those transactions are back on the automatic guess.`), () => setError("Couldn't save. Check your connection and try again."));
            }}
            onDismiss={() => saveBankPrefs({ autoSorted: null }).catch(() => setError("Couldn't save. Check your connection and try again."))}
          />
        )}
        {(
          <>
            <ClaudeCategorize txns={bank.transactions} onDone={(m) => { setError(''); setMessage(m); }} />
            <ReceiptScan onDone={(m) => { setError(''); setMessage(m); }} />
            <ReceiptsList onDone={(m) => { setError(''); setMessage(m); }} />
          </>
        )}
        {splitTxn && (
          <SplitEditor
            key={splitTxn.id}
            txn={splitTxn}
            split={resolved.get(splitTxn.id)}
            category={categoryOf(splitTxn, bankPrefs).category}
            onDone={(m) => { setError(''); setMessage(m); setSplitting(null); }}
            onCancel={() => setSplitting(null)}
          />
        )}
        {message && <p className="status saved">✓ {message}</p>}
        {error && <p className="warn">{error}</p>}
        {!shown.length && <p className="muted">No transactions{category ? ` in ${category}` : ''}{q ? ` matching "${search}"` : ''}.</p>}

        {days.length > 1 && (
          <p className="small txn-fold-all">
            <button type="button" className="code-link" onClick={() => setClosed(closed.size ? new Set() : new Set(days.map((d) => d.date)))}>
              {closed.size ? 'Expand all days' : 'Collapse all days'}
            </button>
          </p>
        )}
        {days.map((d) => {
          const dayOut = d.items.reduce((s, x) => s + (x.t.amount < 0 ? -x.t.amount : 0), 0);
          const dayIn = d.items.reduce((s, x) => s + (x.t.amount > 0 ? x.t.amount : 0), 0);
          const picked = d.items.filter((x) => selected.has(x.t.id)).length;
          return (
          <details
            key={d.date}
            className="txn-day"
            open={!closed.has(d.date)}
            onToggle={(e) => {
              const open = e.currentTarget.open;
              if (open === !closed.has(d.date)) return;
              const next = new Set(closed);
              if (open) next.delete(d.date);
              else next.add(d.date);
              setClosed(next);
            }}
          >
            <summary className="txn-date">
              <span>{fmtDate(d.date)}</span>
              <span className="txn-day-sum">
                {d.items.length} · {dayOut > 0 && `−${money(dayOut)}`}{dayOut > 0 && dayIn > 0 && ' '}{dayIn > 0 && `+${money(dayIn)}`}
                {picked > 0 && <strong> · {picked} selected</strong>}
              </span>
              <span className="fold-arrow" aria-hidden>›</span>
            </summary>
            <ul className="txnlist">
              {d.items.map(({ t, category: c, source, keyword: k, link, split }) => (
                <TxnRow key={t.id} t={t} split={split} category={c} source={source} keyword={k} bill={link ? `${billName.get(link.bill) ?? 'Removed bill'} · due ${fmtDate(link.due)}` : undefined} account={accountName.get(t.account) ?? ''} checked={selected.has(t.id)} similar={tinted.has(t.id)} onToggle={() => toggle(t.id)} hidden={partner ? (vendorHidden(t) ? 'vendor' : isHiddenTxn(t) ? 'one' : false) : false} />
              ))}
            </ul>
          </details>
          );
        })}
      </section>

      {selected.size > 0 && (
        <div className="txn-actions" role="region" aria-label="Set category">
          <div className="txn-actions-inner">
            <strong>{selected.size} selected</strong>
            <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Category or bill">
              <option value="" disabled>Category or bill…</option>
              <optgroup label="Category">
                {categories.map((c) => <option key={c} value={c}>{c === NOT_SPENDING ? `${c} (transfer, card payment)` : c}</option>)}
                <option value={NEW}>New category…</option>
                <option value={AUTO}>Automatic (clear my choice)</option>
              </optgroup>
              {(budget.bills.length > 0 || anyLinked) && (
                <optgroup label="Pays a bill">
                  {budget.bills.map((b) => <option key={b.id} value={BILL + b.id}>{b.name || 'Unnamed bill'}</option>)}
                  {anyLinked && <option value={UNLINK}>Unlink from bill</option>}
                </optgroup>
              )}
            </select>
            {pickedBill ? (
              <p className="muted small">
                {billDues.includes(null)
                  ? `${pickedBill.name} has no due date near ${chosen.length === 1 ? 'this charge' : 'some of these'}.`
                  : `Pays ${pickedBill.name} due ${billDues.map((d) => fmtDate(d!)).join(', ')}${chosen.length > 1 && billDues.length === 1 ? ' (added together)' : ''}.`}
              </p>
            ) : categoryMode(pick) && (
              <div className="keywords">
                <span className="muted small">
                  {wordOptions.length ? 'Also every transaction with:' : 'These have no words in common, so only they change.'}
                </span>
                {wordOptions.length > 0 && (
                  <div className="chips">
                    {wordOptions.map((w) => (
                      <button key={w} type="button" className={`chip${words.includes(w) ? ' on' : ''}`} aria-pressed={words.includes(w)} onClick={() => toggleWord(w)}>
                        {w}
                      </button>
                    ))}
                  </div>
                )}
                {wordOptions.length > 0 && (
                  <span className="muted small">
                    {keyword
                      ? `"${keyword}": ${matching.length} more transaction${matching.length === 1 ? '' : 's'} now, and future ones.`
                      : 'No words picked: only the selected transactions change.'}
                  </span>
                )}
              </div>
            )}
            {chosen.length === 1 && chosen[0].amount < 0 && ownIds.has(chosen[0].id) && (
              <p className="small">
                <button type="button" className="code-link" onClick={() => { setSplitting(chosen[0].id); setSelected(new Set()); setPick(''); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
                  {resolved.has(chosen[0].id) ? 'Edit this charge’s split…' : 'Split this charge across categories…'}
                </button>
              </p>
            )}
            <div className="row-buttons">
              <button onClick={apply} disabled={!pick}>Apply</button>
              {partner && chosen.every((t) => ownIds.has(t.id)) && (() => {
                const anyHidden = chosen.some(isHiddenTxn);
                const covering = [...new Set(chosen.flatMap((t) => vendorsHiding(t, sharing!.hiddenVendors)))];
                return (
                  <>
                    <button className="ghost" disabled={sharingBusy} onClick={() => hideFromPartner(chosen, !anyHidden)}>
                      {`${anyHidden ? 'Unhide' : 'Hide'} Transaction${chosen.length === 1 ? '' : 's'}`}
                    </button>
                    {covering.length > 0 ? (
                      <button className="ghost" disabled={sharingBusy} onClick={() => hideVendor(covering, false)}>Unhide Vendor</button>
                    ) : (
                      vendor && <button className="ghost" disabled={sharingBusy} onClick={() => hideVendor([vendor], true)} title={`Every transaction with "${vendor}", now and future`}>Hide Vendor</button>
                    )}
                  </>
                );
              })()}
              <button className="ghost" onClick={() => setSelected(new Set())}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

function TxnRow({ t, split, category, source, keyword, bill, account, checked, similar, onToggle, hidden = false }: {
  /** Hidden from the partner (shown only to the owner): by itself, or with every transaction from its vendor. */
  hidden?: false | 'one' | 'vendor';
  keyword?: string;
  split?: Split;
  /** Will change along with the selection. */
  similar: boolean;
  t: BankTxn;
  /** The bill it pays, when linked. */
  bill?: string;
  category: string;
  source: CategorySource;
  account: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <li className={checked ? 'selected' : similar ? 'similar' : ''}>
      <label className="txn">
        <input type="checkbox" checked={checked} onChange={onToggle} disabled={isOffBank(t)} title={isOffBank(t) ? 'Paid outside your bank accounts: open it under the receipts above' : undefined} />
        <span className="flow-main">
          <span className="flow-label">{t.description}</span>
          <span className="muted small">
            {bill ? <>Pays <strong className="linked-bill">{bill}</strong></> : split ? <>Split{split.source === 'receipt' ? ' (receipt)' : ''}: {split.parts.map((p) => `${p.category} ${money(p.amount)}`).join(' · ')}</> : category}
            {!bill && !split && (source === 'guess' ? ' (guess)' : source === 'keyword' ? ` ("${keyword}")` : '')}
            {account && ` · ${account}`}
            {t.pending && ' · pending'}
            {hidden && <span className="badge"> · Hidden{hidden === 'vendor' ? ' (vendor)' : ''}</span>}
          </span>
        </span>
        <span className={`flow-amount${t.amount > 0 ? ' up' : ''}`}>{t.amount > 0 ? '+' : '−'}{money(Math.abs(t.amount))}</span>
      </label>
    </li>
  );
}
