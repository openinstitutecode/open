// Screens shown before the candidate sees any rules: connecting, welcome back after a restart, and "update required".
(() => {
  const { h, t, ui } = window.KS;
  const KS = window.KS;

  const STEPS = ['connectStep1', 'connectStep2', 'connectStep3'];

  /** Three-step progress list. The steps are time-based hints only; the real work happens in the main process. */
  function progress(elapsedMs) {
    const active = Math.min(STEPS.length - 1, Math.floor(elapsedMs / 1800));
    return h('ol', { class: 'progress-steps', 'aria-label': t('connectTitle') }, STEPS.map((k, i) => h('li', { class: i < active ? 'done' : i === active ? 'active' : 'todo' },
      h('span', { class: 'ps-dot', 'aria-hidden': 'true' }, i < active ? ui.icon('check', 14) : ''),
      h('span', {}, t(k)))));
  }

  KS.screen('connecting', {
    full: true,
    render(s) {
      const elapsed = Date.now() - s.connectStartedAt;
      return h('section', { class: 'page page-center' },
        h('div', { class: 'spinner', role: 'img', 'aria-label': t('connectTitle') }),
        ui.heading(t('connectTitle'), t('connectLead')),
        progress(elapsed),
        elapsed > 12000 ? h('p', { class: 'notice notice-warn', role: 'status' }, t('connectSlow')) : null);
    },
  });

  KS.screen('relaunch', {
    full: true,
    render() {
      return h('section', { class: 'page page-center' },
        h('div', { class: 'big-icon tone-info' }, ui.icon('refresh', 42)),
        ui.heading(t('relaunchTitle'), t('relaunchLead')),
        h('p', { class: 'notice notice-info' }, t('relaunchNote')),
        h('p', { class: 'lead' }, t('yourTimeIsSafe')));
    },
  });

  KS.screen('update', {
    full: true,
    render(s) {
      const u = s.update || {};
      const pct = Number.isFinite(u.percent) ? Math.round(u.percent) : Number.isFinite(u.progress) ? Math.round(u.progress * 100) : null;
      return h('section', { class: 'page page-center' },
        h('div', { class: 'big-icon tone-info' }, ui.icon('download', 42)),
        ui.heading(t('updateTitle'), t('updateLead')),
        u.version ? h('p', { class: 'chip-row' }, ui.chip(t('updateVersion', { v: u.version }), 'info')) : null,
        pct !== null ? [
          h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct, 'aria-label': t('updateProgress', { n: pct }) }, h('div', { class: ['bar-fill', `w-${Math.round(pct / 5) * 5}`] })),
          h('p', { class: 'small' }, t('updateProgress', { n: pct })),
        ] : null);
    },
  });
})();
