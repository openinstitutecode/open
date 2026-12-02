import { defineService } from '../../kernel/define.js';
import { notFound } from '../../kernel/errors.js';
import { ms, pj } from '../../kernel/util.js';

// Read-only views that the kiosk screens in the web app need: who is on the kiosk in an exam, what a candidate can download and where
// they stand, which releases exist, what the prohibited-program list contains, and whether an exit PIN is set. Nothing here changes state.
export default defineService(
  { code: 'PRO-KSK-014', key: 'kioskOverview', name: 'Kiosk Overview Reads for Staff and Candidates', status: 'built' },
  (ctx) => {
    const latestRelease = async () => {
      const rows = (await ctx.db.query('SELECT platform, arch, version, url, sha256, size, mandatory, notes, created_at FROM kiosk_releases WHERE published=1 ORDER BY created_at DESC')).rows;
      const seen = new Set();
      return rows.filter((r) => { const k = `${r.platform}/${r.arch}`; if (seen.has(k)) return false; seen.add(k); return true; });
    };
    const kioskRequired = (snapshot) => {
      const s = pj(snapshot) || {};
      return !!(s.lockdown?.kiosk?.required || s.lockdown?.requireKiosk || s.kiosk?.required || s.lockdown?.mode === 'kiosk');
    };

    return {
      /** Candidate's own view: is the kiosk needed, has it been opened, what to download. */
      async candidateStatus(principal, sessionId) {
        await ctx.svc.rbac.authorizeCandidate(principal, sessionId);
        const s = (await ctx.db.query('SELECT id, state, policy_snapshot FROM proctoring_sessions WHERE id=$1', [sessionId])).rows[0];
        if (!s) throw notFound('Session not found');
        const inst = (await ctx.db.query('SELECT version, platform, first_seen_at, last_seen_at, ended_at FROM kiosk_instances WHERE session_id=$1 ORDER BY ordinal DESC LIMIT 1', [sessionId])).rows[0] || null;
        const now = ctx.clock.now();
        return {
          sessionId, state: s.state, required: kioskRequired(s.policy_snapshot),
          opened: !!inst, running: !!inst && !inst.ended_at && now - ms(inst.last_seen_at) < 60000, lastSeenAt: inst?.last_seen_at || null,
          version: inst?.version || null, platform: inst?.platform || null, downloads: await latestRelease(),
        };
      },

      /** What a candidate can download (published releases only, newest per platform). */
      async downloads() { return { downloads: await latestRelease() }; },

      /** Staff view of one exam: every session with its kiosk state in one list. */
      async fleet(principal, examId) {
        await ctx.svc.rbac.authorize(principal, 'session.view', { examId });
        const sessions = (await ctx.db.query('SELECT id, student_ref, state FROM proctoring_sessions WHERE exam_id=$1 ORDER BY student_ref', [examId])).rows;
        const now = ctx.clock.now();
        const rows = [];
        for (const s of sessions) {
          const inst = (await ctx.db.query('SELECT version, platform, ordinal, last_seen_at, ended_at, end_reason FROM kiosk_instances WHERE session_id=$1 ORDER BY ordinal DESC LIMIT 1', [s.id])).rows[0];
          if (!inst) { rows.push({ sessionId: s.id, studentRef: s.student_ref, state: s.state, kiosk: 'not_opened' }); continue; }
          const alerts = (await ctx.db.query('SELECT COUNT(*) AS n FROM kiosk_watchdog_alerts WHERE session_id=$1', [s.id])).rows[0].n;
          const pending = (await ctx.db.query('SELECT COUNT(*) AS n FROM kiosk_commands WHERE session_id=$1 AND acked_at IS NULL AND expires_at>$2', [s.id, new Date(now).toISOString()])).rows[0].n;
          const quiet = now - ms(inst.last_seen_at);
          const kiosk = inst.ended_at ? 'closed' : quiet > 90000 ? 'silent' : 'running';
          rows.push({ sessionId: s.id, studentRef: s.student_ref, state: s.state, kiosk, version: inst.version, platform: inst.platform, restarts: Math.max(0, Number(inst.ordinal) - 1), lastSeenAt: inst.last_seen_at, quietMs: quiet, endReason: inst.end_reason || null, watchdogAlerts: Number(alerts), pendingCommands: Number(pending) });
        }
        const count = (k) => rows.filter((r) => r.kiosk === k).length;
        return { examId, summary: { total: rows.length, running: count('running'), silent: count('silent'), closed: count('closed'), notOpened: count('not_opened') }, sessions: rows };
      },

      async releases(principal) {
        await ctx.svc.rbac.authorize(principal, 'release.manage');
        const rows = (await ctx.db.query('SELECT id, platform, arch, version, size, mandatory, min_version, notes, published, created_by, created_at FROM kiosk_releases ORDER BY created_at DESC')).rows;
        return { releases: rows.map((r) => ({ ...r, mandatory: !!r.mandatory, published: !!r.published })) };
      },

      async blocklist(principal) {
        await ctx.svc.rbac.authorize(principal, 'policy.view');
        const cur = (await ctx.db.query('SELECT version, entries, note, created_by, created_at FROM kiosk_blocklist_versions ORDER BY version DESC LIMIT 1')).rows[0];
        if (!cur) return { version: 0, entries: [], note: null };
        const body = pj(cur.entries) || {};
        const entries = Array.isArray(body.entries) ? body.entries : [];
        return { version: cur.version, note: cur.note, publishedBy: cur.created_by, publishedAt: cur.created_at, count: entries.length, entries, removed: body.remove || [], allowed: body.allow || [] };
      },

      async pinStatus(principal, examId) {
        await ctx.svc.rbac.authorize(principal, 'policy.view');
        const p = (await ctx.db.query('SELECT created_by, rotated_at FROM kiosk_exam_pins WHERE exam_id=$1', [examId])).rows[0];
        return { examId, set: !!p, rotatedAt: p?.rotated_at || null, rotatedBy: p?.created_by || null };
      },
    };
  },
);
