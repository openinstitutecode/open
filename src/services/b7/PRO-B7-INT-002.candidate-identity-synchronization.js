import { defineService } from '../../kernel/define.js';
import { badRequest, forbidden } from '../../kernel/errors.js';
import { rows, one, nowIso, clean } from './_util.js';

export const STATUSES = ['active', 'withdrawn', 'suspended', 'graduated'];
const LIVE = "('submitted','closed','terminated','abandoned')";

export default defineService(
  { code: 'PRO-B7-INT-002', key: 'b7IdentitySync', name: 'Candidate Identity Synchronization', status: 'built' },
  (ctx) => ({
    /** Applies a batch from the portal. Only the minimum is kept: reference, status, locale and an opaque display reference (no names, no e-mail). Statuses that stop a candidate sitting (withdrawn, suspended) are reported against any live session so a human decides; nothing is closed automatically. */
    async sync(principal, entries, { source = 'portal' } = {}) {
      if (!ctx.svc.rbac.hasPermission(principal, 'portal.sync')) throw forbidden('portal.sync required'); if (!Array.isArray(entries) || !entries.length) throw badRequest('entries must be a non-empty list'); if (entries.length > 5000) throw badRequest('at most 5000 entries per call');
      const out = { added: 0, updated: 0, unchanged: 0, rejected: [], liveSessionWarnings: [] }; const seen = new Set();
      for (const [i, e] of entries.entries()) {
        const ref = clean(e?.studentRef, 80).trim(); if (!ref) { out.rejected.push({ index: i, reason: 'studentRef required' }); continue; } if (seen.has(ref)) { out.rejected.push({ index: i, studentRef: ref, reason: 'duplicate in batch' }); continue; } seen.add(ref);
        if (!STATUSES.includes(e.status)) { out.rejected.push({ index: i, studentRef: ref, reason: `status must be one of ${STATUSES.join(', ')}` }); continue; } if (e.locale && !/^[a-z]{2}(-[A-Z]{2})?$/.test(e.locale)) { out.rejected.push({ index: i, studentRef: ref, reason: 'locale must look like en or en-KE' }); continue; }
        const cur = await one(ctx, 'SELECT * FROM b7_students WHERE student_ref=$1', [ref]); const next = { status: e.status, locale: e.locale || null, display: e.displayRef ? clean(e.displayRef, 80) : null };
        if (cur && cur.status === next.status && (cur.locale || null) === next.locale && (cur.display_ref || null) === next.display) { out.unchanged++; continue; }
        if (cur) { await ctx.db.query('UPDATE b7_students SET status=$2, locale=$3, display_ref=$4, source_version=$5, updated_at=$6 WHERE student_ref=$1', [ref, next.status, next.locale, next.display, source, nowIso(ctx)]); out.updated++; } else { await ctx.db.query('INSERT INTO b7_students (student_ref,status,locale,display_ref,source_version,updated_at) VALUES ($1,$2,$3,$4,$5,$6)', [ref, next.status, next.locale, next.display, source, nowIso(ctx)]); out.added++; }
        if (['withdrawn', 'suspended'].includes(next.status)) for (const s of await rows(ctx, `SELECT id,exam_id,state FROM proctoring_sessions WHERE student_ref=$1 AND state NOT IN ${LIVE}`, [ref])) out.liveSessionWarnings.push({ studentRef: ref, sessionId: s.id, examId: s.exam_id, state: s.state, status: next.status });
      }
      for (const w of out.liveSessionWarnings) await ctx.svc.opsAlerts?.raise('identity_status_change_live_session', w.sessionId, w).catch(() => {}); return out;
    },
    async get(studentRef) { return one(ctx, 'SELECT student_ref,status,locale,display_ref,updated_at FROM b7_students WHERE student_ref=$1', [studentRef]); },
    /** Candidates the portal says may not sit but who hold a live session or an unsubmitted attempt. */
    async conflicts() { return rows(ctx, `SELECT s.id session_id, s.student_ref, s.exam_id, st.status FROM proctoring_sessions s JOIN b7_students st ON st.student_ref=s.student_ref WHERE st.status IN ('withdrawn','suspended') AND s.state NOT IN ${LIVE}`); },
    async summary() { return rows(ctx, 'SELECT status, COUNT(*) AS n FROM b7_students GROUP BY status ORDER BY status'); },
  }),
);
