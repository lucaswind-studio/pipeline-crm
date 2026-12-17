// The visual pipeline board: where each expired-listing contact sits, from first contact to sold.
import type { ContactSummary, ExpiredStage } from './types.ts';

export const BOARD_LINES = [
  'contacted',
  'conversation',
  'appointment',
  'on_market',
  'sold',
] as const;
export type BoardLine = (typeof BOARD_LINES)[number];

export const BOARD_LINE_LABEL: Record<BoardLine, string> = {
  contacted: 'Contacted',
  conversation: 'Conversation',
  appointment: 'Appointment',
  on_market: 'On Market',
  sold: 'Sold',
};

/** The stage a card gets when you move it onto a line. */
export const BOARD_LINE_STAGE: Record<BoardLine, ExpiredStage> = {
  contacted: 'Attempting',
  conversation: 'In Conversation',
  appointment: 'Listing Appointment Set',
  on_market: 'On Market',
  sold: 'Sold',
};

const LINE_OF_STAGE: Partial<Record<string, BoardLine>> = {
  Attempting: 'contacted',
  'Long-Term Follow-Up': 'contacted',
  'In Conversation': 'conversation',
  'Listing Appointment Set': 'appointment',
  'Listing Appointment Held': 'appointment',
  'Agreement Signed': 'appointment',
  'On Market': 'on_market',
  Sold: 'sold',
};

/** Small tag shown on a card when its stage is more specific than its line. */
export const STAGE_TAG: Partial<Record<string, string>> = {
  'Long-Term Follow-Up': 'Long-term',
  'Listing Appointment Held': 'Appt held',
  'Agreement Signed': 'Agreement signed',
};

/** The board line for a contact, or null when it isn't on the board (not called yet, dead, DNC, not an expired). */
export function boardLine(c: Pick<ContactSummary, 'type' | 'stage'>): BoardLine | null {
  if (c.type !== 'expired') return null;
  return LINE_OF_STAGE[c.stage] ?? null;
}

export interface Board {
  lines: Record<BoardLine, ContactSummary[]>;
  /** Expired contacts not on the board: not called yet (New, Prep) and Dead / Do Not Contact. */
  notCalledYet: number;
  closedOut: number;
}

/** Groups contacts into lines; within a line, most recently contacted first. */
export function buildBoard(contacts: ContactSummary[]): Board {
  const lines = Object.fromEntries(BOARD_LINES.map((l) => [l, []])) as unknown as Record<
    BoardLine,
    ContactSummary[]
  >;
  let notCalledYet = 0;
  let closedOut = 0;
  for (const c of contacts) {
    if (c.type !== 'expired' || c.archived) continue;
    const line = boardLine(c);
    if (line) lines[line].push(c);
    else if (c.stage === 'New' || c.stage === 'Prep') notCalledYet++;
    else closedOut++;
  }
  for (const l of BOARD_LINES) {
    lines[l].sort((a, b) => (b.lastContactedAt ?? '').localeCompare(a.lastContactedAt ?? ''));
  }
  return { lines, notCalledYet, closedOut };
}
