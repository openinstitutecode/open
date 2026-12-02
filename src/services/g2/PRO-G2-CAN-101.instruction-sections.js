import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';
import {
  badRequest,
  conflict,
  candSession,
  policyOf,
  put,
  rows,
  one,
  nowIso,
  audit,
  oneScoped,
  need,
  FINISHED,
  text,
  int,
  LANGS,
  oneOfList,
} from './_g2.js';

const MAX_DWELL_MS = 30 * 60 * 1000;

export default defineService(
  {
    code: 'PRO-G2-CAN-101',
    key: 'g2CanInstructions',
    name: 'Instructions Reader With Read-Receipt',
    status: 'ui_untested',
    limitations:
      'Tested through the API with a candidate principal. The reading page was not opened with a real screen reader or on a real phone. Dwell time is what the page reports; the server cannot see whether the candidate truly read the text.',
  },
  (ctx) => {
    const T = () => ctx.svc.g2CanTranslations;
    const pair = (key) => T().both(key);

    /** Builds the sections from what the policy for this attempt actually requires, in both languages. */
    async function build(p, sessionId) {
      const s = await candSession(ctx, p, sessionId);
      const base = await ctx.svc.b8CanInstructions.instructions(p, sessionId);
      const pol = policyOf(s);
      const steps = base.steps || [];
      const put2 = (list, english) => {
        const hit = T().translateText(english, 'sw');
        list.push({ en: english, sw: hit.translated ? hit.text : null });
      };
      const place = [];
      const monitoring = [];
      const browser = [];
      const problems = [];
      for (const step of steps) {
        const key = T().translateText(step, 'sw').key;
        if (key === 'step.place') put2(place, step);
        else if (key === 'step.seb') put2(browser, step);
        else if (key === 'step.problems') put2(problems, step);
        else put2(monitoring, step);
      }
      for (const k of ['before.1', 'before.2']) place.push(pair(k));
      const sections = [
        { key: 'before', title: pair('section.before'), items: place },
        { key: 'monitoring', title: pair('section.monitoring'), items: monitoring },
        ...(browser.length
          ? [{ key: 'browser', title: pair('section.browser'), items: browser }]
          : []),
        {
          key: 'during',
          title: pair('section.during'),
          items: ['during.1', 'during.2', 'during.3'].map(pair),
        },
        { key: 'problems', title: pair('section.problems'), items: problems },
        { key: 'finish', title: pair('section.finish'), items: ['finish.1', 'finish.2'].map(pair) },
      ].filter((sec) => sec.items.length);
      return { session: s, base, sections, policy: pol };
    }

    return {
      /** Sections, how many were read, and the receipt if there is one. */
      async sections(p, sessionId, { lang = 'en' } = {}) {
        oneOfList(lang, LANGS, 'lang');
        const { base, sections } = await build(p, sessionId);
        const reads = await rows(
          ctx,
          'SELECT section_key, dwell_ms, at FROM g2_instruction_reads WHERE session_id=$1',
          [sessionId],
        );
        const readMap = new Map(reads.map((r) => [r.section_key, r]));
        const receipt = await one(
          ctx,
          'SELECT id, lang, sections, total_dwell_ms, at FROM g2_instruction_receipts WHERE session_id=$1',
          [sessionId],
        );
        const out = sections.map((sec) => ({
          ...sec,
          read: readMap.has(sec.key),
          readAt: readMap.get(sec.key)?.at || null,
          dwellMs: readMap.get(sec.key) ? Number(readMap.get(sec.key).dwell_ms) : 0,
        }));
        return {
          sessionId,
          exam: base.exam,
          durationMinutes: base.durationMinutes,
          lang,
          translationReviewed: false,
          sections: out,
          progress: {
            read: out.filter((x) => x.read).length,
            total: out.length,
            complete: out.every((x) => x.read),
          },
          receipt: receipt
            ? { code: receiptCode(sessionId, receipt.at), at: receipt.at, lang: receipt.lang }
            : null,
        };
      },

      /** Marks one section read. Idempotent: reading again only increases the recorded time. */
      async markRead(p, sessionId, { sectionKey, dwellMs = 0, lang = 'en' } = {}) {
        const s = await candSession(ctx, p, sessionId);
        if (FINISHED.includes(s.state))
          throw conflict('Your session has ended.', 'session_finished');
        oneOfList(lang, LANGS, 'lang');
        const key = text(sectionKey, 'sectionKey', { max: 40 });
        const dwell = int(Math.round(Number(dwellMs) || 0), 'dwellMs', {
          min: 0,
          max: MAX_DWELL_MS,
        });
        const { sections } = await build(p, sessionId);
        if (!sections.some((x) => x.key === key))
          throw badRequest(
            'That section is not part of your instructions',
            { fields: ['sectionKey'] },
            'unknown_section',
          );
        const prior = await one(
          ctx,
          'SELECT id, dwell_ms FROM g2_instruction_reads WHERE session_id=$1 AND section_key=$2',
          [sessionId, key],
        );
        if (prior) {
          await ctx.db.query('UPDATE g2_instruction_reads SET dwell_ms=$1, lang=$2 WHERE id=$3', [
            Math.max(Number(prior.dwell_ms), dwell),
            lang,
            prior.id,
          ]);
        } else {
          await put(ctx, 'g2_instruction_reads', {
            session_id: sessionId,
            section_key: key,
            lang,
            dwell_ms: dwell,
            at: nowIso(ctx),
          });
        }
        const done = Number(
          (
            await one(ctx, 'SELECT COUNT(*) AS n FROM g2_instruction_reads WHERE session_id=$1', [
              sessionId,
            ])
          ).n,
        );
        return { sectionKey: key, read: true, readCount: done, total: sections.length };
      },

      /** The receipt exists only when every section was read. It also acknowledges the instructions in the older flow. */
      async receipt(p, sessionId, { lang = 'en' } = {}) {
        const s = await candSession(ctx, p, sessionId);
        if (FINISHED.includes(s.state))
          throw conflict('Your session has ended.', 'session_finished');
        oneOfList(lang, LANGS, 'lang');
        const { sections } = await build(p, sessionId);
        const reads = await rows(
          ctx,
          'SELECT section_key, dwell_ms FROM g2_instruction_reads WHERE session_id=$1',
          [sessionId],
        );
        const have = new Set(reads.map((r) => r.section_key));
        const missing = sections.filter((x) => !have.has(x.key)).map((x) => x.key);
        if (missing.length)
          throw conflict('Read every section first.', 'sections_unread', { missing });
        let row = await one(ctx, 'SELECT * FROM g2_instruction_receipts WHERE session_id=$1', [
          sessionId,
        ]);
        if (!row) {
          const total = reads.reduce((a, r) => a + Number(r.dwell_ms), 0);
          await put(ctx, 'g2_instruction_receipts', {
            session_id: sessionId,
            lang,
            sections: sections.length,
            total_dwell_ms: total,
            at: nowIso(ctx),
          });
          row = await one(ctx, 'SELECT * FROM g2_instruction_receipts WHERE session_id=$1', [
            sessionId,
          ]);
          await ctx.svc.b8CanInstructions.acknowledge(p, sessionId);
          await ctx
            .record(sessionId, {
              type: 'instructions_read',
              payload: { sections: sections.length, lang },
            })
            .catch(() => {});
        }
        return {
          code: receiptCode(sessionId, row.at),
          at: row.at,
          lang: row.lang,
          sections: Number(row.sections),
        };
      },

      /** For staff: has this candidate read the instructions? */
      async forStaff(p, sessionId) {
        need(ctx, p, 'live.board.view');
        await oneScoped(ctx, p, sessionId);
        const r = await one(
          ctx,
          'SELECT at, sections FROM g2_instruction_receipts WHERE session_id=$1',
          [sessionId],
        );
        await audit(ctx, p, 'instructions.receipt.read', 'session', sessionId, {});
        return { sessionId, read: !!r, at: r?.at || null, sections: r ? Number(r.sections) : 0 };
      },
    };

    function receiptCode(sessionId, at) {
      return `R-${sha256(`${sessionId}|instructions|${at}`).slice(0, 8).toUpperCase()}`;
    }
  },
);
