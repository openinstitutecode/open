// MEASUR Proctoring frontend, Batch G1: helpers for exam officers. A reasons builder that turns structured thoughts into a clear
// written rationale, and a short playbook for the situations that come up most. Nothing here is sent anywhere; the officer
// copies the wording into the case when ready.
import { h, route, copyText, local } from './g1-core.js';
import { pageHead, card, chip, banner, button, form, toast, tabs, kv, switchControl } from './g1-ui.js';

const OFFICER = ['exam_officer', 'admin'];

/* ───── FE-OFC-030 reasons builder ───── */
function compose(v) {
  const parts = [];
  parts.push(`What was observed: ${v.observed.trim()}`);
  if (v.evidence && v.evidence.trim()) parts.push(`Evidence relied on: ${v.evidence.trim()}`);
  parts.push(`Other explanations considered: ${v.alternatives.trim()}`);
  parts.push(v.candidateAccount && v.candidateAccount.trim() ? `The candidate’s account: ${v.candidateAccount.trim()}` : 'The candidate had the chance to explain and did not respond within the time given.');
  parts.push(`Why this conclusion: ${v.reasoning.trim()}`);
  if (v.similar && v.similar.trim()) parts.push(`Similar cases: ${v.similar.trim()}`);
  parts.push(`Why this response is in proportion: ${v.proportion.trim()}`);
  parts.push('The candidate may appeal this finding, and a different reviewer will look at it again.');
  return parts.join('\n\n');
}

route('/officer/reasons', {
  title: 'Reasons builder', roles: OFFICER, code: 'FE-OFC-030',
  nav: { group: 'Exam officer', label: 'Reasons builder', icon: 'edit', order: 30, groupOrder: 2 },
  render() {
    const preview = h('pre', { class: 'reasons-preview', 'aria-live': 'polite' }, 'Your wording appears here as you fill in the boxes.');
    const words = h('p', { class: 'small muted' }, '');
    let latest = '';
    const f = form({
      fields: [
        { name: 'observed', label: 'What was observed', type: 'textarea', rows: 3, required: true, minLength: 20, hint: 'Facts only: what, when, for how long.' },
        { name: 'evidence', label: 'Evidence relied on', type: 'textarea', rows: 2, required: false, hint: 'Name each clip, photo or record you looked at.' },
        { name: 'alternatives', label: 'Other explanations considered', type: 'textarea', rows: 3, required: true, minLength: 20, hint: 'Poor light, a noisy house, a slow connection, an arrangement.' },
        { name: 'candidateAccount', label: 'The candidate’s account', type: 'textarea', rows: 3, required: false, hint: 'In their words. Leave empty if they did not reply.' },
        { name: 'reasoning', label: 'Why this conclusion', type: 'textarea', rows: 3, required: true, minLength: 30 },
        { name: 'similar', label: 'Similar cases (optional)', type: 'text', required: false },
        { name: 'proportion', label: 'Why this response is in proportion', type: 'textarea', rows: 2, required: true, minLength: 20 },
      ],
      draftKey: 'officer-reasons', submitLabel: 'Build wording',
      onSubmit: async (v) => {
        latest = compose(v);
        preview.textContent = latest;
        words.textContent = `${latest.split(/\s+/).filter(Boolean).length} words`;
        toast('Wording built. Read it once, then copy it.');
      },
    });
    const copy = button({ label: 'Copy wording', variant: 'primary', onClick: async () => { if (!latest) { toast('Build the wording first.'); return; } (await copyText(latest)) ? toast('Copied.') : toast('Select the text and copy it.'); } });
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Reasons builder', lede: 'Write reasons a stranger could follow. Your answers become a clear, fair rationale.' }),
      banner({ kind: 'info', title: 'This is a drafting aid', body: 'Nothing is saved or sent. Paste the wording into the case yourself, and change it where it is not true.' }),
      h('div', { class: 'grid grid-2' }, card({ title: 'Your answers', body: f.el }), card({ title: 'Wording', actions: [copy], body: h('div', { class: 'stack stack-2' }, preview, words) })));
  },
});

