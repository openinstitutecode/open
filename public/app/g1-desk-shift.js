// MEASUR Proctoring frontend, Batch G1: a shift companion for desk staff. Start and end of shift tasks, a running log kept on this
// device, a break reminder, and a handover note drafted from what the board shows now. The official handover is still made on the
// handover page; this drafts the words so nothing is forgotten.
import { h, route, api, fmt, local, poll, copyText, navigate } from './g1-core.js';
import { pageHead, card, chip, banner, button, form, stat, toast, confirmDialog, empty, progress, kv } from './g1-ui.js';

const DESK = ['invigilator', 'supervisor'];
const KEY = 'g1.desk.shift';
const START_TASKS = ['Read the handover from the last shift', 'Check the board for red tiles', 'Check message wording is within reach', 'Check you know who to escalate to'];
const END_TASKS = ['Every open alert has been looked at or handed on', 'Notes on live sessions are written', 'Pauses and interruptions have a cause recorded', 'Handover is ready for the next person'];

const read = () => local.get(KEY, null);
const write = (s) => (s ? local.set(KEY, s) : local.remove(KEY));

/* ───── FE-DSK-040 shift companion ───── */
route('/desk/shift', {
  title: 'My shift', roles: DESK, code: 'FE-DSK-040',
  nav: { group: 'Live desk', label: 'My shift', icon: 'clock', order: 15 },
  render(ctx) {
    let shift = read();
    const root = h('div', { class: 'stack stack-5' });
    const clock = h('span', { class: 'shift-clock', 'aria-live': 'off' }, '');
    const tick = () => { if (shift) clock.textContent = fmt.duration(Date.now() - shift.startedAt); };
    const timer = setInterval(tick, 1000); ctx.onCleanup(() => clearInterval(timer));

    const taskList = (title, tasks, field) => card({ title, body: h('div', { class: 'stack stack-2' }, tasks.map((t) => {
      const box = h('input', { type: 'checkbox', id: `${field}-${t}`, checked: !!shift[field][t], onChange: () => { shift[field][t] = box.checked; write(shift); } });
      return h('label', { class: 'check-row', for: box.id }, box, h('span', {}, t));
    })) });

    const draw = () => {
      shift = read();
      if (!shift) {
        root.replaceChildren(pageHead({ title: 'My shift', lede: 'Start a shift to keep your checks and notes in one place.' }),
          empty({ icon: 'clock', title: 'No shift running', message: 'Your shift stays on this device. It is not a record for your employer.' }),
          button({ label: 'Start my shift', variant: 'primary', onClick: () => { write({ startedAt: Date.now(), start: {}, end: {}, log: [], lastBreak: Date.now() }); draw(); } }));
        return;
      }
      const sinceBreak = Date.now() - shift.lastBreak;
      const logBox = h('div', { class: 'stack stack-2' });
      const paintLog = () => logBox.replaceChildren(...(shift.log.length ? [...shift.log].reverse().map((l) => h('div', { class: 'row-between' }, h('span', {}, l.text), h('span', { class: 'small muted' }, new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })))) : [h('p', { class: 'muted' }, 'Nothing logged yet.')]));
      const entry = form({ fields: [{ name: 'text', label: 'Add to my log', type: 'text', required: true, maxLength: 200 }], submitLabel: 'Add', onSubmit: async (v) => { shift.log.push({ at: Date.now(), text: v.text }); write(shift); paintLog(); } });
      paintLog(); tick();
      root.replaceChildren(
        pageHead({ title: 'My shift', lede: 'Your checks, your log, your handover.', actions: [button({ label: 'End shift', variant: 'ghost', onClick: async () => { if (await confirmDialog({ title: 'End your shift?', consequence: 'The log on this device is cleared. Copy your handover first.', confirmLabel: 'End shift', danger: true })) { write(null); draw(); toast('Shift ended. Thank you.'); } } })] }),
        h('div', { class: 'grid grid-3' }, stat({ label: 'On shift for', value: clock }), stat({ label: 'Since last break', value: fmt.duration(sinceBreak), tone: sinceBreak > 2 * 3600000 ? 'warn' : 'ok' }), stat({ label: 'Log entries', value: shift.log.length })),
        sinceBreak > 2 * 3600000 ? banner({ kind: 'warn', title: 'Time for a break', body: 'Two hours without a break. Ask a colleague to cover and step away.' }) : null,
        h('div', { class: 'grid grid-2' }, taskList('Start of shift', START_TASKS, 'start'), taskList('Before you hand over', END_TASKS, 'end')),
        card({ title: 'My log', actions: [button({ label: 'I took a break', variant: 'ghost', onClick: () => { shift.lastBreak = Date.now(); shift.log.push({ at: Date.now(), text: 'Break taken' }); write(shift); draw(); } })], body: h('div', { class: 'stack stack-3' }, entry.el, logBox) }),
        handoverCard());
    };

    const handoverCard = () => {
      const out = h('pre', { class: 'reasons-preview' }, 'Press “Draft from the board” to build a handover note.');
      let text = '';
      const draft = async () => {
        try {
          const [board, alerts, esc] = await Promise.all([
            api.get('/v1/b8/desk/dashboard', { signal: ctx.signal, quiet: true }).catch(() => ({})),
            api.get('/v1/b8/desk/alerts', { signal: ctx.signal, quiet: true }).catch(() => ({ items: [] })),
            api.get('/v1/b8/desk/escalations', { signal: ctx.signal, quiet: true }).catch(() => ({ items: [] })),
          ]);
          const lines = [`Handover at ${fmt.dateTime(new Date().toISOString())}`, `Shift length: ${fmt.duration(Date.now() - shift.startedAt)}`,
            `Open alerts: ${(alerts.items || alerts.alerts || []).length}`, `Open escalations: ${(esc.items || []).length}`];
          for (const [k, v] of Object.entries(board || {})) if (typeof v === 'number') lines.push(`${fmt.words(k.replace(/([a-z])([A-Z])/g, '$1 $2'))}: ${v}`);
          if (shift.log.length) { lines.push('', 'My log:', ...shift.log.map((l) => `- ${new Date(l.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ${l.text}`)); }
          text = lines.join('\n'); out.textContent = text;
        } catch { toast('Could not read the board just now. Try again.'); }
      };
      return card({ title: 'Handover note', subtitle: 'A first draft. Read it, correct it, then use the handover page.', body: h('div', { class: 'stack stack-3' }, out,
        h('div', { class: 'row gap-2' }, button({ label: 'Draft from the board', variant: 'primary', onClick: draft }),
          button({ label: 'Copy', variant: 'ghost', onClick: async () => { if (!text) { toast('Draft it first.'); return; } (await copyText(text)) ? toast('Copied.') : toast('Select the text and copy it.'); } }),
          button({ label: 'Open the handover page', variant: 'ghost', onClick: () => navigate('/desk/handover') }))) });
    };

    poll(() => { if (read()) { const s = read(); if (Date.now() - s.lastBreak > 2 * 3600000 && !ctx.warned) { ctx.warned = true; draw(); } } }, 60000, { signal: ctx.signal, immediate: false });
    draw();
    return root;
  },
});
