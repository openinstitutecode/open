import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { j, pj, sha256, uuid } from '../../kernel/util.js';

const PATTERNS = {
  email: [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]'],
  phone: [/(?:\+?254|\b0)[17]\d{8}\b/g, '[PHONE]'],
  national_id: [/\b\d{7,8}\b/g, '[ID-NUMBER]'],
  url_credentials: [/https?:\/\/[^\s/:@]+:[^\s/@]+@/g, 'https://[CREDENTIALS]@'],
  ip: [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]'],
};
const TEXT_MIME = /^(text\/plain|application\/json|text\/csv)/;

export default defineService(
  { code: 'PRO-EVD-013', key: 'redaction', name: 'Redaction Support', status: 'built' },
  (ctx) => ({
    pseudonym: (ref) => 'p_' + sha256(ctx.config.tokenSecret + '|redact|' + ref).slice(0, 10),
    redactText(text, { patterns = [], terms = [], studentRefs = [] } = {}) {
      let out = String(text); const counts = {};
      const bump = (k, n) => { if (n) counts[k] = (counts[k] || 0) + n; };
      for (const p of patterns) { const e = PATTERNS[p]; if (!e) throw badRequest(`unknown pattern ${p}; use ${Object.keys(PATTERNS).join(', ')}`); out = out.replace(e[0], () => { bump(p, 1); return e[1]; }); }
      for (const ref of studentRefs) { const re = new RegExp(ref.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'); out = out.replace(re, () => { bump('student_ref', 1); return this.pseudonym(ref); }); }
      for (const t of terms) { if (t.length < 2) throw badRequest('terms must be at least 2 characters'); const re = new RegExp(t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); out = out.replace(re, () => { bump('term', 1); return '[REDACTED]'; }); }
      return { text: out, counts };
    },
    redactJson(value, rules, dropKeys = [], acc = {}) {
      if (typeof value === 'string') { const r = this.redactText(value, rules); for (const [k, n] of Object.entries(r.counts)) acc[k] = (acc[k] || 0) + n; return r.text; }
      if (Array.isArray(value)) return value.map((v) => this.redactJson(v, rules, dropKeys, acc));
      if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter(([k]) => { if (dropKeys.includes(k)) { acc.dropped_field = (acc.dropped_field || 0) + 1; return false; } return true; }).map(([k, v]) => [k, this.redactJson(v, rules, dropKeys, acc)]));
      return value;
    },
    /** source: "events" (event log), "notes" (staff-visible notes only, private notes are never shareable) or "evidence" (text/JSON evidence; images, audio and video produce a redaction manifest for an external tool). */
    async run(principal, sessionId, { source, evidenceId = null, rules = {} }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'redaction.manage')) throw forbidden('redaction.manage required');
      await ctx.svc.rbac.authorize(principal, 'evidence.view', { sessionId });
      const s = (await ctx.db.query('SELECT student_ref FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
      const r = { patterns: rules.patterns || ['email', 'phone', 'ip'], terms: rules.terms || [], studentRefs: rules.studentRefs || [s.student_ref], dropKeys: rules.dropKeys || ['ip', 'userAgent', 'label'], regions: rules.regions || [], timeRanges: rules.timeRanges || [] };
      const acc = {}; let input; let status = 'completed'; let output = null; let refused = null;
      if (source === 'events') input = (await ctx.svc.tamperLog.list(sessionId, { limit: 5000 })).map((e) => ({ seq: e.seq, type: e.type, at: e.occurredAt, payload: e.payload }));
      else if (source === 'notes') input = (await ctx.db.query("SELECT id, author, body, created_at FROM invigilator_notes WHERE session_id=$1 AND visibility='staff' ORDER BY created_at", [sessionId])).rows;
      else if (source === 'evidence') {
        if (!evidenceId) throw badRequest('evidenceId required');
        const ev = await ctx.svc.evidenceRegistry.get(evidenceId);
        if (ev.session_id !== sessionId) throw badRequest('evidence belongs to another session');
        if (!TEXT_MIME.test(ev.mime)) { status = 'manifest_only'; input = { evidenceId, kind: ev.kind, mime: ev.mime }; if (!r.regions.length && !r.timeRanges.length) refused = 'a manifest for image/audio/video needs regions or timeRanges'; }
        else { const bytes = await ctx.svc.evidenceAccess.read(principal, evidenceId, { purpose: 'appeal: redaction for authorised sharing', action: 'view' }); const text = bytes.bytes.toString('utf8'); input = ev.mime.startsWith('application/json') ? JSON.parse(text) : text; }
      } else throw badRequest('source must be events, notes or evidence');
      if (refused) throw badRequest(refused);
      if (status === 'manifest_only') {
        for (const g of r.regions) if (![g.x, g.y, g.w, g.h].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) throw badRequest('regions are fractions 0-1: {x,y,w,h}');
        for (const t of r.timeRanges) if (!(Number.isFinite(t.fromMs) && Number.isFinite(t.toMs) && t.toMs > t.fromMs)) throw badRequest('timeRanges need fromMs < toMs');
      } else output = typeof input === 'string' ? this.redactText(input, r) : { json: this.redactJson(input, r, r.dropKeys, acc) };
      if (typeof input === 'string') for (const [k, n] of Object.entries(output.counts)) acc[k] = n;
      const outText = status === 'manifest_only' ? null : typeof input === 'string' ? output.text : j(output.json);
      const id = uuid();
      const report = status === 'manifest_only' ? { regions: r.regions.length, timeRanges: r.timeRanges.length, note: 'Pixel/audio redaction is not performed here; apply this manifest with a media tool before sharing.' } : { replaced: acc };
      await ctx.db.query('INSERT INTO redaction_jobs (id, institution_id, session_id, evidence_id, requested_by, rules, status, source_hash, output_hash, output, report, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',
        [id, principal.inst, sessionId, evidenceId, principal.userRef, j({ ...r, studentRefs: r.studentRefs.map((x) => this.pseudonym(x)) }), status, sha256(j(input)), outText ? sha256(outText) : null, outText, j(report), ctx.nowIso()]);
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'evidence.redact', targetType: 'session', targetId: sessionId, details: { jobId: id, source, status } });
      return { id, status, report, output: outText };
    },
    async get(principal, id) {
      const r = (await ctx.db.query('SELECT * FROM redaction_jobs WHERE id=$1 AND institution_id=$2', [id, principal.inst])).rows[0];
      if (!r) throw badRequest('unknown redaction job');
      await ctx.svc.rbac.authorize(principal, 'evidence.view', { sessionId: r.session_id });
      return { id: r.id, status: r.status, report: pj(r.report), output: r.output, outputHash: r.output_hash, sourceHash: r.source_hash };
    },
  }),
);
