import type { FastifyInstance } from 'fastify';
import type { Repositories } from '../repos/types.ts';
import { HttpError, type ContactService } from '../services/contacts.ts';
import type { ComplianceService } from '../services/compliance.ts';
import { CONTACT_TYPES, type ContactQuery, type ContactType } from '../../shared/types.ts';

export function registerContactRoutes(
  app: FastifyInstance,
  repos: Repositories,
  svc: ContactService,
  gate: ComplianceService,
): void {
  app.get('/api/contacts', (req) => {
    const q = req.query as Record<string, string | undefined>;
    const query: ContactQuery = {
      q: q.q,
      type: CONTACT_TYPES.includes(q.type as ContactType) ? (q.type as ContactType) : undefined,
      stage: q.stage || undefined,
      tag: q.tag || undefined,
      archived: q.archived === '1' || q.archived === 'true',
    };
    return repos.contacts.search(query);
  });

  app.post('/api/contacts', (req, reply) => {
    const c = svc.create(req.body);
    void reply.status(201);
    return { contact: c, duplicates: svc.duplicatesFor(c, c.id) };
  });

  app.post('/api/contacts/quick', (req, reply) => {
    void reply.status(201);
    return svc.quickAdd(req.body);
  });

  app.get('/api/contacts/:id', (req) => {
    const { id } = req.params as { id: string };
    const contact = repos.contacts.get(id);
    if (!contact) throw new HttpError(404, 'Contact not found');
    return {
      contact,
      activities: repos.activities.listForContact(id),
      tasks: repos.tasks.listForContact(id),
      deals: repos.deals.listForContact(id),
      duplicates: svc.duplicatesFor(contact, id),
      ...gate.detailExtras(contact),
    };
  });

  app.patch('/api/contacts/:id', (req) => {
    const { id } = req.params as { id: string };
    return svc.update(id, req.body);
  });

  app.post('/api/contacts/:id/mls', (req) =>
    gate.verify((req.params as { id: string }).id, req.body),
  );
  app.post('/api/mls/bulk', (req) => gate.verifyBulk(req.body));
  app.get('/api/verify-today', () => gate.verifyToday());
  app.post('/api/contacts/:id/skip-traced', (req) =>
    gate.markSkipTraced((req.params as { id: string }).id, req.body),
  );
  app.post('/api/contacts/:id/phones/:phoneId/dnc-checked', (req) => {
    const { id, phoneId } = req.params as { id: string; phoneId: string };
    return gate.setDncChecked(id, phoneId, req.body);
  });
  app.get('/api/dnc', () => repos.internalDnc.listAll());
  app.post('/api/dnc', (req, reply) => {
    void reply.status(201);
    return gate.addInternalDnc(req.body);
  });

  app.post('/api/activities', (req, reply) => {
    void reply.status(201);
    return svc.logActivity(req.body);
  });
}
