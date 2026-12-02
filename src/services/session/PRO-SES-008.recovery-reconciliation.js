import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';

export default defineService(
  { code: 'PRO-SES-008', key: 'reconciliation', name: 'Recovery Reconciliation', status: 'built' },
  (ctx) => ({
    /**
     * After a reconnect the client sends the highest revision it holds per question. The server answers which answers
     * it still needs (client ahead / missing) and which the server has newer (client behind), so nothing is lost and
     * nothing is saved twice (autosave is idempotent per revision).
     */
    async diff(session, clientRevisions) {
      if (!clientRevisions || typeof clientRevisions !== 'object') throw badRequest('revisions map required');
      const server = new Map((await ctx.svc.autosave.latest(session.id)).map((a) => [a.questionRef, a]));
      const toUpload = [], serverAhead = [], inSync = [];
      for (const [q, rev] of Object.entries(clientRevisions)) {
        const s = server.get(q);
        if (!s || rev > s.revision) toUpload.push({ questionRef: q, fromRevision: s ? s.revision + 1 : 1, upToRevision: rev });
        else if (rev < s.revision) serverAhead.push({ questionRef: q, serverRevision: s.revision, answer: s.answer });
        else inSync.push(q);
      }
      for (const [q, s] of server) if (!(q in clientRevisions)) serverAhead.push({ questionRef: q, serverRevision: s.revision, answer: s.answer });
      return { toUpload, serverAhead, inSync };
    },
  }),
);
