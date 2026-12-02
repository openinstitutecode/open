// MEASUR Proctoring frontend, Batch G1: the live wall and reference pages for desk staff. The wall shows only sessions the policy
// lets staff watch live, and says plainly which ones it is not showing and why. Reference pages hold the standard wording.
import { h, route, api, fmt, poll, mount } from './g1-core.js';
import { pageHead, card, chip, banner, button, viewState, empty, table, kv, toast, progress, segmented } from './g1-ui.js';
import { sessionLink } from './g1-desk.js';

const DESK = ['invigilator', 'supervisor'];
const REASON_TEXT = {
  live_view_not_enabled_by_policy: 'Live view is not turned on for this exam.',
  candidate_not_streaming: 'The candidate is not sending video right now.',
  bandwidth_limit: 'Not enough room on the wall connection.',
};
const reasonText = (r) => REASON_TEXT[r] || fmt.words(r || 'not shown');

/* ───── FE-DSK-030 live wall ───── */
route('/desk/wall', {
  title: 'Live wall', roles: DESK, code: 'FE-DSK-030',
  nav: { group: 'Live desk', label: 'Live wall', icon: 'eye', order: 12 },
  render(ctx) {
    const grid = h('div', { class: 'wall-grid' });
    const meta = h('div', { class: 'stack stack-3' });
    const side = h('div', {});
    let size = 'medium';
    const draw = (d) => {
      const tiles = d.tiles || [];
      grid.dataset.size = size;
      grid.replaceChildren(...(tiles.length ? tiles.map((t) => h('a', { class: 'wall-tile', href: sessionLink(t.sessionId), 'aria-label': `Open session of ${t.studentRef || 'candidate'}` },
        h('div', { class: 'wall-frame' }, t.frameUrl ? h('img', { src: t.frameUrl, alt: '' }) : h('span', { class: 'muted' }, 'Waiting for picture')),
        h('div', { class: 'row-between' }, h('strong', {}, t.studentRef || fmt.words(t.sessionId.slice(0, 8))), chip(t.risk === 'high' ? 'bad' : t.risk === 'medium' ? 'warn' : 'ok', fmt.words(t.risk || 'normal'))))) : [empty({ icon: 'eye', title: 'Nothing to watch live', message: 'No session is live with live view allowed.' })]));
      const pct = d.downlinkKbps ? Math.min(100, Math.round(((d.usedKbps || 0) / d.downlinkKbps) * 100)) : 0;
      meta.replaceChildren(card({ title: 'Wall bandwidth', body: h('div', { class: 'stack stack-2' }, progress({ value: pct, max: 100, label: `${d.usedKbps || 0} of ${d.downlinkKbps || 0} kbps used`, tone: pct > 85 ? 'bad' : pct > 60 ? 'warn' : 'ok' }))}));
      side.replaceChildren((d.notShown || []).length
        ? card({ title: 'Not shown', subtitle: 'Sessions left off the wall, and why', body: h('ul', { class: 'stack stack-2' }, d.notShown.map((n) => h('li', {}, h('a', { href: sessionLink(n.sessionId) }, n.sessionId.slice(0, 8)), ` — ${reasonText(n.reason)}`))) })
        : h('span', {}));
    };
    const body = h('div', {});
    const view = viewState(body, () => api.get('/v1/b8/desk/wall', { signal: ctx.signal, quiet: true }), (d) => { draw(d); return h('div', { class: 'stack stack-4' }, meta, grid, side); }, { signal: ctx.signal });
    poll(() => view.reload(), 10000, { signal: ctx.signal, immediate: false });
    const sizes = segmented({ label: 'Tile size', value: size, options: [{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }], onChange: (v) => { size = v; grid.dataset.size = v; } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Live wall', lede: 'Only what policy allows. Pictures refresh about every ten seconds.', actions: [sizes] }), body);
  },
});

/* ───── FE-DSK-031 message templates reference ───── */
route('/desk/templates', {
  title: 'Message wording', roles: DESK, code: 'FE-DSK-031',
  nav: { group: 'Live desk', label: 'Message wording', icon: 'message', order: 13 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/desk/message-templates', { signal: ctx.signal, quiet: true }), (d) => table({
      caption: 'Standard messages', exportName: 'message-templates', filter: true,
      columns: [
        { key: 'key', label: 'Name', render: (r) => fmt.words(r.key) },
        { key: 'severity', label: 'Weight', render: (r) => chip(r.severity === 'high' ? 'bad' : r.severity === 'medium' ? 'warn' : 'info', fmt.words(r.severity || 'low')), value: (r) => r.severity },
        { key: 'text', label: 'What the candidate reads' },
        { key: 'copy', label: '', render: (r) => button({ label: 'Copy', variant: 'ghost', onClick: async () => { try { await navigator.clipboard.writeText(r.text); toast('Copied.'); } catch { toast('Select the text and copy it.'); } } }) },
      ],
      rows: d.templates || [],
    }), { signal: ctx.signal, isEmpty: (d) => !(d.templates || []).length });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Message wording', lede: 'Calm, specific wording. Use these first. Write your own only when none fits.' }), body);
  },
});

/* ───── FE-DSK-032 session checklist reference ───── */
route('/desk/checklist', {
  title: 'Session checklist', roles: DESK, code: 'FE-DSK-032',
  nav: { group: 'Live desk', label: 'Session checklist', icon: 'check', order: 14 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/desk/checklist-items', { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-3' },
      banner({ kind: 'info', title: 'How the checklist works', body: 'You tick items while you watch a session. Required items must be ticked before a session can be signed off.' }),
      ...(d.items || []).map((i) => card({ title: i.text, actions: [chip(i.required ? 'warn' : 'info', i.required ? 'Required' : 'Optional')] }))),
      { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Session checklist', lede: 'The same list you see inside a session.' }), body);
  },
});
