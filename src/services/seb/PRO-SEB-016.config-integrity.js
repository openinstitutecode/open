import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden, notFound } from '../../kernel/errors.js';
import { iso, uuid } from '../../kernel/util.js';

export default defineService(
  { code: 'PRO-SEB-016', key: 'configIntegrity', name: 'Configuration Integrity', status: 'built' },
  (ctx) => ({
    /** Register the Browser Exam Key / Config Key produced by SEB Config Tool for this exam's .seb file. */
    async register(principal, { examId, kind, keyHex, label }) {
      if (!ctx.svc.rbac.hasPermission(principal, 'seb.manage')) throw forbidden('seb.manage required');
      if (!['browser_exam_key', 'config_key'].includes(kind)) throw badRequest('kind must be browser_exam_key or config_key');
      if (!/^[0-9a-fA-F]{64}$/.test(keyHex || '')) throw badRequest('keyHex must be 64 hex characters (as shown by SEB Config Tool)');
      const exam = (await ctx.db.query('SELECT exam_id FROM portal_exams WHERE exam_id = $1', [examId])).rows[0];
      if (!exam) throw notFound('exam not found');
      const id = uuid();
      try {
        await ctx.db.query(
          "INSERT INTO seb_config_registry (id, exam_id, key_kind, key_hex, label, status, registered_by, created_at) VALUES ($1,$2,$3,$4,$5,'active',$6,$7)",
          [id, examId, kind, keyHex.toLowerCase(), label || null, principal.userRef, ctx.nowIso()]);
      } catch (e) { if (ctx.db.isUniqueViolation(e)) throw badRequest('That key is already registered for this exam'); throw e; }
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: 'seb.key.register', targetType: 'exam', targetId: examId, details: { kind, label, keyId: id } });
      return { id };
    },

    async setStatus(principal, id, status) {
      if (!ctx.svc.rbac.hasPermission(principal, 'seb.manage')) throw forbidden('seb.manage required');
      if (!['active', 'obsolete', 'revoked'].includes(status)) throw badRequest('bad status');
      const r = await ctx.db.query('UPDATE seb_config_registry SET status=$1 WHERE id=$2', [status, id]);
      if (!r.rowCount) throw notFound('key not found');
      await ctx.svc.auditLog.record({ actor: principal.userRef, role: principal.roles[0], action: `seb.key.${status}`, targetType: 'seb_key', targetId: id, details: {} });
    },

    async keysFor(examId) {
      return (await ctx.db.query('SELECT id, key_kind, key_hex, status FROM seb_config_registry WHERE exam_id = $1', [examId])).rows
        .map((r) => ({ id: r.id, kind: r.key_kind, keyHex: r.key_hex, status: r.status }));
    },

    /**
     * Classify a verification result. Only an ACTIVE key match is accepted; a match against an obsolete or revoked
     * key is reported separately so the failure message is accurate ("outdated configuration").
     */
    classify(verification, keys, keyMode = 'any') {
      const activeKinds = new Set(keys.filter((k) => k.status === 'active').map((k) => k.kind));
      if (!activeKinds.size) return { ok: false, reason: 'no_active_keys', detail: 'No active Browser Exam Key or Config Key is registered for this exam' };
      const okKinds = new Set(verification.matches.filter((m) => m.status === 'active').map((m) => m.kind));
      const stale = verification.matches.find((m) => m.status !== 'active');
      const need = keyMode === 'both' ? [...activeKinds] : [...activeKinds];
      const pass = keyMode === 'both' ? need.every((k) => okKinds.has(k)) : need.some((k) => okKinds.has(k));
      if (pass) return { ok: true, reason: 'verified', matchedKinds: [...okKinds] };
      if (stale) return { ok: false, reason: stale.status === 'revoked' ? 'config_revoked' : 'config_obsolete', detail: `Exam configuration is ${stale.status}` };
      if (!verification.presented.browserExamKey && !verification.presented.configKey) return { ok: false, reason: 'no_key_headers', detail: 'Request carried no SEB key headers' };
      return { ok: false, reason: 'config_mismatch', detail: 'Presented SEB key does not match any registered configuration' };
    },
  }),
);
