// MEASUR Proctoring frontend, Batch G1: after the exam. Receipt and completion, evidence processing, explaining a concern,
// appealing a finding, and your privacy information. Tone: direction, never a verdict.
import { h, route, api, navigate, fmt, mount, poll, auth, drafts, explainError, parseHash } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, kv, toast, toastError, viewState, readable, timeline, countdown, icon, copyButton, confirmDialog, empty, form,
} from './g1-ui.js';
import { schemaForm, submitToken } from './g1-schema.js';

// FE-CAN-030 receipt and completion: proof of submission you can keep, and what happens next
route('/candidate/session/:sid/done', {
  title: 'Submitted', roles: ['candidate'], code: 'FE-CAN-030',
  sample: { path: '/candidate/session/$SESSION_ID/done' },
  render(ctx) {
    const sid = ctx.params.sid;
    const kept = parseHash().query.receipt;
    const body = h('div', { class: 'stack stack-5' });
    viewState(body, async () => {
      const [receipt, completion, evidence] = await Promise.all([
        api.get(`/v1/b8/me/sessions/${sid}/receipt`, { signal: ctx.signal, quiet: true }).catch((e) => ({ error: e })),
        api.get(`/v1/b8/me/sessions/${sid}/completion`, { signal: ctx.signal, quiet: true }).catch((e) => ({ error: e })),
        api.get(`/v1/b8/me/sessions/${sid}/evidence-status`, { signal: ctx.signal, quiet: true }).catch((e) => ({ error: e })),
      ]);
      return { receipt, completion, evidence };
    }, ({ receipt, completion, evidence }) => {
      const code = receipt.receiptCode || receipt.code || kept;
      return h('div', { class: 'stack stack-5' },
        h('div', { class: 'hero' }, h('div', {},
          h('p', { class: 'eyebrow' }, 'Exam submitted'),
          h('h1', { id: 'g1-page-title', class: 'display focus-target', tabindex: '-1' }, code ? 'Your answers are in' : 'This exam is finished'),
          h('p', {}, 'Keep your receipt code as proof that you submitted. You do not need to do anything else for now.')),
          code ? h('div', { class: 'stack stack-2' }, h('span', { class: 'small' }, 'Receipt code'), h('strong', { class: 'mono big-timer', id: 'receipt-code' }, code), copyButton(code, { label: 'Copy code' })) : null),
        receipt.error ? null : card({ title: 'Receipt', body: readable(omit(receipt, ['receiptCode', 'code', 'sessionId'])) }),
        completion.error ? banner({ kind: 'info', title: 'Completion summary', body: explainError(completion.error).message }) : card({ title: 'What happens next', body: readable(omit(completion, ['sessionId'])) }),
        evidence.error ? null : card({ title: 'Recording status', subtitle: 'Whether the evidence from your exam has finished uploading', body: readable(omit(evidence, ['sessionId'])) }),
        h('div', { class: 'cluster' }, button({ label: 'Back to home', variant: 'primary', onClick: () => navigate('/candidate') }), h('a', { href: '#/candidate/history' }, 'See all my attempts')));
    }, { signal: ctx.signal });
    return body;
  },
});

function omit(obj, keys) { const o = { ...obj }; for (const k of keys) delete o[k]; return o; }

// FE-CAN-031 a concern raised about your attempt: read it, explain in your own words, with time left shown
route('/candidate/incident/:iid', {
  title: 'A concern about your exam', roles: ['candidate'], code: 'FE-CAN-031',
  sample: { path: '/candidate/incident/$INCIDENT_ID' },
  render(ctx) {
    const iid = ctx.params.iid;
    const body = h('div', { class: 'stack stack-5' });
    viewState(body, () => api.get(`/v1/b8/me/incidents/${iid}/explanation`, { signal: ctx.signal }), (d) => {
      const window = d.open
        ? banner({ kind: 'warn', title: 'You have time to explain', body: h('span', {}, 'Time left: ', h('strong', { class: 'num' }, fmt.duration(d.remainingMs)), d.dueAt ? ` (until ${fmt.dateTime(d.dueAt)})` : '') })
        : banner({ kind: 'info', title: 'Explaining is not open right now', body: 'If a concern is raised about your exam you will be told here and by email, with time to respond.' });
      return h('div', { class: 'stack stack-5' },
        window,
        banner({ kind: 'info', title: 'Your rights', body: d.rights }),
        card({ title: d.question || 'Please tell us what happened', body: d.open ? explanationForm(iid, d) : h('p', { class: 'muted' }, 'The form opens when a reviewer asks for your explanation.') }),
        appealBlock(iid, ctx));
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'A concern about your exam', lede: 'Nothing has been decided. A person reads what you write before any decision is made.' }), body);
  },
});

