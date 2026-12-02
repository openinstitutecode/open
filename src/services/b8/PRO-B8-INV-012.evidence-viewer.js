import { defineService } from '../../kernel/define.js';
import { need, oneScoped, rows, badRequest } from './_b8.js';

export default defineService(
  { code: 'PRO-B8-INV-012', key: 'b8InvEvidence', name: 'Evidence Viewer', status: 'ui_untested', limitations: 'Listing and the audited, purpose-bound open are tested through the API with seeded evidence; media playback in the page was NOT run in a browser.' },
  (ctx) => ({
    async list(p, sessionId) { need(ctx, p, 'evidence.view', 'evidence.view.assigned'); await oneScoped(ctx, p, sessionId); return { sessionId, items: (await rows(ctx, "SELECT id,kind,mime,size_bytes,state,captured_at,retention_until FROM proctoring_evidence WHERE session_id=$1 AND state<>'deleted' ORDER BY captured_at", [sessionId])).map((e) => ({ id: e.id, kind: e.kind, mime: e.mime, sizeBytes: Number(e.size_bytes || 0), state: e.state, capturedAt: e.captured_at, retentionUntil: e.retention_until, openable: e.state === 'sealed' })) }; },
    /** Opening evidence needs a stated purpose. The access service decides (and logs, allowed or not); this adds a session-scope check and the response shape for the page. */
    async open(p, sessionId, evidenceId, { purpose, ip = null } = {}) {
      need(ctx, p, 'evidence.view', 'evidence.view.assigned'); await oneScoped(ctx, p, sessionId); if (!String(purpose || '').trim()) throw badRequest('purpose required'); const e = (await rows(ctx, 'SELECT session_id FROM proctoring_evidence WHERE id=$1', [evidenceId]))[0]; if (!e || e.session_id !== sessionId) throw badRequest('That evidence does not belong to this session');
      const r = await ctx.svc.evidenceAccess.read(p, evidenceId, { purpose, action: 'view', ip }); return { evidenceId, mime: r.mime || r.meta?.mime || null, bytes: r.bytes || r.data || r.content || null, watermark: `${p.userRef} ${new Date(ctx.clock.now()).toISOString()}` };
    },
  }),
);
