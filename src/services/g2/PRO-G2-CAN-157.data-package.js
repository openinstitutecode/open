import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';
import { put, rows, nowIso } from './_g2.js';

export default defineService(
  {
    code: 'PRO-G2-CAN-157',
    key: 'g2CanDataPackage',
    name: 'Download My Data',
    status: 'ui_untested',
    limitations:
      'Builds a JSON file from the existing access bundle plus G2 records (preferences, consent summaries, messages, breaks, feedback). Recordings and images are listed, not included; they are large and are provided through a formal access request. Tested through the API.',
  },
  (ctx) => ({
    async build(p) {
      const bundle = await ctx.svc.privacyRequests.buildAccessBundle(p.studentRef);
      const sessions = await rows(
        ctx,
        'SELECT id FROM proctoring_sessions WHERE student_ref=$1 AND institution_id=$2',
        [p.studentRef, p.inst],
      );
      const ids = sessions.map((s) => s.id);
      const per = async (sql) => {
        const out = [];
        for (const id of ids) out.push(...(await rows(ctx, sql, [id])));
        return out;
      };
      const prefs = await ctx.svc.g2CanPrefs.get(p);
      const contact = await ctx.svc.g2CanEmergencyContact.get(p);
      const data = {
        generatedAt: nowIso(ctx),
        subject: p.studentRef,
        note: 'Recordings and images are listed but not included. Ask for them through an access request.',
        preferences: prefs,
        trustedPerson: contact.saved
          ? { name: contact.name, relationship: contact.relationship }
          : null,
        accessBundle: bundle,
        instructionReceipts: await per(
          'SELECT session_id, lang, sections, at FROM g2_instruction_receipts WHERE session_id=$1',
        ),
        consents: await per(
          'SELECT session_id, items, lang, at FROM g2_consents WHERE session_id=$1',
        ),
        messages: await per(
          'SELECT t.session_id, t.kind, t.subject, m.author_role, m.body, m.at FROM g2_threads t JOIN g2_thread_messages m ON m.thread_id=t.id WHERE t.session_id=$1',
        ),
        breaks: await per(
          'SELECT session_id, reason, minutes_requested, status, minutes_granted, created_at FROM g2_breaks WHERE session_id=$1',
        ),
        feedback: await per(
          'SELECT session_id, kind, score, answers, comment, at FROM g2_feedback WHERE session_id=$1',
        ),
      };
      const text = JSON.stringify(data, null, 2);
      const digest = sha256(text);
      await put(ctx, 'g2_data_downloads', {
        student_ref: p.studentRef,
        sha256: digest,
        bytes: Buffer.byteLength(text),
        sections: Object.keys(data),
        at: nowIso(ctx),
      });
      return {
        fileName: `my-exam-data-${new Date(ctx.clock.now()).toISOString().slice(0, 10)}.json`,
        mime: 'application/json',
        sha256: digest,
        bytes: Buffer.byteLength(text),
        content: text,
      };
    },

    async history(p) {
      const list = await rows(
        ctx,
        'SELECT id, sha256, bytes, at FROM g2_data_downloads WHERE student_ref=$1 ORDER BY at DESC',
        [p.studentRef],
      );
      return {
        items: list.map((r) => ({
          id: r.id,
          sha256: String(r.sha256).slice(0, 16),
          bytes: Number(r.bytes),
          at: r.at,
        })),
      };
    },
  }),
);
