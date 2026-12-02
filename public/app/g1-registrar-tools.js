// MEASUR Proctoring frontend, Batch G1: registrar tools. Download outcomes for an exam as a file the records office can use,
// and see at a glance which outcomes the portal has not yet received.
import { h, route, api, fmt, qs, parseHash, navigate, download, toCsv } from './g1-core.js';
import { pageHead, card, chip, banner, button, viewState, stat, form, table, empty, toast, toastError } from './g1-ui.js';

const REG = ['registrar', 'admin'];

async function loadAll(examId, signal) {
  const rows = []; let offset = 0;
  for (let i = 0; i < 40; i++) {
    const d = await api.get(`/v1/b8/registrar/outcomes${qs({ examId, offset, limit: 100 })}`, { signal, quiet: true });
    rows.push(...(d.items || []));
    if (!d.page?.hasMore) break;
    offset += 100;
  }
  return rows;
}

/* ───── FE-REG-010 outcomes file ───── */
route('/registrar/export', {
  title: 'Outcomes file', roles: REG, code: 'FE-REG-010',
  nav: { group: 'Registrar', label: 'Outcomes file', icon: 'download', order: 10, groupOrder: 1 },
  render(ctx) {
    const out = h('div', {});
    const f = form({
      fields: [{ name: 'examId', label: 'Exam id', type: 'text', required: true, value: parseHash().query.examId || '' }],
      submitLabel: 'Prepare file',
      onSubmit: async (v) => {
        out.replaceChildren(h('p', { 'aria-live': 'polite' }, 'Preparing…'));
        try {
          const rows = await loadAll(v.examId, ctx.signal);
          if (!rows.length) { out.replaceChildren(empty({ icon: 'download', title: 'No outcomes for this exam', message: 'Check the exam id.' })); return; }
          const cols = [{ key: 'studentRef', label: 'Candidate' }, { key: 'examId', label: 'Exam' }, { key: 'attempt', label: 'Attempt' }, { key: 'outcome', label: 'Outcome' }, { key: 'endedAt', label: 'Ended' }, { key: 'delivery', label: 'Portal' }];
          const pending = rows.filter((r) => r.delivery && r.delivery !== 'delivered').length;
          out.replaceChildren(card({ title: `${rows.length} outcomes ready`, body: h('div', { class: 'stack stack-3' },
            pending ? banner({ kind: 'warn', title: `${pending} not yet in the portal`, body: 'They are in the file, marked with their portal state.' }) : banner({ kind: 'ok', title: 'All outcomes are in the portal', body: '' }),
            button({ label: 'Download as spreadsheet file (CSV)', variant: 'primary', onClick: () => { download(`outcomes-${v.examId}.csv`, toCsv(rows, cols), 'text/csv;charset=utf-8'); toast('File saved.'); } })) }));
        } catch (e) { out.replaceChildren(); toastError(e); }
      },
    });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Outcomes file', lede: 'Every outcome for one exam in a single file. It holds no monitoring detail.' }), card({ body: f.el }), out);
  },
});

/* ───── FE-REG-011 portal delivery ───── */
route('/registrar/delivery', {
  title: 'Portal delivery', roles: REG, code: 'FE-REG-011',
  nav: { group: 'Registrar', label: 'Portal delivery', icon: 'send', order: 11, groupOrder: 1 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get(`/v1/b8/registrar/outcomes${qs({ limit: 100 })}`, { signal: ctx.signal, quiet: true }), (d) => {
      const items = d.items || [];
      const by = items.reduce((m, r) => { const k = r.delivery || 'unknown'; (m[k] ||= []).push(r); return m; }, {});
      return h('div', { class: 'stack stack-5' },
        h('div', { class: 'grid grid-4' }, Object.entries(by).map(([k, v]) => stat({ label: fmt.words(k), value: v.length, tone: k === 'delivered' ? 'ok' : 'warn' }))),
        Object.entries(by).filter(([k]) => k !== 'delivered').map(([k, v]) => table({ caption: `${fmt.words(k)} (${v.length})`, columns: [{ key: 'studentRef', label: 'Candidate' }, { key: 'examId', label: 'Exam' }, { key: 'endedAt', label: 'Ended', render: (r) => fmt.dateTime(r.endedAt) }, { key: 'open', label: '', render: (r) => h('a', { href: `#/registrar/outcome/${r.sessionId}` }, 'Details') }], rows: v })));
    }, { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'send', title: 'No outcomes yet', message: 'Outcomes appear when sessions finish.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Portal delivery', lede: 'What the student portal has received, and what is still waiting.' }), body);
  },
});
