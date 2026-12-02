import { defineService } from '../../kernel/define.js';
import {
  need,
  oneScoped,
  rows,
  put,
  nowIso,
  text,
  badRequest,
  marks,
  eventWords,
  audit,
  ms,
} from './_g3.js';

const MAX_EVENTS = 20;

export default defineService(
  {
    code: 'PRO-G3-DSK-228',
    key: 'g3DskIncidentFromMoment',
    name: 'Raise an Incident from a Timeline Moment',
    status: 'ui_untested',
    limitations:
      'The draft summary lists only what the records say happened and when. A person must read it, may change it, and must still decide the incident is worth raising. Creation goes through the ordinary incident service.',
  },
  (ctx) => {
    async function load(sessionId, eventIds, alertIds) {
      const ev = eventIds.length
        ? await rows(
            ctx,
            `SELECT id, session_id, type, severity, occurred_at FROM proctoring_events WHERE id IN (${marks(eventIds)}) ORDER BY occurred_at`,
            eventIds,
          )
        : [];
      const al = alertIds.length
        ? await rows(
            ctx,
            `SELECT id, session_id, title, severity, created_at FROM proctoring_alerts WHERE id IN (${marks(alertIds)}) ORDER BY created_at`,
            alertIds,
          )
        : [];
      if (ev.length !== eventIds.length || ev.some((e) => e.session_id !== sessionId))
        throw badRequest(
          'Some of those events do not belong to this session',
          { fields: ['eventIds'] },
          'event_mismatch',
        );
      if (al.length !== alertIds.length || al.some((a) => a.session_id !== sessionId))
        throw badRequest(
          'Some of those alerts do not belong to this session',
          { fields: ['alertIds'] },
          'alert_mismatch',
        );
      return { ev, al };
    }
    const clock = (v) => new Date(ms(v)).toISOString().slice(11, 19);

    return {
      /** A factual starting text for the summary, built from the chosen moments. Nothing is saved. */
      async draft(p, sessionId, { eventIds = [], alertIds = [] } = {}) {
        need(ctx, p, 'incident.open', 'incident.open.assigned');
        await oneScoped(ctx, p, sessionId);
        if (!Array.isArray(eventIds) || !Array.isArray(alertIds))
          throw badRequest('eventIds and alertIds must be lists');
        if (eventIds.length + alertIds.length === 0)
          throw badRequest(
            'Choose at least one moment',
            { fields: ['eventIds'] },
            'nothing_chosen',
          );
        if (eventIds.length > MAX_EVENTS)
          throw badRequest(`Choose at most ${MAX_EVENTS} events`, { fields: ['eventIds'] });
        const { ev, al } = await load(sessionId, eventIds, alertIds);
        const lines = [
          ...ev.map((e) => ({
            at: ms(e.occurred_at),
            text: `${clock(e.occurred_at)} (UTC): ${eventWords(e.type)}.`,
          })),
          ...al.map((a) => ({
            at: ms(a.created_at),
            text: `${clock(a.created_at)} (UTC): an indicator was raised: ${a.title}.`,
          })),
        ].sort((a, b) => a.at - b.at);
        return {
          sessionId,
          summary: `The records show the following for this session:\n${lines.map((l) => `- ${l.text}`).join('\n')}\nWhat I observed myself: `,
          linked: { events: ev.length, alerts: al.length },
          reminder: 'Add what you saw yourself. Say what happened, not what it means.',
        };
      },

      async create(p, sessionId, { eventIds = [], alertIds = [], summary } = {}) {
        need(ctx, p, 'incident.open', 'incident.open.assigned');
        await oneScoped(ctx, p, sessionId);
        const body = text(summary, 'summary', { min: 20, max: 1500 });
        if (/what i observed myself:\s*$/i.test(body))
          throw badRequest(
            'Add what you observed yourself before opening the incident',
            { fields: ['summary'] },
            'draft_unfinished',
          );
        await load(sessionId, eventIds, alertIds);
        const made = await ctx.svc.b8InvTriage.create(p, sessionId, {
          summary: body,
          eventIds,
          alertIds,
        });
        const iid = made.id || made.incidentId;
        await put(ctx, 'g3_incident_moments', {
          incident_id: iid,
          session_id: sessionId,
          event_ids: [...eventIds, ...alertIds],
          actor: p.userRef,
          at: nowIso(ctx),
        });
        await audit(ctx, p, 'desk.incident_from_moment', 'incident', iid, {
          events: eventIds.length,
          alerts: alertIds.length,
        });
        return { ...made, incidentId: iid };
      },
    };
  },
);
