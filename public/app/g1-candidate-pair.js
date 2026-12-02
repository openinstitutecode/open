// MEASUR Proctoring frontend, Batch G1: connecting a phone as a second camera. A short-lived code and a QR are shown, the page
// waits for the phone, says clearly when it is connected or lost, and lets the candidate disconnect it. No code is ever kept on screen.
import { h, route, api, navigate, fmt, mount, poll } from './g1-core.js';
import { pageHead, card, chip, button, banner, empty, viewState, kv, toast, toastError, confirmDialog, breadcrumbs, timeline, icon, countdown } from './g1-ui.js';
import { qrNode } from '/client/qr.js';

const STAGE_TEXT = {
  not_needed: ['neutral', 'Not used for this exam'],
  not_paired: ['warn', 'No phone connected'],
  waiting_for_phone: ['info', 'Waiting for your phone'],
  paired: ['ok', 'Phone connected'],
  lost: ['bad', 'Phone disconnected'],
  finished: ['neutral', 'Exam finished'],
};

const base = (sid) => `/v1/b8/me/sessions/${sid}/secondary/pairing`;

function qrBlock(url) {
  const box = h('div', { class: 'qr-box', role: 'img', 'aria-label': 'QR code. Scan it with your phone camera to connect it.' });
  box.replaceChildren(qrNode(url, { scale: 6, margin: 3, label: 'QR code to connect your phone' }));
  return box;
}

function stepList(steps) {
  return h('ol', { class: 'stack stack-3 pair-steps' }, (steps || []).map((s) => h('li', {}, s)));
}

route('/candidate/session/:sid/pair', {
  title: 'Connect your phone', roles: ['candidate'], code: 'FE-CAN-040',
  sample: { path: '/candidate/session/$SESSION_ID/pair' },
  render(ctx) {
    const sid = ctx.params.sid;
    const body = h('div', {});
    const codeHost = h('div', {});
    let shown = null;
    const view = viewState(body, () => api.get(base(sid), { signal: ctx.signal, quiet: true }), (d) => {
      const [kind, text] = STAGE_TEXT[d.stage] || ['neutral', fmt.words(d.stage)];
      if (d.stage === 'not_needed') return empty({ icon: 'camera', title: text, message: d.message });
      if (d.stage !== 'waiting_for_phone') shown = null;
      return h('div', { class: 'stack stack-5' },
        h('div', { class: 'cluster' }, chip(kind, text), d.required ? chip('warn', 'Required for this exam') : chip('info', 'Optional')),
        banner({ kind: d.stage === 'lost' ? 'warn' : 'info', title: d.message, body: d.previousDevice ? `Last connected: ${d.previousDevice.label}` : '' }),
        d.device ? card({ title: 'Connected phone', body: kv([['Phone', d.device.label], ['Connected since', fmt.dateTime(d.device.since)]]) }) : null,
        shown ? shownCode(shown, d) : null,
        h('div', { class: 'cluster' },
          d.canCreateCode ? button({ label: d.stage === 'waiting_for_phone' ? 'Show a new code' : 'Show pairing code', variant: 'primary', icon: 'qr-code', onClick: () => makeCode(d.stage !== 'not_paired') }) : null,
          d.device ? button({ label: 'Disconnect this phone', variant: 'secondary', onClick: disconnect }) : null));
    }, { signal: ctx.signal, isEmpty: () => false });

    function shownCode(info, d) {
      return card({
        title: 'Scan with your phone',
        subtitle: d.code?.active ? `Stops working in ${d.code.secondsLeft} seconds` : 'This code has expired. Show a new one.',
        body: h('div', { class: 'grid grid-2' }, d.code?.active ? qrBlock(info.url) : null, h('div', { class: 'stack' }, stepList(info.steps), h('p', { class: 'small muted' }, info.note))),
      });
    }

    async function makeCode(replace) {
      try { shown = await api.post(base(sid), { replace }); toast('Code ready. Scan it with your phone.'); view.reload(); } catch (e) { toastError(e); }
    }
    async function disconnect() {
      const ok = await confirmDialog({ title: 'Disconnect your phone?', consequence: 'The second camera stops. If this exam needs it, you will have to connect it again to continue.', confirmLabel: 'Disconnect' });
      if (!ok) return;
      try { const r = await api.post(`${base(sid)}/remove`, {}); toast(r.message || 'Disconnected.'); view.reload(); } catch (e) { toastError(e); }
    }
    poll(() => view.reload(), 4000, { signal: ctx.signal, immediate: false });

    const history = h('div', {});
    viewState(history, () => api.get(`${base(sid)}/history`, { signal: ctx.signal, quiet: true }), (d) => card({
      title: 'What happened with the phone', body: timeline((d.items || []).map((i) => ({ at: i.at, title: fmt.words(i.action) })), { empty: 'Nothing yet.' }),
    }), { signal: ctx.signal, isEmpty: () => false, skeletonLines: 2 });
    return h('div', { class: 'stack stack-5' },
      breadcrumbs([{ label: 'Your exam', href: `#/candidate/session/${sid}` }, { label: 'Second camera' }]),
      pageHead({ title: 'Connect your phone', lede: 'Some exams use your phone as a second camera. It only sees your desk and your hands.' }),
      body, codeHost, history);
  },
});
