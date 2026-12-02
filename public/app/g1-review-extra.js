// MEASUR Proctoring frontend, Batch G1: extra tools for reviewers. A picture of the workload by age and kind, private notes kept
// on this device and searchable across cases, and a short guide to fair review. Nothing here changes a case.
import { h, route, api, fmt, navigate, local } from './g1-core.js';
import { pageHead, card, chip, banner, button, viewState, stat, empty, form, toast, confirmDialog, searchBox, kv } from './g1-ui.js';
import { barChart, distribution } from './g1-charts.js';
import { caseLink } from './g1-review.js';

const REVIEW = ['reviewer'];
const DAY = 86400000;

/* ───── FE-REV-020 workload insights ───── */
route('/review/insights', {
  title: 'My workload', roles: REVIEW, code: 'FE-REV-020',
  nav: { group: 'Review', label: 'My workload', icon: 'bar-chart', order: 20, groupOrder: 2 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/review/queue', { signal: ctx.signal, quiet: true }), (d) => {
      const items = d.items || [];
      const now = Date.now();
      const overdue = items.filter((i) => i.overdue).length;
      const waiting = items.filter((i) => i.waitingOnCandidate).length;
      const dueSoon = items.filter((i) => !i.overdue && i.dueAt && Date.parse(i.dueAt) - now < 2 * DAY).length;
      const buckets = [['Overdue', (i) => i.overdue], ['Due in 2 days', (i) => !i.overdue && Date.parse(i.dueAt) - now < 2 * DAY], ['This week', (i) => !i.overdue && Date.parse(i.dueAt) - now >= 2 * DAY && Date.parse(i.dueAt) - now < 7 * DAY], ['Later', (i) => !i.overdue && Date.parse(i.dueAt) - now >= 7 * DAY]];
      const ageData = buckets.map(([label, fn]) => ({ label, value: items.filter((i) => i.dueAt && fn(i)).length }));
      const tally = (key) => Object.entries(items.reduce((m, i) => { const k = fmt.words(i[key] || 'unknown'); m[k] = (m[k] || 0) + 1; return m; }, {}));
      return h('div', { class: 'stack stack-5' },
        h('div', { class: 'grid grid-4' },
          stat({ label: 'Cases', value: items.length }), stat({ label: 'Overdue', value: overdue, tone: overdue ? 'bad' : 'ok' }),
          stat({ label: 'Due within 2 days', value: dueSoon, tone: dueSoon ? 'warn' : 'ok' }), stat({ label: 'Waiting on a candidate', value: waiting })),
        overdue ? banner({ kind: 'warn', title: `${overdue} overdue`, body: 'Start with these. A candidate is waiting for each one.' }) : banner({ kind: 'ok', title: 'Nothing overdue', body: 'Your queue is on time.' }),
        h('div', { class: 'grid grid-2' },
          card({ title: 'When cases are due', body: barChart({ data: ageData, label: 'Cases by due date' }) }),
          card({ title: 'By status', body: distribution({ items: tally('status').map(([label, value]) => ({ label, value, tone: 'info' })), label: 'Cases by status' }) })),
        card({ title: 'By kind of concern', body: barChart({ data: tally('classification').map(([label, value]) => ({ label, value })), horizontal: true, label: 'Cases by kind' }) }),
        items.length ? card({ title: 'Next to open', body: h('ol', { class: 'stack stack-2' }, [...items].filter((i) => i.dueAt).sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt)).slice(0, 5).map((i) => h('li', {}, h('a', { href: caseLink(i.id) }, i.caseNo || i.id.slice(0, 8)), ` · ${fmt.words(i.classification)} · due ${fmt.relative(i.dueAt)}`))) }) : null);
    }, { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'inbox', title: 'No cases assigned', message: 'When a case is assigned to you it appears here.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'My workload', lede: 'How much is waiting and how soon.' }), body);
  },
});

/* ───── FE-REV-021 private notes on this device ───── */
const NOTES_KEY = 'g1.review.notes';
const loadNotes = () => { const v = local.get(NOTES_KEY, []); return Array.isArray(v) ? v : []; };
const saveNotes = (list) => local.set(NOTES_KEY, list);

