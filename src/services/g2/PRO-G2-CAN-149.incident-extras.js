import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';
import {
  conflict,
  notFound,
  forbidden,
  oneScoped,
  need,
  audit,
  put,
  rows,
  one,
  nowIso,
  ms,
  text,
  int,
  count,
  notify,
} from './_g2.js';

const MAX_FILES = 5;
const MAX_BYTES = 2 * 1024 * 1024;
const MIME = ['application/pdf', 'image/png', 'image/jpeg', 'text/plain'];
const MAGIC = {
  'application/pdf': [0x25, 0x50, 0x44, 0x46],
  'image/png': [0x89, 0x50, 0x4e, 0x47],
  'image/jpeg': [0xff, 0xd8, 0xff],
};

export default defineService(
  {
    code: 'PRO-G2-CAN-149',
    key: 'g2CanIncidentExtras',
    name: 'Explanation Attachments, Deadline Extension, Released Evidence',
    status: 'ui_untested',
    limitations:
      'Files are stored inside the database as text and are not virus-scanned here; the type check is on the first bytes only. Tested through the API with small files. Evidence is shown only after an officer releases it.',
  },
  (ctx) => {
    async function own(p, incidentId) {
      const inc = await one(
        ctx,
        'SELECT i.id, i.status, i.explanation_due_at, i.summary, i.classification, s.student_ref FROM proctoring_incidents i JOIN proctoring_sessions s ON s.id=i.session_id WHERE i.id=$1 AND i.institution_id=$2',
        [incidentId, p.inst],
      );
      if (!inc || inc.student_ref !== p.studentRef) throw notFound('No such case');
      return inc;
    }
    const fileShape = (f) => ({
      id: f.id,
      name: f.name,
      mime: f.mime,
      sizeBytes: Number(f.size_bytes),
      sha256: String(f.sha256).slice(0, 16),
      at: f.at,
    });

    return {
      async files(p, incidentId) {
        await own(p, incidentId);
        const list = await rows(
          ctx,
          'SELECT id, name, mime, size_bytes, sha256, at FROM g2_incident_files WHERE incident_id=$1 AND removed_at IS NULL ORDER BY at',
          [incidentId],
        );
        return {
          items: list.map(fileShape),
          limits: { maxFiles: MAX_FILES, maxBytes: MAX_BYTES, types: MIME },
        };
      },

      async attach(p, incidentId, { name, mime, contentBase64 } = {}) {
        const inc = await own(p, incidentId);
        if (inc.explanation_due_at && ms(inc.explanation_due_at) < ctx.clock.now())
          throw conflict('The time to add to your explanation has passed.', 'window_closed');
        const n = text(name, 'name', { max: 120 }).replace(/[\\/]/g, '_');
        if (!MIME.includes(mime))
          throw conflict(`This file type is not accepted. Use ${MIME.join(', ')}.`, 'file_type');
        const b64 = text(contentBase64, 'contentBase64', { max: Math.ceil(MAX_BYTES * 1.4) });
        const buf = Buffer.from(b64, 'base64');
        if (!buf.length) throw conflict('The file is empty.', 'file_empty');
        if (buf.length > MAX_BYTES)
          throw conflict('This file is larger than 2 MB.', 'file_too_big');
        const magic = MAGIC[mime];
        if (magic && !magic.every((b, i) => buf[i] === b))
          throw conflict('The file contents do not match its type.', 'file_mismatch');
        if (
          (await count(
            ctx,
            'SELECT COUNT(*) AS n FROM g2_incident_files WHERE incident_id=$1 AND removed_at IS NULL',
            [incidentId],
          )) >= MAX_FILES
        )
          throw conflict(`You can attach up to ${MAX_FILES} files.`, 'too_many_files');
        const id = await put(ctx, 'g2_incident_files', {
          incident_id: incidentId,
          student_ref: p.studentRef,
          name: n,
          mime,
          size_bytes: buf.length,
          sha256: sha256(buf.toString('base64')),
          content_b64: buf.toString('base64'),
          at: nowIso(ctx),
          removed_at: null,
        });
        await audit(ctx, p, 'incident.attachment.add', 'incident', incidentId, {
          id,
          bytes: buf.length,
        });
        return fileShape(
          await one(
            ctx,
            'SELECT id, name, mime, size_bytes, sha256, at FROM g2_incident_files WHERE id=$1',
            [id],
          ),
        );
      },

      async remove(p, incidentId, fileId) {
        await own(p, incidentId);
        const r = await ctx.db.query(
          'UPDATE g2_incident_files SET removed_at=$1 WHERE id=$2 AND incident_id=$3 AND removed_at IS NULL',
          [nowIso(ctx), fileId, incidentId],
        );
        if (!r.rowCount) throw notFound('No such file');
        return { removed: true };
      },

      /** Staff and the candidate can read an attachment; staff reads are audited. */
      async read(p, incidentId, fileId, { staff = false } = {}) {
        if (staff) {
          need(ctx, p, 'incident.review');
          const inc = await one(ctx, 'SELECT session_id FROM proctoring_incidents WHERE id=$1', [
            incidentId,
          ]);
          if (!inc) throw notFound('No such case');
          await oneScoped(ctx, p, inc.session_id);
        } else await own(p, incidentId);
        const f = await one(
          ctx,
          'SELECT * FROM g2_incident_files WHERE id=$1 AND incident_id=$2 AND removed_at IS NULL',
          [fileId, incidentId],
        );
        if (!f) throw notFound('No such file');
        if (staff)
          await audit(ctx, p, 'incident.attachment.read', 'incident', incidentId, { fileId });
        return { name: f.name, mime: f.mime, contentBase64: f.content_b64 };
      },

      /** Time left to explain, the extension history, and whether another request is possible. */
      async deadline(p, incidentId) {
        const inc = await own(p, incidentId);
        const now = ctx.clock.now();
        const due = inc.explanation_due_at ? ms(inc.explanation_due_at) : null;
        const reqs = await rows(
          ctx,
          'SELECT * FROM g2_deadline_extensions WHERE incident_id=$1 ORDER BY created_at',
          [incidentId],
        );
        return {
          incidentId,
          dueAt: inc.explanation_due_at,
          remainingMs: due === null ? null : due - now,
          open: due !== null && due > now,
          status: inc.status,
          extensions: reqs.map((r) => ({
            id: r.id,
            days: Number(r.days),
            reason: r.reason,
            status: r.status,
            note: r.note,
            newDueAt: r.new_due_at,
            createdAt: r.created_at,
          })),
          canRequest:
            !reqs.some((r) => r.status === 'requested') &&
            reqs.filter((r) => r.status !== 'declined').length < 2 &&
            due !== null &&
            now < due + 86400000,
        };
      },

      async requestExtension(p, incidentId, { days, reason } = {}) {
        await own(p, incidentId);
        const d = await this.deadline(p, incidentId);
        if (!d.canRequest)
          throw conflict(
            'An extension cannot be requested now. Contact the examinations office.',
            'extension_closed',
          );
        const n = int(days, 'days', { min: 1, max: 7 });
        const why = text(reason, 'reason', { min: 10, max: 500 });
        const id = await put(ctx, 'g2_deadline_extensions', {
          incident_id: incidentId,
          student_ref: p.studentRef,
          days: n,
          reason: why,
          status: 'requested',
          decided_by: null,
          decided_at: null,
          note: null,
          new_due_at: null,
          created_at: nowIso(ctx),
        });
        return { id, status: 'requested' };
      },

      /** Officer answers an extension request; granting moves the real due date. */
      async decideExtension(p, id, { grant, note } = {}) {
        need(ctx, p, 'incident.review');
        const r = await one(ctx, 'SELECT * FROM g2_deadline_extensions WHERE id=$1', [id]);
        if (!r) throw notFound('No such request');
        if (r.status !== 'requested') throw conflict('Already answered.', 'already_decided');
        const inc = await one(
          ctx,
          'SELECT id, session_id, explanation_due_at FROM proctoring_incidents WHERE id=$1',
          [r.incident_id],
        );
        await oneScoped(ctx, p, inc.session_id);
        const n = text(note, 'note', { required: !grant, max: 300 });
        let newDue = null;
        if (grant) {
          newDue = new Date(
            Math.max(ms(inc.explanation_due_at), ctx.clock.now()) + Number(r.days) * 86400000,
          ).toISOString();
          await ctx.db.query(
            'UPDATE proctoring_incidents SET explanation_due_at=$1, updated_at=$2 WHERE id=$3',
            [newDue, nowIso(ctx), inc.id],
          );
        }
        await ctx.db.query(
          'UPDATE g2_deadline_extensions SET status=$1, decided_by=$2, decided_at=$3, note=$4, new_due_at=$5 WHERE id=$6',
          [grant ? 'granted' : 'declined', p.userRef, nowIso(ctx), n || null, newDue, id],
        );
        await notify(ctx, r.student_ref, {
          kind: 'deadline',
          title: grant
            ? 'You have more time to explain'
            : 'Your request for more time was declined',
          body: grant ? `New deadline: ${newDue}` : n,
          link: `#/candidate/incident/${inc.id}`,
          dedupe: `extension:${id}`,
        });
        await audit(ctx, p, 'incident.extension.decide', 'incident', inc.id, {
          id,
          grant: !!grant,
        });
        return { id, status: grant ? 'granted' : 'declined', newDueAt: newDue };
      },

      /** An officer lets the candidate see one piece of evidence. Nothing is visible to the candidate until this is done. */
      async release(p, incidentId, evidenceId, { note } = {}) {
        need(ctx, p, 'incident.review');
        const inc = await one(ctx, 'SELECT id, session_id FROM proctoring_incidents WHERE id=$1', [
          incidentId,
        ]);
        if (!inc) throw notFound('No such case');
        await oneScoped(ctx, p, inc.session_id);
        const link = await one(
          ctx,
          "SELECT ref_id FROM incident_links WHERE incident_id=$1 AND ref_type='evidence' AND ref_id=$2",
          [incidentId, evidenceId],
        );
        if (!link) throw forbidden('That evidence is not part of this case');
        const prior = await one(
          ctx,
          'SELECT id FROM g2_evidence_releases WHERE incident_id=$1 AND evidence_id=$2',
          [incidentId, evidenceId],
        );
        if (!prior)
          await put(ctx, 'g2_evidence_releases', {
            incident_id: incidentId,
            evidence_id: evidenceId,
            released_by: p.userRef,
            note: text(note, 'note', { required: false, max: 300 }) || null,
            released_at: nowIso(ctx),
          });
        await audit(ctx, p, 'incident.evidence.release', 'incident', incidentId, { evidenceId });
        return { released: true };
      },
    };
  },
);
