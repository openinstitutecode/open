import { defineService } from '../../kernel/define.js';
import { badRequest } from '../../kernel/errors.js';
import { coverage, list, record } from '../qa/_runs.js';

/** Essential controls that must be reachable and operable without a pointer. `keys` are in addition to Tab/Shift+Tab order. */
export const KEYMAP = {
  next_question: { keys: ['Alt+ArrowRight'], label: 'Next question' }, previous_question: { keys: ['Alt+ArrowLeft'], label: 'Previous question' },
  save_answer: { keys: ['Alt+S'], label: 'Save answer' }, request_pause: { keys: ['Alt+P'], label: 'Request a pause' }, request_help: { keys: ['Alt+H'], label: 'Request help' },
  read_time: { keys: ['Alt+T'], label: 'Hear time remaining' }, submit_exam: { keys: ['Alt+Shift+S'], label: 'Submit exam (asks for confirmation)' }, acknowledge_warning: { keys: ['Alt+A'], label: 'Acknowledge warning' },
};
const ESSENTIAL = Object.keys(KEYMAP);
const RESERVED = ['Ctrl+W', 'Ctrl+T', 'Ctrl+N', 'Alt+F4', 'Ctrl+C', 'Ctrl+V', 'F5', 'Tab', 'Shift+Tab', 'Escape'];

export default defineService(
  { code: 'PRO-ACC-003', key: 'keyboardNav', name: 'Keyboard Navigation', status: 'blackbox',
    limitations: 'Tested: the keyboard contract (every essential control has a shortcut; no shortcut is a bare letter that would collide with screen-reader or typing keys, nor a browser/OS reserved key; no two controls share a key), focus-order linting (no positive tabindex, no keyboard trap) and a recorder with a coverage matrix for manual runs. There is no interface in this repository and NO keyboard-only session has been run, so full keyboard operation of the real screens is unverified.' },
  (ctx) => ({
    contract: () => ({ keymap: KEYMAP, tabOrder: 'DOM order; no positive tabindex', escapeNeverLeavesExam: true }),
    validate(map = KEYMAP) {
      const problems = []; const seen = new Map();
      for (const id of ESSENTIAL) if (!map[id]?.keys?.length) problems.push({ control: id, problem: 'no keyboard shortcut' });
      for (const [id, c] of Object.entries(map)) for (const k of c.keys || []) {
        if (!/^((Ctrl|Alt|Shift|Meta)\+)+[A-Za-z0-9]+$|^Alt\+Arrow(Left|Right|Up|Down)$/.test(k)) problems.push({ control: id, key: k, problem: 'must use a modifier combination (bare keys collide with typing and screen readers)' });
        if (RESERVED.includes(k)) problems.push({ control: id, key: k, problem: 'reserved by browser or operating system' });
        if (seen.has(k)) problems.push({ control: id, key: k, problem: `already used by ${seen.get(k)}` }); else seen.set(k, id);
      }
      return { problems, pass: problems.length === 0 };
    },
    /** controls: [{id, tabindex, trapsFocus}] reported by a UI test harness. */
    lintFocus(controls) {
      if (!Array.isArray(controls)) throw badRequest('controls must be a list');
      const problems = [];
      for (const c of controls) { if (Number(c.tabindex) > 0) problems.push({ control: c.id, problem: 'positive tabindex breaks natural order' }); if (c.trapsFocus === true && !c.hasEscape) problems.push({ control: c.id, problem: 'keyboard trap without an escape key' }); }
      return { problems, pass: problems.length === 0 };
    },
    async record(principal, { control, browser, os, result, notes = null }) {
      if (!ESSENTIAL.includes(control)) throw badRequest(`control must be one of ${ESSENTIAL.join(', ')}`);
      return record(ctx, principal, 'keyboard', { control, browser, os }, result, { notes: notes ? String(notes).slice(0, 500) : null });
    },
    async matrix(principal, { browsers, oses }) {
      const runs = await list(ctx, principal, 'keyboard');
      return coverage(runs, ESSENTIAL.flatMap((c) => browsers.flatMap((b) => oses.map((o) => ({ control: c, browser: b, os: o })))), (s) => `${s.control}|${s.browser}|${s.os}`);
    },
  }),
);
