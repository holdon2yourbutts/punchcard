// Calls to the Claude Cloud Functions (functions/ai.js). The API key stays on the server.
import { httpsCallable, type FunctionsError } from 'firebase/functions';
import { functions } from '../firebase';
import type { MerchantGroup } from '../engine/claudeData';

export interface CategorySuggestion {
  keyword: string;
  category: string;
  merchant: string;
  why: string;
}

export interface AdvisorGoal {
  name: string;
  target: number;
  /** YYYY-MM-DD */
  by: string;
  perPaycheck: number;
  monthly: number;
  /** Extra shifts a month the plan counts on picking up (0 or missing: fits in base pay). */
  extraShiftsPerMonth?: number;
}

export interface AdvisorAnswer {
  reply: string;
  budgets: { category: string; amount: number }[];
  goal: AdvisorGoal | null;
  /** Which money should pay which bills: 'check1', 'check2', or an income id. */
  billPlan: { billId: string; from: string }[];
  /** Category changes they asked for: a keyword rule (every transaction with its words, now and future) or specific transactions. */
  categorize: CategoryChange[];
  /** Bills to add, when asked or for a payment that looks like a bill. */
  newBills: NewBill[];
  /** Payee words to add to existing bills whose payments aren't being matched. */
  billPayees: { billId: string; payee: string; why: string }[];
}

export interface NewBill {
  name: string;
  amount: number;
  frequency: 'monthly' | 'biweekly' | 'weekly' | 'yearly' | 'once';
  /** YYYY-MM-DD */
  firstDue: string;
  autopay: boolean;
  why: string;
  /** Merchant words from the charge; empty when there's none yet. */
  payee: string;
}

export interface CategoryChange {
  category: string;
  /** Lowercase words; empty when only `transactions` change. */
  keyword: string;
  /** Specific transactions, by date and amount as Claude saw them. */
  transactions: { date: string; amount: number }[];
  label: string;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

/**
 * Near (or past) the daily request limit the server asks before going on, since each request costs money. Ask the
 * person (CostConfirm), then call again with `confirm`.
 */
export class NeedsConfirm extends Error {
  readonly stage: 'near' | 'over';
  readonly count: number;
  readonly limit: number;
  constructor(stage: 'near' | 'over', count: number, limit: number) {
    super('Before we continue: Claude requests cost money.');
    this.stage = stage;
    this.count = count;
    this.limit = limit;
  }
}

/** Claude can take a while on a long question: well past the default 70 s callable timeout. */
const TIMEOUT_MS = 5 * 60 * 1000;

const call = async <T,>(name: string, data: unknown): Promise<T> => {
  try {
    return (await httpsCallable<unknown, T>(functions, name, { timeout: TIMEOUT_MS })(data)).data;
  } catch (e) {
    const err = e as FunctionsError;
    const code = err.code?.replace('functions/', '') ?? '';
    const d = err.details as { confirm?: string; count?: number; limit?: number } | undefined;
    if (code === 'resource-exhausted' && (d?.confirm === 'near' || d?.confirm === 'over')) throw new NeedsConfirm(d.confirm, Number(d.count) || 0, Number(d.limit) || 30);
    if (code === 'not-found') throw new Error("Claude isn't set up on the server yet (Cloud Functions not deployed).");
    if (code === 'deadline-exceeded') throw new Error('Claude took too long. Try again, or ask something narrower.');
    const ours = ['invalid-argument', 'failed-precondition', 'permission-denied', 'resource-exhausted', 'unavailable', 'unauthenticated', 'internal'].includes(code);
    throw new Error(ours && err.message && err.message !== 'internal' ? err.message : "Couldn't reach Claude. Check your connection and try again.");
  }
};

export const categorizeWithClaude = (categories: string[], groups: MerchantGroup[], confirm = false) =>
  call<{ suggestions: CategorySuggestion[]; newCategories: string[] }>('aiCategorize', { categories, groups, confirm });

export const askAdvisor = (messages: ChatTurn[], context: unknown, confirm = false) => call<AdvisorAnswer>('aiAdvisor', { messages, context, confirm });

/** The day's suggested questions for the chat. `skipped`: near the daily limit, so none were made. */
export const suggestQuestions = (context: unknown, previous: string[]) =>
  call<{ suggestions: string[]; skipped?: boolean }>('aiSuggest', { context, previous });

export interface ReceiptRead {
  readable: boolean;
  store: string;
  /** YYYY-MM-DD, or '' when the receipt doesn't show one. */
  date: string;
  total: number;
  items: { name: string; amount: number; category: string }[];
  note: string;
}

/** Claude reads a receipt photo (a JPEG, base64, no data: prefix) into items with categories. */
export const readReceipt = (
  image: string,
  opts: { categories: string[]; remembered: Record<string, string>; youngKids: boolean },
  confirm = false,
) => call<ReceiptRead>('aiReceipt', { image, mediaType: 'image/jpeg', ...opts, confirm });

export interface BillRead {
  readable: boolean;
  payee: string;
  amountDue: number;
  /** A smaller minimum payment, or 0. */
  minimumDue: number;
  /** YYYY-MM-DD, or '' when none is shown. */
  dueDate: string;
  /** Looks like a regular monthly bill rather than a one-off. */
  recurring: boolean;
  /** What it's for, a few words (no account numbers). */
  about: string;
  note: string;
}

/** Claude reads a photo of a bill from the mail (a JPEG, base64, no data: prefix). */
export const readBill = (image: string, confirm = false) => call<BillRead>('aiBill', { image, mediaType: 'image/jpeg', confirm });

/**
 * A photo shrunk for sending: at most 2000 px on its long side, as JPEG, base64 without the data: prefix. Receipt
 * text stays readable and the upload stays well under a megabyte or two.
 */
export async function shrinkPhoto(file: File, maxSide = 2000): Promise<string> {
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error("Couldn't open that photo. Try a JPEG or PNG, or take it again with the camera.");
  });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const g = canvas.getContext('2d');
  if (!g) throw new Error("Couldn't prepare the photo on this device.");
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
}
