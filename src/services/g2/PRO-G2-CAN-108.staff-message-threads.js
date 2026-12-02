import { defineService } from '../../kernel/define.js';
import {
  conflict,
  forbidden,
  notFound,
  candSession,
  oneScoped,
  scopedSessions,
  need,
  audit,
  put,
  one,
  rows,
  nowIso,
  text,
  oneOfList,
  FINISHED,
  notify,
  count,
  ms,
} from './_g2.js';

const CAND_KINDS = ['identity_help', 'question', 'problem'];

export default defineService(
  {
    code: 'PRO-G2-CAN-108',
    key: 'g2CanThreads',
    name: 'Candidate and Staff Message Threads',
    status: 'ui_untested',
    limitations:
      'Messages are delivered by polling the API, tested with candidate and staff principals. Nothing pushes a message to the screen instantly, and no real staff desk page (batch G3) reads these threads yet except through the desk routes tested here.',
  },
  (ctx) => {
    const shapeMsg = (m) => ({
      id: m.id,
      from: m.author_role,
      body: m.body,
      at: m.at,
      read: !!m.read_at,
    });
    async function view(thread, { forCandidate }) {
      const msgs = await rows(
        ctx,
        'SELECT * FROM g2_thread_messages WHERE thread_id=$1 ORDER BY at, id',
        [thread.id],
      );
      const unread = msgs.filter(
        (m) =>
          !m.read_at &&
          (forCandidate ? m.author_role !== 'candidate' : m.author_role === 'candidate'),
      ).length;
      return {
        id: thread.id,
        sessionId: thread.session_id,
        kind: thread.kind,
        subject: thread.subject,
        status: thread.status,
        createdAt: thread.created_at,
        updatedAt: thread.updated_at,
        unread,
        messages: msgs.map(shapeMsg),
      };
    }
    async function addMessage(thread, role, author, body) {
      const id = await put(ctx, 'g2_thread_messages', {
        thread_id: thread.id,
        author_role: role,
        author,
        body,
        at: nowIso(ctx),
        read_at: null,
      });
      return id;
    }
    async function mine(p, sessionId, threadId) {
      await candSession(ctx, p, sessionId);
      const t = await one(ctx, 'SELECT * FROM g2_threads WHERE id=$1 AND session_id=$2', [
        threadId,
        sessionId,
      ]);
      if (!t) throw notFound('No such conversation');
      return t;
    }
    async function staffThread(p, threadId) {
      need(ctx, p, 'live.board.view', 'session.message');
      const t = await one(ctx, 'SELECT * FROM g2_threads WHERE id=$1', [threadId]);
      if (!t) throw notFound('No such conversation');
      await oneScoped(ctx, p, t.session_id);
      return t;
    }

    return {
      async list(p, sessionId, { kind = null } = {}) {
        await candSession(ctx, p, sessionId);
        const params = [sessionId];
        let sql = 'SELECT * FROM g2_threads WHERE session_id=$1';
        if (kind) {
          oneOfList(kind, [...CAND_KINDS, 'staff'], 'kind');
          params.push(kind);
          sql += ' AND kind=$2';
        }
        const list = await rows(ctx, `${sql} ORDER BY updated_at DESC`, params);
        const items = [];
        for (const t of list) items.push(await view(t, { forCandidate: true }));
        return { items, unread: items.reduce((a, t) => a + t.unread, 0) };
      },

      async open(p, sessionId, { kind, subject, body } = {}) {
        const s = await candSession(ctx, p, sessionId);
        if (FINISHED.includes(s.state))
          throw conflict('Your session has ended.', 'session_finished');
        oneOfList(kind, CAND_KINDS, 'kind');
        const subj = text(subject, 'subject', { min: 3, max: 120 });
        const msg = text(body, 'body', { min: 3, max: 1500 });
        const openCount = await count(
          ctx,
          "SELECT COUNT(*) AS n FROM g2_threads WHERE session_id=$1 AND status<>'closed' AND kind<>'staff'",
          [sessionId],
        );
        if (openCount >= 5)
          throw conflict(
            'You already have five open conversations. Wait for a reply or add to one of them.',
            'too_many_open',
          );
        const now = nowIso(ctx);
        const id = await put(ctx, 'g2_threads', {
          session_id: sessionId,
          kind,
          subject: subj,
          status: 'open',
          created_at: now,
          updated_at: now,
        });
        const t = await one(ctx, 'SELECT * FROM g2_threads WHERE id=$1', [id]);
        await addMessage(t, 'candidate', p.userRef, msg);
        if (kind === 'question')
          await ctx
            .record(sessionId, { type: 'candidate_question_asked', payload: { threadId: id } })
            .catch(() => {});
        return view(t, { forCandidate: true });
      },

      async reply(p, sessionId, threadId, { body } = {}) {
        const t = await mine(p, sessionId, threadId);
        if (t.status === 'closed')
          throw conflict(
            'This conversation is closed. Start a new one if you still need help.',
            'thread_closed',
          );
        const msg = text(body, 'body', { min: 1, max: 1500 });
        const recent = await count(
          ctx,
          'SELECT COUNT(*) AS n FROM g2_thread_messages WHERE thread_id=$1 AND author_role=$2 AND at>=$3',
          [threadId, 'candidate', new Date(ctx.clock.now() - 3600000).toISOString()],
        );
        if (recent >= 20)
          throw conflict(
            'That is a lot of messages in an hour. Wait for a reply.',
            'too_many_messages',
          );
        await addMessage(t, 'candidate', p.userRef, msg);
        await ctx.db.query("UPDATE g2_threads SET status='open', updated_at=$1 WHERE id=$2", [
          nowIso(ctx),
          threadId,
        ]);
        return view(await one(ctx, 'SELECT * FROM g2_threads WHERE id=$1', [threadId]), {
          forCandidate: true,
        });
      },

      async markRead(p, sessionId, threadId) {
        await mine(p, sessionId, threadId);
        const r = await ctx.db.query(
          "UPDATE g2_thread_messages SET read_at=$1 WHERE thread_id=$2 AND author_role<>'candidate' AND read_at IS NULL",
          [nowIso(ctx), threadId],
        );
        return { marked: r.rowCount };
      },

      async unread(p, sessionId) {
        await candSession(ctx, p, sessionId);
        const n = await count(
          ctx,
          "SELECT COUNT(*) AS n FROM g2_thread_messages m JOIN g2_threads t ON t.id=m.thread_id WHERE t.session_id=$1 AND m.author_role<>'candidate' AND m.read_at IS NULL",
          [sessionId],
        );
        return { unread: n };
      },

      /** Staff: open conversations in their scope, oldest first. */
      async queue(p, { kind = null } = {}) {
        need(ctx, p, 'live.board.view');
        const ids = new Set((await scopedSessions(ctx, p)).map((s) => s.id));
        const params = [];
        let sql = "SELECT * FROM g2_threads WHERE status='open'";
        if (kind) {
          params.push(kind);
          sql += ' AND kind=$1';
        }
        const list = (await rows(ctx, `${sql} ORDER BY updated_at`, params)).filter((t) =>
          ids.has(t.session_id),
        );
        const items = [];
        for (const t of list) {
          const v = await view(t, { forCandidate: false });
          items.push({ ...v, waitingMs: ctx.clock.now() - ms(t.updated_at) });
        }
        return { items };
      },

      async forSession(p, sessionId) {
        need(ctx, p, 'live.board.view');
        await oneScoped(ctx, p, sessionId);
        const list = await rows(
          ctx,
          'SELECT * FROM g2_threads WHERE session_id=$1 ORDER BY updated_at DESC',
          [sessionId],
        );
        const items = [];
        for (const t of list) items.push(await view(t, { forCandidate: false }));
        return { items };
      },

      /** Staff start a message to a candidate (shown in the message panel). */
      async message(p, sessionId, { subject, body } = {}) {
        need(ctx, p, 'session.message', 'live.board.view');
        const s = await oneScoped(ctx, p, sessionId);
        const subj = text(subject || 'Message from your invigilator', 'subject', {
          min: 3,
          max: 120,
        });
        const msg = text(body, 'body', { min: 3, max: 1500 });
        const now = nowIso(ctx);
        const id = await put(ctx, 'g2_threads', {
          session_id: sessionId,
          kind: 'staff',
          subject: subj,
          status: 'answered',
          created_at: now,
          updated_at: now,
        });
        const t = await one(ctx, 'SELECT * FROM g2_threads WHERE id=$1', [id]);
        await addMessage(t, 'staff', p.userRef, msg);
        await notify(ctx, s.student_ref, {
          kind: 'message',
          title: 'A message from your invigilator',
          body: subj,
          link: `#/candidate/session/${sessionId}/exam`,
          dedupe: `thread:${id}:1`,
        });
        await audit(ctx, p, 'thread.staff_message', 'session', sessionId, { threadId: id });
        return view(t, { forCandidate: false });
      },

      async answer(p, threadId, { body, close = false } = {}) {
        const t = await staffThread(p, threadId);
        if (t.status === 'closed') throw conflict('This conversation is closed.', 'thread_closed');
        const msg = text(body, 'body', { min: 1, max: 1500 });
        await addMessage(t, 'staff', p.userRef, msg);
        await ctx.db.query('UPDATE g2_threads SET status=$1, updated_at=$2 WHERE id=$3', [
          close ? 'closed' : 'answered',
          nowIso(ctx),
          threadId,
        ]);
        const s = await one(ctx, 'SELECT student_ref FROM proctoring_sessions WHERE id=$1', [
          t.session_id,
        ]);
        const n = await count(
          ctx,
          'SELECT COUNT(*) AS n FROM g2_thread_messages WHERE thread_id=$1',
          [threadId],
        );
        await notify(ctx, s.student_ref, {
          kind: 'reply',
          title: 'You have a reply',
          body: t.subject,
          link: `#/candidate/session/${t.session_id}/exam`,
          dedupe: `thread:${threadId}:${n}`,
        });
        await audit(ctx, p, 'thread.answer', 'session', t.session_id, { threadId });
        return view(await one(ctx, 'SELECT * FROM g2_threads WHERE id=$1', [threadId]), {
          forCandidate: false,
        });
      },

      async close(p, threadId) {
        const t = await staffThread(p, threadId);
        if (!['open', 'answered'].includes(t.status)) throw forbidden('Already closed');
        await ctx.db.query("UPDATE g2_threads SET status='closed', updated_at=$1 WHERE id=$2", [
          nowIso(ctx),
          threadId,
        ]);
        await audit(ctx, p, 'thread.close', 'session', t.session_id, { threadId });
        return { id: threadId, status: 'closed' };
      },
    };
  },
);
