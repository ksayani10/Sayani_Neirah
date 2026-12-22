import type { QuoteStatus } from './schemas';

export type QuoteAction = 'edit' | 'send' | 'revise' | 'accept' | 'reject' | 'invoice';

/** Which quote status each action requires. Single source of truth for API and UI. */
export const ACTION_REQUIRES: Record<QuoteAction, QuoteStatus> = {
  edit: 'DRAFT',
  send: 'DRAFT',
  revise: 'SENT',
  accept: 'SENT',
  reject: 'SENT',
  invoice: 'ACCEPTED',
};

const VERB: Record<QuoteAction, string> = {
  edit: 'edited',
  send: 'sent',
  revise: 'returned to draft',
  accept: 'accepted',
  reject: 'rejected',
  invoice: 'converted to an invoice',
};

export function canPerform(action: QuoteAction, status: QuoteStatus): boolean {
  return ACTION_REQUIRES[action] === status;
}

/** Human readable reason why an action is not allowed in the current state, or null if allowed. */
export function transitionError(action: QuoteAction, status: QuoteStatus): string | null {
  if (canPerform(action, status)) return null;
  return `Quote is ${status}; only ${ACTION_REQUIRES[action]} quotes can be ${VERB[action]}.`;
}
