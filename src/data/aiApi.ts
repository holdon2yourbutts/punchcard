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
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** Claude can take a while on a long question: well past the default 70 s callable timeout. */
const TIMEOUT_MS = 5 * 60 * 1000;

const call = async <T,>(name: string, data: unknown): Promise<T> => {
  try {
    return (await httpsCallable<unknown, T>(functions, name, { timeout: TIMEOUT_MS })(data)).data;
  } catch (e) {
    const err = e as FunctionsError;
    const code = err.code?.replace('functions/', '') ?? '';
    if (code === 'not-found') throw new Error("Claude isn't set up on the server yet (Cloud Functions not deployed).");
    if (code === 'deadline-exceeded') throw new Error('Claude took too long. Try again, or ask something narrower.');
    const ours = ['invalid-argument', 'failed-precondition', 'resource-exhausted', 'unavailable', 'unauthenticated', 'internal'].includes(code);
    throw new Error(ours && err.message && err.message !== 'internal' ? err.message : "Couldn't reach Claude. Check your connection and try again.");
  }
};

export const categorizeWithClaude = (categories: string[], groups: MerchantGroup[]) =>
  call<{ suggestions: CategorySuggestion[]; newCategories: string[] }>('aiCategorize', { categories, groups });

export const askAdvisor = (messages: ChatTurn[], context: unknown) => call<AdvisorAnswer>('aiAdvisor', { messages, context });
