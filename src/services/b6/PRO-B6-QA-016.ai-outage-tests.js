import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions } from './_scenario.js';
import { need, recordRun } from './_util.js';

export default defineService(
  { code: 'PRO-B6-QA-016', key: 'b6QaAiOutage', name: 'AI Outage Tests', status: 'built' },
  (ctx) => ({
    /** The detector pipeline fails repeatedly: the circuit opens, health reports it, the monitoring report shows the open circuit, and none of this stops a candidate submitting or produces an automatic penalty. */
    async scenario(principal) {
      need(ctx, principal, 'qa.verify'); const iso = await isolatedContext(); try {
        const S = iso.ctx.svc; const checks = []; const ids = await seedSessions(iso.db, { ctx: iso.ctx, count: 6, policyPatch: { ai: { acceptClientIndicators: true } } }); const sid = ids[0]; const detector = 'face_presence';
        (iso.ctx._aiRunners ||= new Map()).set(detector, async () => { throw new Error('model server unreachable'); });
        for (const id of ids) { const sess = (await iso.db.query('SELECT * FROM proctoring_sessions WHERE id=$1', [id])).rows[0]; await S.aiIsolation.enqueue(sess, detector, { n: id }); await S.aiIsolation.drain(); await S.aiIsolation.drain(); }
        const circ = (await iso.db.query('SELECT state FROM ai_circuits WHERE detector=$1', [detector])).rows[0]; checks.push({ name: 'repeated failures open the circuit', ok: circ?.state === 'open', observed: circ?.state });
        const mon = await S.b6AiMonitoring.report({ sinceMs: 3600000 }); checks.push({ name: 'monitoring reports the open circuit', ok: mon.circuitsOpen.includes(detector) });
        const sub = await S.submission.finalize(sid, 'candidate'); checks.push({ name: 'the candidate can still submit during the outage', ok: !!sub.receiptCode });
        const pen = Number((await iso.db.query("SELECT COUNT(*) AS n FROM proctoring_incidents WHERE session_id=$1", [sid])).rows[0].n); checks.push({ name: 'no incident or penalty was created by the outage', ok: pen === 0 });
        await recordRun(ctx, 'qa.ai_outage', checks.filter((c) => !c.ok).map((c) => ({ kind: 'failed', detail: c.name })), principal.userRef); return { ok: checks.every((c) => c.ok), checks };
      } finally { await iso.close(); }
    },
  }),
);
