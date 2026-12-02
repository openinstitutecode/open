import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { coverage, list, record } from '../qa/_runs.js';

export const READERS = ['NVDA', 'JAWS', 'VoiceOver', 'TalkBack', 'Narrator'];
const ANNOUNCE_AT_MS = [30 * 60000, 10 * 60000, 5 * 60000, 60000, 30000];
const fmt = (ms) => { const m = Math.floor(ms / 60000); const s = Math.round((ms % 60000) / 1000); return m ? `${m} minute${m === 1 ? '' : 's'}${s ? ` ${s} seconds` : ''}` : `${s} seconds`; };

export default defineService(
  { code: 'PRO-ACC-002', key: 'screenReader', name: 'Screen Reader Compatibility', status: 'blackbox',
    limitations: 'Tested: the server-side accessibility contract that any interface must follow (roles, labels, live-region politeness, timer announcement schedule at 30/10/5/1 minutes and 30 seconds, status-board row sentences) and a recorder with a coverage matrix for manual runs with NVDA, JAWS, VoiceOver, TalkBack and Narrator. There is no candidate or invigilator interface in this repository and NO screen reader has been run by this code, so no product has been verified as compatible.' },
  (ctx) => ({
    describe(component, d = {}) {
      switch (component) {
        case 'alert': return { role: 'alert', ariaLive: ['high', 'critical'].includes(d.severity) ? 'assertive' : 'polite', ariaLabel: `${ctx.svc.accessibleAlerts.format({ id: d.id, severity: d.severity, message: d.message }).text}` };
        case 'timer': return { role: 'timer', ariaLive: 'off', ariaLabel: `Time remaining: ${fmt(d.remainingMs)}` };
        case 'board_row': return { role: 'row', ariaLabel: `${d.studentRef}, ${d.status}${d.openAlerts ? `, ${d.openAlerts} open alert${d.openAlerts === 1 ? '' : 's'}` : ', no open alerts'}${d.identity ? `, identity ${d.identity}` : ''}` };
        case 'stream_status': return { role: 'status', ariaLive: 'polite', ariaLabel: `${d.kind.replace('_', ' ')} ${d.health}` };
        default: throw badRequest('component must be alert, timer, board_row or stream_status');
      }
    },
    /** Which spoken timer announcement is due, so the countdown is never read every second. Returns the threshold to announce, or null. */
    nextAnnouncement(remainingMs, lastAnnouncedMs = Infinity) {
      const due = ANNOUNCE_AT_MS.filter((t) => remainingMs <= t && t < lastAnnouncedMs).sort((a, b) => b - a)[0];
      return due === undefined ? null : { thresholdMs: due, text: `${fmt(remainingMs)} remaining`, ariaLive: remainingMs <= 60000 ? 'assertive' : 'polite' };
    },
    async record(principal, { reader, readerVersion, os, browser, flow, result, notes = null }) {
      if (!READERS.includes(reader)) throw badRequest(`reader must be one of ${READERS.join(', ')}`);
      return record(ctx, principal, 'screen_reader', { reader, readerVersion, os, browser, flow }, result, { notes: notes ? String(notes).slice(0, 500) : null });
    },
    async matrix(principal, { pairs, flows }) {
      const runs = await list(ctx, principal, 'screen_reader');
      const required = pairs.flatMap((p) => flows.map((f) => ({ reader: p.reader, readerVersion: p.readerVersion, os: p.os, browser: p.browser, flow: f })));
      return coverage(runs, required, (s) => `${s.reader}|${s.readerVersion}|${s.os}|${s.browser}|${s.flow}`);
    },
  }),
);
