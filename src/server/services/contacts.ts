import type { Repositories } from '../repos/types.ts';
import type { Activity, Contact, ContactType } from '../../shared/types.ts';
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
