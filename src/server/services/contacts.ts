import type { Repositories } from '../repos/types.ts';
import type { Activity, ActivityKind, Contact, ContactType, Stage } from '../../shared/types.ts';
import { DEFAULT_STAGE, type ContactInput, type ContactPatch } from '../../shared/contact.ts';
import { addressKey } from '../../shared/address.ts';
import { normalizePhone } from '../../shared/phone.ts';
import {
  activityInputSchema,
  contactCreateSchema,
  contactPatchSchema,
  isStageValid,
  quickAddSchema,
} from '../../shared/validation.ts';
import type { z } from 'zod';

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

export function parse<S extends z.ZodType>(schema: S, body: unknown): z.output<S> {
  const r = schema.safeParse(body);
  if (!r.success) {
    throw new HttpError(
      400,
      r.error.issues
        .map((i) => (i.path.length ? `${i.path.join('.')}: ${i.message}` : i.message))
        .join('; '),
    );
  }
  return r.data;
}

function checkStage(type: ContactType, stage: string | undefined): void {
  if (stage !== undefined && !isStageValid(type, stage)) {
    throw new HttpError(400, `"${stage}" is not a stage for ${type} contacts`);
  }
}

/** Kinds that count as reaching out to the person. */
const OUTREACH_KINDS = new Set<ActivityKind>(['email_sent', 'letter_sent', 'text_sent']);

const CONTACTING_KINDS = new Set<Activity['kind']>([
  'dial',
  'conversation',
  'text_sent',
  'email_sent',
  'letter_sent',
  'appointment_set',
  'listing_appointment_held',
  'agreement_signed',
]);

export function createContactService(repos: Repositories, clock: () => Date) {
  return {
    create(body: unknown): Contact {
      const input = parse(contactCreateSchema, body) as ContactInput;
      checkStage(input.type, input.stage);
      return repos.contacts.create(input);
    },

    update(id: string, body: unknown): Contact {
      const current = repos.contacts.get(id);
      if (!current) throw new HttpError(404, 'Contact not found');
      const patch = parse(contactPatchSchema, body) as ContactPatch;
      const type = patch.type ?? current.type;
      // Changing type resets the stage to that type's first stage unless a valid one is given.
      if (patch.type && patch.type !== current.type && patch.stage === undefined) {
        patch.stage = DEFAULT_STAGE[patch.type];
      }
      checkStage(type, patch.stage);
      return repos.contacts.update(id, patch) as Contact;
    },

    duplicatesFor(
      c: Pick<Contact, 'propertyAddress' | 'zip' | 'phones' | 'emails'>,
      excludeId?: string,
    ) {
      return repos.contacts.findDuplicates(
        {
          addressKey: addressKey(c.propertyAddress, c.zip),
          phones: c.phones.map((p) => p.number),
          emails: c.emails.map((e) => e.address),
        },
        excludeId,
      );
    },

    quickAdd(body: unknown) {
      const input = parse(quickAddSchema, body);
      let phone: string | null = null;
      if (input.phone) {
        phone = normalizePhone(input.phone);
        if (!phone)
          throw new HttpError(400, `phone: "${input.phone}" is not a 10-digit US phone number`);
      }
      const words = input.name.split(/\s+/);
      const lastName = words.length > 1 ? (words.pop() ?? '') : '';
      const firstName = words.join(' ');
      return repos.transaction(() => {
        const c = repos.contacts.create({
          type: input.type,
          firstName,
          lastName,
          phones: phone ? [{ number: phone, label: 'Mobile', source: 'manual' }] : [],
          source: input.type === 'sphere' ? 'Sphere' : 'Other',
        });
        if (input.note) {
          repos.activities.add({
            contactId: c.id,
            timestamp: clock().toISOString(),
            kind: 'note',
            outcome: null,
            notes: input.note,
          });
        }
        return { contact: c, duplicates: this.duplicatesFor(c, c.id) };
      });
    },

    /** Append an activity. Activities are never edited or deleted. */
    logActivity(body: unknown): Activity {
      const input = parse(activityInputSchema, body);
      const ts = input.timestamp ?? clock().toISOString();
      return repos.transaction(() => {
        if (input.contactId) {
          const c = repos.contacts.get(input.contactId);
          if (!c) throw new HttpError(404, 'Contact not found');
          const patch: ContactPatch = {};
          if (CONTACTING_KINDS.has(input.kind) && (!c.lastContactedAt || ts > c.lastContactedAt)) {
            patch.lastContactedAt = ts;
          }
          if (input.kind === 'letter_sent') patch.letterSentAt = ts;
          if (input.kind === 'email_sent') patch.emailSentAt = ts;
          const next = stageAfter(c, input.kind);
          if (next) patch.stage = next;
          if (input.kind === 'agreement_signed' && !c.agreementSigned) {
            patch.agreementSigned = true;
            patch.agreementSignedAt = ts;
          }
          if (Object.keys(patch).length) repos.contacts.update(c.id, patch);
        }
        return repos.activities.add({
          contactId: input.contactId,
          timestamp: ts,
          kind: input.kind,
          outcome: input.outcome ?? null,
          notes: input.notes ?? null,
        });
      });
    },
  };
}

export type ContactService = ReturnType<typeof createContactService>;

/**
 * Stage a milestone moves the contact to. Never moves backwards from a later win
 * (Agreement Signed, On Market, Sold, Under Contract, Closed) and never touches Do Not Contact.
 */
function stageAfter(c: Contact, kind: ActivityKind): Stage | null {
  if (c.stage === 'Do Not Contact') return null;
  if (c.type === 'expired') {
    // An email, letter or text counts as contacting the property, same as a dial.
    if (OUTREACH_KINDS.has(kind) && (c.stage === 'New' || c.stage === 'Prep')) return 'Attempting';
    if (
      kind === 'conversation' &&
      ['New', 'Prep', 'Attempting', 'Long-Term Follow-Up'].includes(c.stage)
    )
      return 'In Conversation';
    const live = ['On Market', 'Sold'].includes(c.stage);
    if (
      kind === 'appointment_set' &&
      !live &&
      !['Listing Appointment Held', 'Agreement Signed'].includes(c.stage)
    )
      return 'Listing Appointment Set';
    if (kind === 'listing_appointment_held' && !live && c.stage !== 'Agreement Signed')
      return 'Listing Appointment Held';
    if (kind === 'agreement_signed' && !live) return 'Agreement Signed';
  }
  if (c.type === 'buyer') {
    const won = ['Agreement Signed', 'Under Contract', 'Closed'];
    if (kind === 'appointment_set' && !won.includes(c.stage) && c.stage !== 'Showing')
      return 'Showing';
    if (kind === 'agreement_signed' && !won.includes(c.stage)) return 'Agreement Signed';
  }
  return null;
}