/* ───── FE-OFC-031 situation playbook ───── */
const PLAYBOOK = [
  { id: 'face', label: 'Face not visible', steps: ['Check the connection and light first. Most of these are not about behaviour.', 'Look at 30 seconds before and after, not only the flagged moment.', 'If a pattern is clear, ask the candidate to explain before any finding.'], watch: 'A single short gap is not a concern.' },
  { id: 'voices', label: 'Other voices heard', steps: ['Listen to the full clip and note who spoke and what was said.', 'Consider family, street noise, a television, or the candidate reading aloud.', 'Ask what was happening. Offer to look at the clip together if the candidate wants.'], watch: 'Do not guess at what was said from tone alone.' },
  { id: 'switch', label: 'Left the exam window', steps: ['Check the time away and what the page recorded.', 'A system notification or a power warning can steal focus.', 'Compare with other candidates on the same device type before deciding.'], watch: 'Short, one-off switches are common.' },
  { id: 'id', label: 'Identity not matching', steps: ['Do not decide on a photo alone. Lighting and age of photo matter.', 'Offer the candidate another way to show identity.', 'If still unresolved, a second officer reviews before any consequence.'], watch: 'A face model cannot decide identity. A person does.' },
  { id: 'device', label: 'Second device or phone seen', steps: ['Check whether the candidate is allowed a phone as a second camera.', 'Look at what the object is doing, not only that it is there.', 'Ask the candidate what it was.'], watch: 'A phone face-down on the desk is not use.' },
  { id: 'tech', label: 'Connection or power loss', steps: ['Confirm the loss in the technical record.', 'Give time credit for any time not caused by the candidate.', 'Close the case as technical if nothing else is shown.'], watch: 'Never penalise a failure the candidate did not cause.' },
];

route('/officer/playbook', {
  title: 'Situation playbook', roles: OFFICER, code: 'FE-OFC-031',
  nav: { group: 'Exam officer', label: 'Playbook', icon: 'book', order: 31, groupOrder: 2 },
  render() {
    const t = tabs({ label: 'Situations', persist: true, tabs: PLAYBOOK.map((p) => ({ id: p.id, label: p.label, render: () => h('div', { class: 'stack stack-4' },
      card({ title: 'What to do', body: h('ol', { class: 'stack stack-2 help-article' }, p.steps.map((s) => h('li', {}, s))) }),
      banner({ kind: 'warn', title: 'Watch for', body: p.watch })) })) });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Situation playbook', lede: 'The most common situations and a fair way to handle each.' }), t.el || t);
  },
});

/* ───── FE-OFC-032 personal review pace, kept on this device ───── */
route('/officer/checkpoints', {
  title: 'Before I decide', roles: OFFICER, code: 'FE-OFC-032',
  nav: { group: 'Exam officer', label: 'Before I decide', icon: 'check', order: 32, groupOrder: 2 },
  render() {
    const KEY = 'g1.officer.checkpoints';
    const state = local.get(KEY, {});
    const items = [
      ['complete', 'I read the whole case file, not just the summary'],
      ['coi', 'I have no conflict of interest in this case'],
      ['explain', 'The candidate has had a fair chance to explain'],
      ['alt', 'I considered at least two ordinary explanations'],
      ['similar', 'I looked at how similar cases were handled'],
      ['reasons', 'My reasons are written so a stranger could follow them'],
      ['prop', 'The response fits what was shown'],
      ['appeal', 'I have told the candidate how to appeal'],
    ];
    const status = h('div', {});
    const paint = () => {
      const n = items.filter(([k]) => state[k]).length;
      status.replaceChildren(n === items.length ? banner({ kind: 'ok', title: 'You are ready to decide', body: 'Every check is ticked.' }) : banner({ kind: 'info', title: `${n} of ${items.length} checked`, body: 'Tick each one honestly. Leave the rest for later.' }));
    };
    const rows = items.map(([k, text]) => switchControl({ label: text, checked: !!state[k], onChange: (v) => { state[k] = v; local.set(KEY, state); paint(); } }));
    paint();
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Before I decide', lede: 'A pause for eight questions. Kept on this device only.', actions: [button({ label: 'Clear all', variant: 'ghost', onClick: () => { for (const k of Object.keys(state)) delete state[k]; local.set(KEY, state); document.querySelectorAll('.stack input[role=switch]').forEach((i) => { i.checked = false; }); paint(); } })] }),
      status, card({ body: h('div', { class: 'stack stack-3' }, rows) }));
  },
});
