import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { j, uuid } from '../../kernel/util.js';

// What the server insists the kiosk's own system check reports as passed before an exam may begin.
const MUST_PASS = ['integrity', 'displays', 'processes', 'clock', 'media'];

export default defineService(
  {
    code: 'PRO-KSK-004', key: 'kioskPreflight', name: 'Kiosk System-Check Intake', status: 'built',
    limitations: 'The server cannot verify the kiosk\'s measurements, only record them and cross-check them (for example, a report that claims no virtual machine but whose own evidence list names one). Check names follow the kiosk preflight engine.',
  },
  (ctx) => ({
    /**
     * Translates the kiosk's check report into the capability report the existing pre-flight service understands, stores both, and returns a verdict.
     * The kiosk is trusted to measure, not to decide: the server re-derives pass/fail from the individual checks.
     */
    async submit({ ticket, report }, { userAgent = '' } = {}) {
      const { t, session } = await ctx.svc.kioskLaunch.ticket(ticket);
      if (!report || !Array.isArray(report.checks)) throw conflict('report.checks[] required', 'bad_report');
      const byId = new Map(report.checks.map((c) => [String(c.id), c]));
      const failed = [];
      for (const id of MUST_PASS) {
        const c = byId.get(id);
        if (!c) { failed.push({ id, reason: 'missing' }); continue; }
        if (c.status === 'fail') failed.push({ id, reason: String(c.detail || 'failed').slice(0, 200) });
      }
      for (const c of report.checks) if (c.status === 'fail' && c.blocking !== false && !failed.some((f) => f.id === c.id)) failed.push({ id: String(c.id), reason: String(c.detail || 'failed').slice(0, 200) });
      const vm = byId.get('vm');
      const vmEvidence = vm?.evidence || report.vm?.evidence || [];
      const contradictions = [];
      if (vm?.status === 'pass' && Array.isArray(vmEvidence) && vmEvidence.length >= 3) contradictions.push({ id: 'vm', reason: 'reported pass although its own evidence lists several virtual-machine indicators' });
      const media = report.media || {};
      const caps = {
        browser: { name: 'Chrome', version: String(report.kiosk?.chrome || report.chrome || '120') },
        secureContext: true, getUserMedia: true, getDisplayMedia: true, fullscreen: true, webrtc: true,
        videoInputs: media.video ? 1 : 0, audioInputs: media.audio ? 1 : 0, simultaneousCameras: 1,
        uplinkKbps: typeof report.bandwidth?.kbps === 'number' ? Math.round(report.bandwidth.kbps) : null,
      };
      void userAgent; // the kiosk's own header is not a browser string; the engine version it reports stands in for it
      const ua = `Mozilla/5.0 (kiosk) Chrome/${caps.browser.version} Safari/537.36 MeasurKiosk`;
      const decision = failed.length ? null : await ctx.svc.preflight.run(session, { capabilityReport: caps, userAgent: ua });
      const ok = failed.length === 0 && contradictions.length === 0 && !!decision?.canEnter;
      const verdict = { ok, failed, contradictions, canEnter: decision?.canEnter ?? false, blocking: decision?.blocking || [], limitations: decision?.limitations || [] };
      await ctx.db.query('INSERT INTO kiosk_preflight_reports (id, session_id, instance_id, report, verdict, created_at) VALUES ($1,$2,$3,$4,$5,$6)', [uuid(), session.id, t.instance_id || 'unknown', j(report), j(verdict), ctx.nowIso()]);
      if (!ok) await ctx.record(session.id, { type: 'kiosk_preflight_result', source: 'server', payload: { ok: false, failed: failed.map((f) => f.id), contradictions: contradictions.map((c) => c.id) } });
      return { ok, message: ok ? 'System check accepted' : failed.length ? `Fix: ${failed.map((f) => f.id).join(', ')}` : contradictions.length ? 'The system check contradicted itself' : 'The exam server cannot accept this computer', failed, contradictions };
    },

    /** True when a passing kiosk report exists within the freshness window. Used by the admission rule for kiosk-required exams. */
    async passedRecently(sessionId, withinMin) {
      const r = (await ctx.db.query('SELECT verdict, created_at FROM kiosk_preflight_reports WHERE session_id=$1 ORDER BY created_at DESC LIMIT 1', [sessionId])).rows[0];
      if (!r) return false;
      const v = typeof r.verdict === 'string' ? JSON.parse(r.verdict) : r.verdict;
      return !!v.ok && ctx.clock.now() - Date.parse(r.created_at) <= withinMin * 60000;
    },
  }),
);
