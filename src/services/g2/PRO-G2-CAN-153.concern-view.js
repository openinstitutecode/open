import { defineService } from '../../kernel/define.js';
import { EVENTS } from '../../kernel/events.js';
import { createHash } from 'node:crypto';
import { notFound, forbidden, rows, one, count } from './_g2.js';

export default defineService(
  {
    code: 'PRO-G2-CAN-153',
    key: 'g2CanConcernView',
    name: 'What the Concern Is Based On',
    status: 'ui_untested',
    limitations:
      'Shows the plain-language events and lets the candidate view only evidence an officer released. The bytes are decrypted and the stored hash is re-checked before release, and every view is logged. Tested with a sealed test image through the API; a real recording was not played in a browser.',
  },
  (ctx) => ({
    /** Decrypts one released item for the candidate whose case it is. Nothing else can be read this way. */
    async readReleased(p, incidentId, evidenceId, ip = null) {
      const inc = await one(
        ctx,
        'SELECT i.session_id, s.student_ref FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1 AND i.institution_id=$2',
        [incidentId, p.inst],
      );
      if (!inc || inc.student_ref !== p.studentRef) throw notFound('No such case');
      const rel = await one(
        ctx,
        'SELECT evidence_id FROM g2_evidence_releases WHERE incident_id=$1 AND evidence_id=$2',
        [incidentId, evidenceId],
      );
      const log = (allowed, purpose) =>
        ctx.svc.evidenceAudit.log({
          evidenceId,
          actor: p.userRef,
          role: 'candidate',
          action: 'view',
          purpose,
          allowed,
          ip,
        });
      if (!rel) {
        await log(false, 'candidate tried to view evidence that was not released');
        throw forbidden('That item has not been released to you', 'evidence_not_released');
      }
      const r = await ctx.svc.evidenceRegistry.get(evidenceId);
      if (r.state !== 'sealed') {
        await log(false, 'candidate viewing released evidence: not sealed');
        throw forbidden(`This item is ${r.state}`, 'evidence_unavailable');
      }
      await ctx.svc.b6Quarantine?.assertTrusted(r.id);
      const dek = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id);
      const bytes = ctx.svc.evidenceCrypto.readAll(dek, r.session_id, r.id, r.size_bytes);
      if (createHash('sha256').update(bytes).digest('hex') !== r.sha256) {
        await log(false, 'candidate viewing released evidence [HASH MISMATCH]');
        throw forbidden(
          'This item failed its integrity check and cannot be shown',
          'evidence_integrity',
        );
      }
      await log(true, 'candidate viewing evidence released for their own case');
      return { bytes, mime: r.mime, sha256: r.sha256 };
    },

    async view(p, incidentId) {
      const inc = await one(
        ctx,
        'SELECT i.id, i.summary, i.classification, i.status, i.session_id, i.created_at, s.student_ref FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1 AND i.institution_id=$2',
        [incidentId, p.inst],
      );
      if (!inc || inc.student_ref !== p.studentRef) throw notFound('No such case');
      const links = await rows(
        ctx,
        'SELECT ref_type, ref_id FROM incident_links WHERE incident_id=$1',
        [incidentId],
      );
      const eventIds = links.filter((l) => l.ref_type === 'event').map((l) => l.ref_id);
      const moments = [];
      for (const id of eventIds) {
        const e = await one(
          ctx,
          'SELECT type, occurred_at FROM proctoring_events WHERE id=$1 AND session_id=$2',
          [id, inc.session_id],
        );
        const def = e && EVENTS[e.type];
        if (!def || ['ai', 'review'].includes(def.category)) continue;
        moments.push({ at: e.occurred_at, what: def.desc });
      }
      moments.sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const released = await rows(
        ctx,
        'SELECT r.evidence_id, r.note, r.released_at, e.kind, e.mime, e.size_bytes, e.captured_at FROM g2_evidence_releases r JOIN proctoring_evidence e ON e.id=r.evidence_id WHERE r.incident_id=$1 ORDER BY r.released_at',
        [incidentId],
      );
      const flags = links.filter((l) => l.ref_type === 'alert').length;
      const held = links.filter((l) => l.ref_type === 'evidence').length;
      return {
        incidentId,
        classification: inc.classification,
        summary: inc.summary,
        status: inc.status,
        moments,
        automatedFlags: flags
          ? `${flags} automated flag${flags === 1 ? ' was' : 's were'} raised. They only point a person to a moment; a person reviewed them.`
          : null,
        evidence: {
          heldCount: held,
          released: released.map((r) => ({
            id: r.evidence_id,
            kind: r.kind,
            mime: r.mime,
            sizeBytes: r.size_bytes === null ? null : Number(r.size_bytes),
            capturedAt: r.captured_at,
            releasedAt: r.released_at,
            note: r.note,
          })),
        },
        howToSee:
          held > released.length
            ? 'Some items are still held. Write in your explanation what you would like to see and why; the officer will decide what to release.'
            : 'All items linked to this case have been released.',
        decidesNothing: 'Nothing here is a finding. You can explain before any finding is made.',
        total: await count(ctx, 'SELECT COUNT(*) AS n FROM incident_links WHERE incident_id=$1', [
          incidentId,
        ]),
      };
    },
  }),
);
