import type { ActivityKind, ContactType, Outcome } from './types.ts';

export const TYPE_LABEL: Record<ContactType, string> = {
  expired: 'Expired',
  buyer: 'Buyer',
  sphere: 'Sphere',
};

export const ACTIVITY_LABEL: Record<ActivityKind, string> = {
  dial: 'Dial',
  conversation: 'Conversation',
  appointment_set: 'Appointment set',
  listing_appointment_held: 'Listing appointment held',
  open_house: 'Open house',
  agreement_signed: 'Agreement signed',
  closing: 'Closing',
  text_sent: 'Text sent',
  email_sent: 'Email sent',
  letter_sent: 'Letter sent',
  skip_trace: 'Skip trace',
  note: 'Note',
};

export const OUTCOME_LABEL: Record<Outcome, string> = {
  no_answer: 'No answer',
  voicemail: 'Voicemail',
  wrong_number: 'Wrong number',
  conversation: 'Conversation',
  not_interested: 'Not interested',
  appointment_set: 'Appointment set',
  call_back_later: 'Call back later',
  relisted_elsewhere: 'Relisted elsewhere',
  do_not_call: 'Do not call',
};
