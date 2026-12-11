// Sharing with a partner (functions/sharing.js): who shares with this account, the owner's sharing settings, and the
// partner's read-only bank copy (shared accounts only, hidden transactions removed).
import { doc, onSnapshot } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import type { BankSnapshot } from '../engine/bank';
import type { Splits } from '../engine/splits';
import { db, functions } from '../firebase';
import { bankFromDoc, isMap, splitFrom, str } from './parse';
import { localToday } from '../engine/dates';
import { hasKeyword } from '../engine/bank';

export interface Share {
  /** The uid whose finances this account may view. */
  owner: string;
  ownerEmail: string;
  /** Their Google name (empty on shares made before names were kept). */
  ownerName: string;
}

/** Who shares with `email` (read-only), or null. `fromCache`: the answer came from the device, not the server yet. */
export function watchShareFor(email: string, onData: (s: Share | null, fromCache: boolean) => void, onError: (e: Error) => void) {
  return onSnapshot(
    doc(db, 'shares', email.toLowerCase()),
    { includeMetadataChanges: true },
    (snap) => {
      const d = snap.data();
      onData(d && typeof d.owner === 'string' ? { owner: d.owner, ownerEmail: str(d.ownerEmail), ownerName: str(d.ownerName) } : null, snap.metadata.fromCache);
    },
    onError,
  );
}

/** The partner's bank: the owner's shared copy and the splits of what's in it. */
export function watchSharedBank(owner: string, onData: (bank: BankSnapshot | null, splits: Splits) => void, onError: (e: Error) => void) {
  return onSnapshot(
    doc(db, 'users', owner, 'shared', 'bank'),
    (snap) => {
      const d = snap.data();
      if (!d || d.none) return onData(null, {});
      const splits = isMap(d.splits) ? Object.fromEntries(Object.entries(d.splits).flatMap(([id, s]) => { const x = splitFrom(id, s); return x ? [[id, x]] : []; })) : {};
      onData(bankFromDoc(d), splits);
    },
    onError,
  );
}

export interface HiddenTxn {
  account: string;
  amount: number;
  posted: number;
  pending: boolean;
}

export interface SharingSettings {
  /** The owner's partner (set by the owner, so only on the owner's settings). */
  partnerEmail: string | null;
  /** Her uid and name, once her app has opened (functions/sharing.js shareJoin). */
  partnerUid: string | null;
  partnerName: string;
  /** Accounts whose balances and transactions she sees. */
  accounts: Record<string, boolean>;
  /** Transactions hidden from her, by id. */
  hiddenTxns: Record<string, HiddenTxn>;
  /** Vendor keywords: every transaction with all of a keyword's words is hidden from her, now and future. */
  hiddenVendors: string[];
}

export const NO_SHARING: SharingSettings = { partnerEmail: null, partnerUid: null, partnerName: '', accounts: {}, hiddenTxns: {}, hiddenVendors: [] };

export function watchSharing(uid: string, onData: (s: SharingSettings) => void, onError: (e: Error) => void) {
  return onSnapshot(
    doc(db, 'users', uid, 'config', 'sharing'),
    (snap) => {
      const d = snap.data();
      onData({
        partnerEmail: str(d?.partnerEmail) || null,
        partnerUid: str(d?.partnerUid) || null,
        partnerName: str(d?.partnerName),
        accounts: Object.fromEntries(Object.entries((isMap(d?.accounts) ? d.accounts : {}) as Record<string, unknown>).filter((e): e is [string, boolean] => typeof e[1] === 'boolean')),
        hiddenTxns: isMap(d?.hiddenTxns) ? (d.hiddenTxns as Record<string, HiddenTxn>) : {},
        hiddenVendors: Array.isArray(d?.hiddenVendors) ? d.hiddenVendors.filter((k: unknown): k is string => typeof k === 'string' && !!k) : [],
      });
    },
    onError,
  );
}

const call = async (name: string, data: unknown) => {
  try {
    await httpsCallable(functions, name)(data);
  } catch (e) {
    const msg = (e as { message?: string }).message;
    throw new Error(msg && msg !== 'internal' ? msg : "Couldn't reach the server. Check your connection and try again.");
  }
};

/** Her app, on opening: joins the owner's household (safe to call every time). */
export const joinHousehold = () => call('shareJoin', {});

/** Share with this Google account's email, or stop sharing (null). */
export const setPartner = (email: string | null) => call('shareSet', { email });

/** Switch accounts on or off for her, and hide or unhide transactions. */
export const updateSharing = (change: { accounts?: Record<string, boolean>; hide?: string[]; unhide?: string[]; hideVendors?: string[]; unhideVendors?: string[] }) =>
  call('shareUpdate', change);

/** The hidden vendors that cover a transaction (functions/sharing.js hides it from the partner when any does). */
export const vendorsHiding = (t: { description: string }, vendors: string[]) => vendors.filter((k) => hasKeyword(t.description, k));

/**
 * Whether the owner hid a transaction from the partner (the same test as functions/sharing.js isHidden): by id, or
 * the posted copy of a hidden pending charge (same account and amount, dated a day before to a week after).
 */
export function hiddenFromPartner(t: { id: string; account: string; amount: number; date: string }, hidden: Record<string, HiddenTxn>): boolean {
  if (hidden[t.id]) return true;
  return Object.values(hidden).some((h) => {
    if (!h.pending || h.account !== t.account || Math.abs(h.amount - t.amount) >= 0.005) return false;
    const from = localToday(new Date((h.posted - 86400) * 1000));
    const to = localToday(new Date((h.posted + 7 * 86400) * 1000));
    return t.date >= from && t.date <= to;
  });
}

/**
 * The two people's banks as one: this person's own snapshot (all of it) and the other's shared copy (only what they
 * chose to share), marked `partner`. Null when neither has a bank.
 */
export function mergeBanks(own: BankSnapshot | null, peer: BankSnapshot | null): BankSnapshot | null {
  const mine = own && !own.revoked ? own : null;
  const theirs = peer && !peer.revoked && peer.accounts.length ? peer : null;
  if (!mine && !theirs) return own ?? null;
  return {
    syncedAt: Math.max(mine?.syncedAt ?? 0, theirs?.syncedAt ?? 0),
    accounts: [...(mine?.accounts ?? []), ...(theirs?.accounts ?? []).map((a) => ({ ...a, partner: true }))],
    transactions: [...(mine?.transactions ?? []), ...(theirs?.transactions ?? [])],
    // Their connection's problems are theirs to fix: only this person's own show.
    errors: own?.errors ?? [],
    revoked: false,
  };
}

/** This person's own transactions (not the other's shared ones): what they can split, scan receipts for, or hide. */
export function ownTransactions(bank: BankSnapshot | null) {
  if (!bank) return [];
  const theirs = new Set(bank.accounts.filter((a) => a.partner).map((a) => a.id));
  return bank.transactions.filter((t) => !theirs.has(t.account));
}
