// MEASUR Proctoring frontend, Batch G1: one way to build practice scenarios for any role. A scenario page lists situations, lets the
// person choose what they would do first, and explains the better choice. Answers stay on this device and are for learning only.
import { h, route, local } from './g1-core.js';
import { pageHead, card, chip, banner, button, stat, confirmDialog } from './g1-ui.js';

/**
 * scenarioPage({ path, code, roles, title, lede, group, groupOrder, order, storeKey, scenarios:[{id,title,text,options,right,why}] })
 */
export function scenarioPage(spec) {
  route(spec.path, {
    title: spec.title, roles: spec.roles, code: spec.code,
    nav: { group: spec.group, label: spec.label || spec.title, icon: 'book', order: spec.order || 40, groupOrder: spec.groupOrder },
    render() {
      const read = () => local.get(spec.storeKey, { done: {} });
      let state = read();
      const root = h('div', { class: 'stack stack-5' });
      const total = spec.scenarios.length;
      const draw = () => {
        state = read();
        const done = spec.scenarios.filter((s) => state.done[s.id] !== undefined);
        const right = done.filter((s) => state.done[s.id] === s.right).length;
        root.replaceChildren(
          pageHead({ title: spec.title, lede: spec.lede, actions: [done.length ? button({ label: 'Start again', variant: 'ghost', onClick: async () => { if (await confirmDialog({ title: 'Clear your answers?', consequence: 'Your answers on this device are cleared.', confirmLabel: 'Clear' })) { local.set(spec.storeKey, { done: {} }); draw(); } } }) : null] }),
          h('div', { class: 'grid grid-3' }, stat({ label: 'Tried', value: `${done.length} of ${total}` }), stat({ label: 'Right first time', value: right, tone: 'ok' }), stat({ label: 'Worth another look', value: done.length - right, tone: done.length - right ? 'warn' : 'ok' })),
          ...spec.scenarios.map(one));
      };
      const one = (s) => {
        const chosen = state.done[s.id];
        const answered = chosen !== undefined;
        return card({
          title: s.title, actions: [answered ? chip(chosen === s.right ? 'ok' : 'warn', chosen === s.right ? 'Right' : 'Think again') : chip('info', 'Not tried')],
          body: h('div', { class: 'stack stack-3' }, h('p', {}, s.text),
            h('div', { class: 'stack stack-2', role: 'group', 'aria-label': `Options for ${s.title}` }, s.options.map((o, i) => {
              const b = button({ label: o, variant: 'ghost', disabled: answered, onClick: () => { state.done[s.id] = i; local.set(spec.storeKey, state); draw(); } });
              b.classList.add('training-option');
              if (answered) b.dataset.result = i === s.right ? 'right' : i === chosen ? 'wrong' : 'other';
              return b;
            })),
            answered ? banner({ kind: chosen === s.right ? 'ok' : 'info', title: chosen === s.right ? 'Good call' : 'The better first step', body: `${chosen === s.right ? '' : `${s.options[s.right]}. `}${s.why}` }) : null),
        });
      };
      draw();
      return root;
    },
  });
}
