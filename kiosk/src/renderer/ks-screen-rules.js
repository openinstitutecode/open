// "Before you begin": the exam's rules in plain words, built from the enforcement policy the main process sends (see core/rules-summary.js).
(() => {
  const KS = window.KS;
  const { h, t, ui } = KS;

  const word = (r) => t(`r.${r.id}`, { n: r.n });

  function column(titleKey, rules, tone, icon) {
    return h('section', { class: `rules-col rules-${tone}`, 'aria-labelledby': `rc-${tone}` },
      h('h2', { id: `rc-${tone}` }, ui.icon(icon, 20), t(titleKey)),
      h('ul', { class: 'rules-list' }, rules.map((r) => h('li', {}, word(r)))));
  }

  KS.screen('rules', {
    full: true,
    render(s) {
      const r = s.rules || { allowed: [], notAllowed: [], watched: [], limits: [], mode: 'enforce' };
      const title = s.exam?.title;
      return h('section', { class: 'page page-wide' },
        h('div', { class: 'page-head' },
          h('div', {}, ui.heading(t('rulesTitle'), t('rulesLead'))),
          title ? h('div', { class: 'exam-tag' }, h('span', { class: 'small' }, t('rulesExam')), h('strong', {}, title)) : null),
        r.mode === 'monitor' ? h('p', { class: 'notice notice-warn', role: 'status' }, t('rulesMonitorOnly')) : null,
        h('div', { class: 'rules-grid' },
          column('rulesNot', r.notAllowed, 'no', 'x'),
          column('rulesAllowed', r.allowed, 'yes', 'check')),
        r.watched.length ? h('section', { class: 'card', 'aria-labelledby': 'rc-watch' },
          h('h2', { id: 'rc-watch' }, ui.icon('eye', 20), t('rulesWatched')),
          h('div', { class: 'chip-row' }, r.watched.map((w) => ui.chip(word(w), 'neutral'))),
          h('p', { class: 'small' }, t('rulesWatchNote'))) : null,
        r.limits.length ? h('section', { class: 'card', 'aria-labelledby': 'rc-limits' },
          h('h2', { id: 'rc-limits' }, ui.icon('help', 20), t('rulesLimits')),
          ui.list(r.limits.map(word))) : null,
        h('div', { class: 'row row-end' },
          ui.button(t('rulesContinue'), { kind: 'primary', autofocus: true, onClick: () => KS.set({ rulesAccepted: true }) })));
    },
  });
})();
