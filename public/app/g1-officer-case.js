// MEASUR Proctoring frontend, Batch G1: the deeper side of case management for the exam officer. Fairness checklist, decision versions
// and reversals, closure checks, conflict declarations, reopening, duplicates and merges, reviewer balance, appeal acknowledgement,
// evidence preservation and anonymised export. Everything here is a step toward a fair outcome, never a shortcut to one.
import { h, route, api, navigate, fmt, mount, parseHash, qs } from './g1-core.js';
import {
  pageHead, card, chip, button, banner, empty, viewState, kv, toast, toastError, confirmDialog, promptDialog, stat, tabs, table, form, timeline, readable, breadcrumbs,
} from './g1-ui.js';
import { autoView } from './g1-ops-kit.js';

const OFFICER = ['exam_officer', 'admin'];
const CHECK_KIND = { done: 'ok', pending: 'warn', missing: 'bad', not_applicable: 'neutral' };

/* ───── FE-OFC-020 fairness checklist for a case ───── */
route('/officer/incident/:iid/fairness', {
  title: 'Fairness checklist', roles: OFFICER, code: 'FE-OFC-020',
  sample: { path: '/officer/incident/$INCIDENT_ID/fairness' },
  render(ctx) {
    const iid = ctx.params.iid;
    const body = h('div', {});
    const view = viewState(body, async () => {
      const [list, closure] = await Promise.all([
        api.get(`/v1/incidents/${iid}/checklist`, { signal: ctx.signal, quiet: true }).catch((e) => (e.status === 403 ? { steps: [], noAccess: true } : Promise.reject(e))),
        api.get(`/v1/incidents/${iid}/closure-check`, { signal: ctx.signal, quiet: true }).catch(() => null),
      ]);
      return { list, closure };
    }, ({ list, closure }) => {
      const steps = list.steps || list.items || [];
      if (list.noAccess) return banner({ kind: 'info', title: 'Reviewer access needed', body: 'The fairness checklist is completed by the reviewer on this case. You can read the decision history instead.' });
      return h('div', { class: 'stack stack-5' },
        closure && (closure.missing || []).length
          ? banner({ kind: 'warn', title: 'Not ready to close', body: h('ul', {}, closure.missing.map((m) => h('li', {}, typeof m === 'string' ? fmt.words(m) : fmt.words(m.code || m.step))) ) })
          : banner({ kind: 'ok', title: 'Nothing is missing for closure', body: '' }),
        card({
          title: 'Steps that keep the process fair',
          body: h('ul', { class: 'stack stack-3', style: { listStyle: 'none', padding: '0', margin: '0' } }, steps.map((s) => h('li', { class: 'cluster between' },
            h('div', { class: 'cluster cluster-2' }, chip(CHECK_KIND[s.state || (s.done ? 'done' : 'pending')] || 'neutral', fmt.words(s.state || (s.done ? 'done' : 'pending'))), h('span', {}, s.text || fmt.words(s.step || s.code))),
            s.done ? h('span', { class: 'small muted' }, s.by ? `${s.by} ${fmt.relative(s.at)}` : '') : button({ label: 'Mark done', size: 'sm', onClick: async () => {
              try { await api.post(`/v1/incidents/${iid}/checklist/${encodeURIComponent(s.step || s.code)}`, {}); toast('Marked.'); view.reload(); } catch (e) { toastError(e); }
            } })))),
        }));
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, breadcrumbs([{ label: 'Case', href: `#/officer/incident/${iid}` }, { label: 'Fairness checklist' }]), pageHead({ title: 'Fairness checklist', lede: 'Every step is recorded with your name.' }), body);
  },
});

/* ───── FE-OFC-021 decisions, versions and reversals ───── */
route('/officer/incident/:iid/decisions', {
  title: 'Decision history', roles: OFFICER, code: 'FE-OFC-021',
  sample: { path: '/officer/incident/$INCIDENT_ID/decisions' },
  render(ctx) {
    const iid = ctx.params.iid;
    const body = h('div', {});
    viewState(body, async () => {
      const [d, r, a] = await Promise.all([
        api.get(`/v1/incidents/${iid}/decisions`, { signal: ctx.signal, quiet: true }).catch((e) => (e.status === 404 || e.status === 403 ? { versions: [] } : Promise.reject(e))),
        api.get(`/v1/incidents/${iid}/reversals`, { signal: ctx.signal, quiet: true }).catch(() => null),
        api.get(`/v1/incidents/${iid}/appeal-history`, { signal: ctx.signal, quiet: true }).catch(() => null),
      ]);
      return { d, r, a };
    }, ({ d, r, a }) => h('div', { class: 'stack stack-5' },
      card({ title: 'Versions', body: autoView(d) }),
      r ? card({ title: 'Reversals', subtitle: 'Each reversal needs a reason', body: autoView(r) }) : null,
      a ? card({ title: 'Appeal history', body: autoView(a) }) : null), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, breadcrumbs([{ label: 'Case', href: `#/officer/incident/${iid}` }, { label: 'Decision history' }]), pageHead({ title: 'Decision history', lede: 'Every version of every decision, and why it changed.' }), body);
  },
});

/* ───── FE-OFC-022 reopen, declare a conflict, merge duplicates ───── */
route('/officer/incident/:iid/actions', {
  title: 'More actions', roles: OFFICER, code: 'FE-OFC-022',
  sample: { path: '/officer/incident/$INCIDENT_ID/actions' },
  render(ctx) {
    const iid = ctx.params.iid;
    const dupHost = h('div', {});
    const coi = form({
      fields: [{ name: 'hasConflict', label: 'Do you have a conflict with this case?', type: 'select', required: true, options: [{ value: 'no', label: 'No' }, { value: 'yes', label: 'Yes' }] }, { name: 'detail', label: 'Detail', type: 'text', required: false, maxLength: 300 }],
      submitLabel: 'Record declaration',
      onSubmit: async (v) => { await api.post(`/v1/incidents/${iid}/coi`, { hasConflict: v.hasConflict === 'yes', detail: v.detail || null }); toast('Recorded.'); },
    });
    const reopen = form({
      fields: [{ name: 'reason', label: 'Why does this case need to be reopened?', type: 'textarea', rows: 4, required: true, minLength: 20, maxLength: 1000 }],
      submitLabel: 'Reopen the case', danger: true,
      onSubmit: async (v) => {
        const ok = await confirmDialog({ title: 'Reopen this case?', consequence: 'The earlier outcome is suspended. Everyone who saw it is told. This is recorded.', confirmLabel: 'Reopen', danger: true });
        if (!ok) throw new Error('Cancelled');
        await api.post(`/v1/incidents/${iid}/reopen`, { reason: v.reason });
        toast('Reopened.');
      },
    });
    const find = form({
      fields: [{ name: 'sessionId', label: 'Session id', type: 'text', required: true }, { name: 'classification', label: 'Kind of case', type: 'text', required: false }],
      submitLabel: 'Look for similar cases',
      onSubmit: async (v) => {
        const r = await api.get(`/v1/incidents/${iid}/duplicates${qs({ sessionId: v.sessionId, classification: v.classification })}`);
        mount(dupHost, card({ title: 'Possible duplicates', body: autoView(r.candidates || r) }));
      },
    });
    const merge = form({
      fields: [{ name: 'otherId', label: 'Case to link', type: 'text', required: true }, { name: 'reason', label: 'Why they are the same matter', type: 'text', required: true, minLength: 10 }],
      submitLabel: 'Link the cases',
      onSubmit: async (v) => { await api.post(`/v1/incidents/${iid}/merge-links`, { otherId: v.otherId, reason: v.reason }); toast('Linked.'); },
    });
    const balance = form({
      fields: [{ name: 'pool', label: 'Reviewers to choose from (comma separated)', type: 'text', required: true }],
      submitLabel: 'Suggest a reviewer',
      onSubmit: async (v) => { const r = await api.post(`/v1/incidents/${iid}/reviewer-suggestion`, { pool: v.pool.split(',').map((x) => x.trim()).filter(Boolean) }); mount(balanceOut, card({ title: 'Suggestion', body: autoView(r) })); },
    });
    const balanceOut = h('div', {});
    return h('div', { class: 'stack stack-5' }, breadcrumbs([{ label: 'Case', href: `#/officer/incident/${iid}` }, { label: 'More actions' }]),
      pageHead({ title: 'More actions', lede: 'Less common steps. Each one is recorded.' }),
      h('div', { class: 'grid grid-2' },
        card({ title: 'Conflict declaration', body: coi.el }),
        card({ title: 'Reopen', subtitle: 'Only when new facts appear', tone: 'bad', body: reopen.el }),
        card({ title: 'Find duplicates', body: h('div', { class: 'stack' }, find.el, dupHost) }),
        card({ title: 'Link a duplicate', body: merge.el }),
        card({ title: 'Balance reviewer workload', subtitle: 'Picks the person with the lightest load and no conflict', body: h('div', { class: 'stack' }, balance.el, balanceOut) })));
  },
});

/* ───── FE-OFC-023 appeals: acknowledge, preserve evidence, export ───── */
route('/officer/incident/:iid/appeal', {
  title: 'Appeal handling', roles: OFFICER, code: 'FE-OFC-023',
  sample: { path: '/officer/incident/$INCIDENT_ID/appeal' },
  render(ctx) {
    const iid = ctx.params.iid;
    const pres = h('div', {});
    viewState(pres, () => api.get(`/v1/incidents/${iid}/preservation`, { signal: ctx.signal, quiet: true }), (d) => card({ title: 'Is the evidence being kept for the appeal?', body: autoView(d) }), { signal: ctx.signal, skeletonLines: 2, isEmpty: () => false });
    const ack = form({
      fields: [{ name: 'message', label: 'Message to the candidate', type: 'textarea', rows: 4, required: true, minLength: 20, maxLength: 800, value: 'We have received your appeal. A different reviewer will look at it and tell you the outcome.' }],
      submitLabel: 'Send acknowledgement',
      onSubmit: async (v) => { await api.post(`/v1/incidents/${iid}/appeal-acknowledgement`, { message: v.message }); toast('Acknowledged. The candidate is told.'); },
    });
    const exp = form({
      fields: [{ name: 'purpose', label: 'What is the export for?', type: 'text', required: true, minLength: 5 }, { name: 'anonymise', label: 'Hide the candidate’s identity', type: 'checkbox', required: false, value: true }],
      submitLabel: 'Create the export',
      onSubmit: async (v) => { const r = await api.post(`/v1/incidents/${iid}/export`, { purpose: v.purpose, anonymise: !!v.anonymise }); mount(expOut, card({ title: 'Export', body: autoView(r) })); toast('Export created.'); },
    });
    const expOut = h('div', {});
    const overdue = h('div', {});
    viewState(overdue, () => api.get('/v1/appeals/overdue-acknowledgements', { signal: ctx.signal, quiet: true }), (d) => ((d.items || d.appeals || []).length ? banner({ kind: 'warn', title: 'Appeals waiting too long for an acknowledgement', body: autoView(d.items || d.appeals) }) : null), { signal: ctx.signal, isEmpty: () => false, skeletonLines: 1 });
    return h('div', { class: 'stack stack-5' }, breadcrumbs([{ label: 'Case', href: `#/officer/incident/${iid}` }, { label: 'Appeal handling' }]),
      pageHead({ title: 'Appeal handling', lede: 'Tell the candidate their appeal arrived, and keep what they may need.' }), overdue, pres,
      h('div', { class: 'grid grid-2' }, card({ title: 'Acknowledge the appeal', body: ack.el }), card({ title: 'Export the case', subtitle: 'Asks for a recent second step', body: h('div', { class: 'stack' }, exp.el, expOut) })));
  },
});

/* ───── FE-OFC-024 suggestions: related alerts that may be one matter ───── */
route('/officer/suggestions', {
  title: 'Suggested cases', roles: OFFICER, code: 'FE-OFC-024',
  nav: { group: 'Exam officer', label: 'Suggested cases', icon: 'lightbulb', order: 12 },
  render() {
    const out = h('div', {});
    const ask = form({ fields: [{ name: 'sessionId', label: 'Session id', type: 'text', required: true }], submitLabel: 'Look for a pattern',
      onSubmit: async (v) => { const r = await api.post(`/v1/sessions/${v.sessionId}/incident-suggestions`, {}); mount(out, resultBlock(r)); } });
    function resultBlock(r) {
      const items = r.suggestions || r.items || (r.id ? [r] : []);
      if (!items.length) return empty({ icon: 'check', title: 'No pattern found', message: 'Nothing here suggests opening a case.' });
      return h('div', { class: 'stack stack-3' }, items.map((s) => card({
        title: s.title || 'Possible case', subtitle: s.reason || '', body: h('div', { class: 'stack stack-3' }, autoView({ evidence: s.evidence || s.alerts || [] }),
          h('div', { class: 'cluster' },
            button({ label: 'Open a case', variant: 'primary', size: 'sm', onClick: async () => {
              const summary = await promptDialog({ title: 'Summary of what was seen', label: 'Summary', multiline: true, minLength: 10, confirmLabel: 'Open case' });
              if (!summary) return;
              try { const c = await api.post(`/v1/incident-suggestions/${s.id}/accept`, { summary }); toast('Case opened.'); const id = c.id || c.incidentId; if (id) navigate(`/officer/incident/${id}`); } catch (e) { toastError(e); }
            } }),
            button({ label: 'Not a case', size: 'sm', onClick: async () => { try { await api.post(`/v1/incident-suggestions/${s.id}/reject`, {}); toast('Dismissed.'); mount(out, null); } catch (e) { toastError(e); } } }))),
      })));
    }
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Suggested cases', lede: 'The system can point out alerts that look like one matter. A person decides.' }), card({ body: ask.el }), out);
  },
});