// FE-CAN-032 explanation form: a draft saves as you write; sending is final and says so
function explanationForm(iid, d) {
  const draftKey = `explain.${iid}`;
  const field = (d.schema?.fields || [])[0] || { name: 'text', min: 20, max: 2000, label: 'Your explanation' };
  const f = form({
    fields: [{ name: 'text', label: field.label || 'Your explanation', type: 'textarea', rows: 9, required: true, minLength: field.min, maxLength: field.max, hint: `Between ${field.min} and ${field.max} characters. Describe what happened in your own words.`, value: d.draft?.text || '' }],
    submitLabel: 'Send my explanation', draftKey,
    onSubmit: async (v) => {
      const ok = await confirmDialog({ title: 'Send your explanation?', consequence: 'The reviewer will read it as it is. You cannot edit it after sending.', confirmLabel: 'Send it' });
      if (!ok) throw new Error('Cancelled');
      const token = await submitToken();
      await api.post(`/v1/b8/me/incidents/${iid}/explanation`, { text: v.text, submitToken: token });
      toast('Your explanation was sent.');
    },
  });
  const saveDraft = button({ label: 'Save a draft', icon: 'bookmark', onClick: async () => {
    try { await api.put(`/v1/b8/me/incidents/${iid}/explanation/draft`, { text: f.values().text, expectedVersion: d.draft?.version ?? null }); toast('Draft saved.'); } catch (e) { toastError(e); }
  } });
  return h('div', { class: 'stack' }, f.el, h('div', {}, saveDraft));
}

// FE-CAN-033 appeal: grounds in your own words, status once sent
function appealBlock(iid, ctx) {
  const host = h('div', {});
  viewState(host, async () => {
    const [info, status] = await Promise.all([
      api.get(`/v1/b8/me/incidents/${iid}/appeal`, { signal: ctx.signal, quiet: true }).catch((e) => ({ error: e })),
      api.get(`/v1/b8/me/incidents/${iid}/appeal-status`, { signal: ctx.signal, quiet: true }).catch((e) => ({ error: e })),
    ]);
    return { info, status };
  }, ({ info, status }) => {
    if (info.error && info.error.status === 409) return card({ title: 'Appeal', body: h('p', { class: 'muted' }, explainError(info.error).message) });
    const sent = status && !status.error && status.status && status.status !== 'none';
    return card({
      title: 'Appeal a finding', subtitle: 'Only after a finding has been recorded',
      body: h('div', { class: 'stack' },
        info.error ? h('p', { class: 'muted' }, 'There is nothing to appeal yet.') : readable(omit(info, ['incidentId'])),
        sent ? banner({ kind: 'info', title: `Appeal status: ${fmt.words(status.status)}`, body: readable(omit(status, ['status', 'incidentId'])) }) : null,
        !info.error && !sent ? schemaForm('appeal', {
          submitLabel: 'Send my appeal',
          overrides: { grounds: { label: 'Why do you think the finding should change?' } },
          onSubmit: async (v) => {
            const token = await submitToken();
            await api.post(`/v1/b8/me/incidents/${iid}/appeal`, { grounds: v.grounds, submitToken: token });
            toast('Your appeal was sent. A different reviewer will look at it.');
            ctx.refresh();
          },
        }) : null),
    });
  }, { signal: ctx.signal });
  return host;
}

// FE-CAN-034 privacy: what is recorded and your rights, always one click from every candidate page
route('/candidate/privacy', {
  title: 'My privacy', roles: ['candidate'], code: 'FE-CAN-034',
  nav: { group: 'Support', label: 'My privacy', icon: 'shield', order: 12 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/me/dashboard', { signal: ctx.signal }), async (dash) => {
      const first = (dash.items || []).find((i) => i.sessionId);
      if (!first) return empty({ icon: 'shield', title: 'Nothing recorded yet', message: 'Once you start preparing for an exam, this page shows exactly what is collected, why, and who can see it.' });
      const host = h('div', {});
      viewState(host, () => api.get(`/v1/b8/me/sessions/${first.sessionId}/disclosure`, { signal: ctx.signal }), (d) => h('div', { class: 'stack stack-5' },
        h('p', { class: 'muted' }, `For: ${first.title}`),
        h('div', { class: 'grid grid-2' }, d.collected.map((c) => card({ title: c.what, body: h('p', {}, c.why) }))),
        card({ title: 'Who can see it', body: h('p', {}, d.whoCanSee) }),
        card({ title: 'Automated flagging', body: h('p', {}, d.automated) }),
        card({ title: 'How long it is kept', body: h('p', {}, d.keptFor) }),
        card({ title: 'Your rights', body: h('ul', { class: 'stack stack-2' }, (d.yourRights || []).map((r) => h('li', {}, r))) }),
        card({ title: 'Ask a question or make a request', subtitle: 'To see, correct or ask about your information', body: privacyRequest(first.sessionId) })));
      return host;
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'My privacy', lede: 'What is recorded during your exam, why, and what you can ask for.' }), body);
  },
});

function privacyRequest(sid) {
  return schemaForm('support_request', {
    submitLabel: 'Send to the examinations office',
    overrides: { kind: { label: 'Topic', optionLabels: { camera: 'My camera recording', microphone: 'My microphone recording', screen: 'My screen recording', network: 'Technical data', browser: 'Browser data', other: 'Something else' } }, detail: { label: 'What would you like to know or change?' } },
    onSubmit: async (v) => { await api.post(`/v1/b8/me/sessions/${sid}/support`, { ...v, detail: `Privacy request: ${v.detail}` }); toast('Sent. You will get a reply by email.'); },
  });
}
