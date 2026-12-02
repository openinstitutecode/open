import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { iso, j, pj, uuid } from '../../kernel/util.js';
import { clean, registerConsumer } from './_util.js';

export default defineService(
  { code: 'PRO-B5-NOT-004', key: 'b5NotifOutbox', name: 'Transactional Notification Outbox', status: 'built' },
  (ctx) => {
    const S = () => ctx.svc;
    const svc = {
      /**
       * Renders and persists a notification. Call inside the caller's transaction so the message exists exactly when the state change does.
       * Returns { id, duplicate } — a repeated (template, recipient, scope) returns the original instead of queueing a second message.
       */
      async enqueue({ templateCode, recipientKind, recipientRef, vars = {}, scope, locale, sendAt, consent, purpose }) {
        const loc = S().b5NotifLocale.resolve(locale);
        let tpl; try { tpl = await S().b5NotifTemplates.get(templateCode, loc); } catch (e) { if (loc !== 'en') tpl = await S().b5NotifTemplates.get(templateCode, 'en'); else throw e; }
        const P = S().b5NotifTemplates.PURPOSES[tpl.purpose]; if (purpose && purpose !== tpl.purpose) throw badRequest('purpose does not match the template');
        if (!P.kinds.includes(recipientKind)) throw badRequest('this template may not be sent to that kind of recipient');
        const dedupeKey = S().b5NotifDedupe.key({ templateCode, recipientRef, scope }); const dup = await S().b5NotifDedupe.existing(dedupeKey); if (dup) return { id: dup.id, duplicate: true, status: dup.status };
        const { vars: safe } = S().b5NotifRedaction.dropForbiddenVars(vars);
        const r = S().b5NotifLocale.render(tpl, safe, tpl.locale);
        const subject = S().b5NotifRedaction.redact(r.subject).slice(0, 200); const body = S().b5NotifRedaction.redact(r.body).slice(0, 2000);
        const consentOk = consent ?? P.essential; const sel = S().b5NotifChannels.select({ recipientKind, purpose: tpl.purpose, templateChannels: tpl.channels, consent: consentOk });
        const id = uuid(); const now = iso(ctx.clock.now()); const when = sendAt ? iso(Date.parse(sendAt)) : now;
        const status = !P.essential && !consentOk ? 'suppressed' : 'queued';
        try {
          await ctx.db.query('INSERT INTO b5_notifications (id,dedupe_key,template_code,template_version,locale,recipient_ref,recipient_kind,purpose,channel,channels_tried,status,attempts,next_attempt_at,send_at,subject,body,consent,created_at,updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,0,$12,$12,$13,$14,$15,$16,$16)',
            [id, dedupeKey, templateCode, tpl.version, tpl.locale, clean(recipientRef, 120), recipientKind, tpl.purpose, sel.channels[0] || 'none', '[]', status, when, subject, body, consentOk ? 1 : 0, now]);
        } catch (e) { if (ctx.db.isUniqueViolation(e)) { const d = await S().b5NotifDedupe.existing(dedupeKey); return { id: d.id, duplicate: true, status: d.status }; } throw e; }
        await S().b5NotifHistory.transition(id, status, { reason: status === 'suppressed' ? 'no consent for non-essential message' : undefined, unfilled: r.unfilled });
        return { id, duplicate: false, status, channel: sel.channels[0] || null };
      },
      /** Sends due messages. A failing optional provider is cut off by its circuit so other channels keep flowing. */
      async dispatchDue({ limit = 25 } = {}) {
        const now = iso(ctx.clock.now()); const rows = (await ctx.db.query("SELECT * FROM b5_notifications WHERE status='queued' AND next_attempt_at <= $1 ORDER BY next_attempt_at LIMIT $2", [now, limit])).rows; const out = { sent: 0, retried: 0, failed: 0, fellBack: 0 };
        for (const row of rows) {
          const claim = await ctx.db.query("UPDATE b5_notifications SET status='sending', updated_at=$1 WHERE id=$2 AND status='queued'", [now, row.id]); if (!claim.rowCount) continue;
          if (row.channel === 'none') { await S().b5NotifHistory.transition(row.id, 'failed', { code: 'invalid_recipient', reason: 'no approved channel configured' }, { last_error: 'no_channel' }); out.failed++; continue; }
          const tried = [...pj(row.channels_tried, []), row.channel]; const provider = { email: 'smtp', sms: 'sms', ops: 'smtp' }[row.channel];
          let result; try { result = await S().b5OptionalDeps.guard(provider, () => svc.send(row)); } catch (e) { result = { degraded: true, error: e.message }; }
          if (!result.degraded) { await S().b5NotifHistory.transition(row.id, 'sent', { channel: row.channel }, { channels_tried: JSON.stringify(tried), attempts: Number(row.attempts) + 1, provider_ref: result.value?.ref || null }); out.sent++; await S().b6NotificationCosts?.record(row.channel, 1, row.id).catch(() => {}); continue; }
          const err = S().b5NotifProviderErrors.normalize(result.error || 'unavailable'); const upd = { ...row, channels_tried: JSON.stringify(tried), attempts: Number(row.attempts) + 1 };
          const fb = S().b5NotifFallback.next(upd, err);
          if (fb) { await S().b5NotifHistory.transition(row.id, 'queued', { failed: row.channel, code: err.code, fallbackTo: fb }, { channel: fb, channels_tried: upd.channels_tried, attempts: upd.attempts, next_attempt_at: now, last_error: err.code }); out.fellBack++; continue; }
          const next = err.retryable ? S().b5NotifRetry.nextAttemptAt(upd.attempts) : null;
          if (next) { await S().b5NotifHistory.transition(row.id, 'queued', { code: err.code, retryAt: next }, { channel: pj(row.channels_tried, [])[0] || row.channel, channels_tried: '[]', attempts: upd.attempts, next_attempt_at: next, last_error: err.code }); out.retried++; }
          else { await S().b5NotifHistory.transition(row.id, upd.attempts >= S().b5NotifRetry.policy.maxAttempts ? 'dead' : 'failed', { code: err.code }, { channels_tried: upd.channels_tried, attempts: upd.attempts, last_error: err.code }); out.failed++; await S().opsAlerts.raise('notification_failed', row.id, { code: err.code, purpose: row.purpose }).catch(() => {}); }
        }
        return out;
      },
      /** Provider call. Tests (and alternative providers) replace it with ctx.b5Send(row). */
      async send(row) {
        if (ctx.b5Send) return ctx.b5Send(row);
        const D = S().delivery;
        if (row.recipient_kind === 'ops') { const r = await D.sendOps({ subject: row.subject, text: row.body }); if (!r.email && !r.pager) throw new Error(`ops channels failed: ${r.errors.join('; ') || 'none configured'}`); return { ref: null }; }
        const r = await D.sendCandidate({ studentRef: row.recipient_ref, subject: row.subject, text: row.body });
        if (row.channel === 'email' ? !r.email : !r.sms) throw new Error(r.errors.join('; ') || `no ${row.channel} contact`);
        return { ref: null };
      },
    };
    // Built-in consumer: confirms a submission to the candidate and tells operators about dead jobs.
    registerConsumer(ctx, { name: 'notification-service', eventTypes: ['session.submitted', 'job.dead'], maxSensitivity: 'internal',
      handler: async (ev) => {
        if (ev.type === 'session.submitted') {
          const s = (await ctx.db.query('SELECT student_ref FROM proctoring_sessions WHERE id=$1', [ev.payload.sessionId])).rows[0]; if (!s) return;
          await svc.enqueue({ templateCode: 'submission_received', recipientKind: 'candidate', recipientRef: s.student_ref, scope: ev.payload.sessionId, vars: { examId: ev.payload.examId, receipt: ev.payload.receipt || '' } });
        } else if (ev.type === 'job.dead') await svc.enqueue({ templateCode: 'ops_job_dead', recipientKind: 'ops', recipientRef: 'ops', scope: ev.payload.jobId, vars: { jobId: ev.payload.jobId, jobType: ev.payload.jobType, attempts: ev.payload.attempts ?? '?' } });
      } });
    return svc;
  },
);