route('/review/notes', {
  title: 'My private notes', roles: REVIEW, code: 'FE-REV-021',
  nav: { group: 'Review', label: 'Private notes', icon: 'edit', order: 21, groupOrder: 2 },
  render() {
    let notes = loadNotes();
    const list = h('div', { class: 'stack stack-3' });
    let needle = '';
    const draw = () => {
      const n = needle.toLowerCase();
      const rows = notes.filter((x) => !n || x.text.toLowerCase().includes(n) || (x.caseNo || '').toLowerCase().includes(n)).sort((a, b) => b.at - a.at);
      list.replaceChildren(...(rows.length ? rows.map((x) => card({
        title: x.caseNo || 'General', subtitle: fmt.dateTime(new Date(x.at).toISOString()),
        actions: [button({ label: 'Delete', variant: 'ghost', onClick: async () => { if (await confirmDialog({ title: 'Delete this note?', consequence: 'It is removed from this device and cannot be recovered.', confirmLabel: 'Delete', danger: true })) { notes = notes.filter((y) => y.id !== x.id); saveNotes(notes); draw(); } } })],
        body: h('p', { class: 'note-text' }, x.text),
      })) : [empty({ icon: 'edit', title: needle ? 'No note matches' : 'No notes yet', message: needle ? 'Try a shorter word.' : 'Write down thoughts as you read. They stay on this device.' })]));
    };
    const add = form({
      fields: [{ name: 'caseNo', label: 'Case number (optional)', type: 'text', required: false, maxLength: 40 }, { name: 'text', label: 'Note', type: 'textarea', rows: 4, required: true, minLength: 3, maxLength: 2000 }],
      submitLabel: 'Save note', draftKey: 'review-note',
      onSubmit: async (v) => { notes.push({ id: `${Date.now()}`, at: Date.now(), caseNo: v.caseNo || '', text: v.text }); saveNotes(notes); toast('Note saved on this device.'); draw(); },
    });
    draw();
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'My private notes', lede: 'Only you can see these, and only on this device. They are not part of any case record.' }),
      banner({ kind: 'warn', title: 'Not a record', body: 'Anything that should be kept with the case must go in the case itself, with your reasons.' }),
      card({ title: 'New note', body: add.el }),
      searchBox({ label: 'Search notes', placeholder: 'Search notes', onInput: (v) => { needle = v || ''; draw(); } }), list);
  },
});

/* ───── FE-REV-022 guide to fair review ───── */
const PRINCIPLES = [
  ['Start with the whole picture', 'Check the file is complete before you form a view. A missing clip can change everything.'],
  ['Declare conflicts early', 'If you know the candidate, taught them, or watched the session live, say so. You will not lose anything by saying it.'],
  ['Alerts are not findings', 'An alert is a prompt to look. It says nothing about intent. Look for the ordinary explanation first.'],
  ['Give the candidate their say', 'No finding before they have had a fair chance to explain in their own words.'],
  ['Check how the same thing was handled before', 'Use “similar cases” so like cases get like outcomes.'],
  ['Write reasons a stranger could follow', 'Say what you saw, what you weighed, and why. A reader should reach your conclusion from your words.'],
  ['Keep the consequence in proportion', 'Match the response to what was shown, not to what is feared.'],
  ['Remember the appeal', 'Write every finding knowing a different reviewer will read it.'],
];

route('/review/guide', {
  title: 'Fair review guide', roles: REVIEW, code: 'FE-REV-022',
  nav: { group: 'Review', label: 'Fair review guide', icon: 'book', order: 22, groupOrder: 2 },
  render() {
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Fair review guide', lede: 'Eight habits that make a review fair and easy to defend.' }),
      h('ol', { class: 'stack stack-3 help-article' }, PRINCIPLES.map(([t, b]) => h('li', {}, card({ title: t, body: h('p', {}, b) })))),
      card({ body: h('p', {}, 'Terms explained in the ', h('a', { href: '#/help/glossary' }, 'glossary'), '.') }));
  },
});
