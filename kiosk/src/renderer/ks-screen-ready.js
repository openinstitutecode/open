// The last screen before the exam: three self-checks the candidate ticks, then Start. The ticks are for the candidate's own benefit
// and are never sent anywhere; Start needs only the final confirmation.
(() => {
  const KS = window.KS;
  const { h, t, ui } = KS;
  const items = ['readyWater', 'readyCharger', 'readyQuiet'];

  KS.screen('ready', {
    full: true,
    render(s) {
      const ticks = KS.readyTicks || (KS.readyTicks = {});
      const confirmed = !!s.readyAccepted;
      const box = (key) => h('label', { class: 'tick' },
        h('input', { type: 'checkbox', checked: ticks[key] ? true : undefined, onchange: (e) => { ticks[key] = e.target.checked; } }), h('span', {}, t(key)));
      return h('section', { class: 'page page-center' },
        h('div', { class: 'big-icon tone-ok' }, ui.icon('check', 42)),
        ui.heading(t('readyTitle'), t('readyLead')),
        s.exam?.title ? h('p', { class: 'chip-row' }, ui.chip(s.exam.title, 'info')) : null,
        h('fieldset', { class: 'card ticks' }, h('legend', {}, t('readyChecklist')), items.map(box)),
        h('label', { class: 'tick tick-strong' }, h('input', { type: 'checkbox', checked: confirmed ? true : undefined, onchange: (e) => KS.set({ readyAccepted: e.target.checked }) }), h('span', {}, t('readyConfirm'))),
        h('div', { class: 'row' },
          ui.button(t('back'), { onClick: () => KS.set({ checkPassed: false }) }),
          ui.button(s.busy ? t('readyStarting') : t('readyStart'), { kind: 'primary', disabled: !confirmed || s.busy || !s.canStart, autofocus: true, onClick: KS.startExam })));
    },
  });

  KS.startExam = async function startExam() {
    KS.set({ busy: true });
    const r = await KS.invoke('ui:start');
    if (r && r.ok === false) KS.set({ busy: false, phase: 'error', error: r.message || r.reason, errorKind: r.reason || 'start' });
    else KS.set({ busy: false });
  };

  KS.screen('starting', {
    full: true,
    render() {
      return h('section', { class: 'page page-center' }, h('div', { class: 'spinner', role: 'img', 'aria-label': t('readyStarting') }), ui.heading(t('readyStarting'), t('yourTimeIsSafe')));
    },
  });
})();
