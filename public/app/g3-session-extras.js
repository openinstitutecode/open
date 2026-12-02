// MEASUR Proctoring frontend, Batch G3: two small additions to the session page.
// FE-DSK-270 "keep an eye on this" and FE-DSK-271 the candidate's arrangements in plain words.
import { h, api, mount } from './g1-core.js';
import { card, button, banner, toast, toastError, promptDialog } from './g1-ui.js';
import { announce, D, muted, withLoading } from './g3-kit.js';

/** A toggle that pins the session to the top of this person's board. Private to them. */
export function pinButton(sid) {
  const host = h('span', {});
  async function paint() {
    let state = { pinned: false, note: null };
    try {
      state = await api.get(`${D}/sessions/${sid}/pin`, { quiet: true });
    } catch {
      /* the button simply shows "keep an eye on this" */
    }
    mount(
      host,
      state.pinned
        ? button({
            label: 'Stop watching closely',
            icon: 'eye-off',
            size: 'sm',
            onClick: async () => {
              try {
                await api.del(`${D}/sessions/${sid}/pin`);
                toast('You are no longer watching this one closely.');
                announce('Stopped watching this session closely.');
                paint();
              } catch (e) {
                toastError(e);
              }
            },
          })
        : button({
            label: 'Keep an eye on this',
            icon: 'eye',
            size: 'sm',
            onClick: async () => {
              const note = await promptDialog({
                title: 'Keep an eye on this session?',
                label: 'A reminder for yourself (optional)',
                hint: 'It moves to the top of your board and only you can see it. It is not a mark against the candidate.',
                required: false,
                confirmLabel: 'Keep an eye on it',
              });
              if (note === null || note === undefined) return;
              try {
                await api.post(`${D}/sessions/${sid}/pin`, { note: note || undefined });
                toast('Pinned to the top of your board.');
                announce('Pinned to the top of your board.');
                paint();
              } catch (e) {
                toastError(e);
              }
            },
          }),
    );
  }
  paint();
  return host;
}

/** What the candidate's arrangements mean for the person at the desk, without the private reason. */
export function arrangementsCard(sid, ctx) {
  const host = h('div', {});
  withLoading(
    host,
    () => api.get(`${D}/sessions/${sid}/arrangements`, { signal: ctx.signal, quiet: true }),
    (d) =>
      d.count
        ? card({
            title: 'Arrangements for this candidate',
            subtitle: d.reminder,
            body: h(
              'div',
              { class: 'stack stack-3' },
              d.items.map((a) =>
                h(
                  'div',
                  { class: 'g3-indicator stack stack-2' },
                  h('strong', {}, a.label),
                  h('p', {}, a.detail),
                  a.expect ? h('p', { class: 'small' }, h('em', {}, 'Expect: '), a.expect) : null,
                  a.doNot ? h('p', { class: 'small' }, h('em', {}, 'Do not: '), a.doNot) : null,
                ),
              ),
            ),
          })
        : banner({
            kind: 'info',
            title: 'No arrangements',
            body: 'The usual rules apply to this candidate.',
          }),
    { signal: ctx.signal, skeletonLines: 2 },
  );
  return host;
}
