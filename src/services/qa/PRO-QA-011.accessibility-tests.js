import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { coverage, list, record } from './_runs.js';

export const CHECKLIST = [
  ['sign_in', 'Sign in and reach the waiting room using keyboard only'], ['notice', 'Read and acknowledge the privacy notice with a screen reader'],
  ['preflight', 'Complete the device check and understand each failure message'], ['identity', 'Complete identity verification or request the alternative route'],
  ['start', 'Start the exam and find the timer'], ['answer', 'Move between questions and answer them'], ['alerts', 'Perceive a warning without colour or sound'],
  ['pause_request', 'Request a pause'], ['submit', 'Submit and read the receipt'], ['invigilator_board', 'Invigilator: read the status board and open a candidate'],
  ['zoom', 'Use at 200% zoom without losing content'], ['contrast', 'Text contrast meets 4.5:1'],
];
const COLOUR_ONLY = /\b(red|green|amber|orange|yellow|blue)\b/i;

export default defineService(
  { code: 'PRO-QA-011', key: 'a11yTests', name: 'Accessibility Tests', status: 'blackbox',
    limitations: 'Tested: an automated lint of server-produced text (every candidate message template and alert rendering must have non-empty text, a spoken severity word, no colour-only wording and no sound dependence) and a recorder for manual walk-throughs of 12 essential flows with named assistive technologies and a coverage matrix. NO assistive technology (NVDA, JAWS, VoiceOver, TalkBack, switch or voice control) has been run by this code; there is no user interface in this repository to test, so the manual matrix starts at "not_run".' },
  (ctx) => ({
    checklist: () => CHECKLIST.map(([id, title]) => ({ id, title })),
    lint() {
      const findings = [];
      for (const t of ctx.svc.messaging.templates()) {
        const text = t.text || t.message || t.body || '';
        if (!String(text).trim()) findings.push({ target: `template:${t.key || t.id}`, problem: 'empty text' });
        if (COLOUR_ONLY.test(String(text))) findings.push({ target: `template:${t.key || t.id}`, problem: 'refers to a colour' });
      }
      for (const sev of ['info', 'low', 'medium', 'high', 'critical']) {
        const a = ctx.svc.accessibleAlerts.format({ id: 'x', severity: sev, message: 'Sample' });
        if (!/^[A-Za-z]+: /.test(a.text)) findings.push({ target: `alert:${sev}`, problem: 'no spoken severity word' });
        if (a.soundRequired || a.colourRequired) findings.push({ target: `alert:${sev}`, problem: 'depends on sound or colour' });
        if (!['polite', 'assertive'].includes(a.ariaLive)) findings.push({ target: `alert:${sev}`, problem: 'no live-region politeness' });
      }
      for (const l of ctx.svc.languageSupport.locales()) { const i = ctx.svc.languageSupport.instructions(l); if (!i.steps?.length) findings.push({ target: `instructions:${l}`, problem: 'no steps' }); }
      return { findings, pass: findings.length === 0 };
    },
    async runLint(principal) { const r = this.lint(); await record(ctx, principal, 'a11y_lint', { suite: 'server_text' }, r.pass ? 'pass' : 'fail', r); return r; },
    async record(principal, { itemId, assistiveTech, result, notes = null }) {
      if (!CHECKLIST.some(([id]) => id === itemId)) throw badRequest('unknown checklist item');
      return record(ctx, principal, 'a11y_manual', { itemId, assistiveTech }, result, { notes: notes ? String(notes).slice(0, 500) : null });
    },
    async matrix(principal, { assistiveTechs }) {
      const runs = await list(ctx, principal, 'a11y_manual');
      return coverage(runs, CHECKLIST.flatMap(([id]) => assistiveTechs.map((a) => ({ itemId: id, assistiveTech: a }))), (s) => `${s.itemId}|${s.assistiveTech}`);
    },
  }),
);
