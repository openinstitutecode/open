// "Checking your computer": grouped results, a progress ring, plain fix guidance per check and a re-check of a single item.
(() => {
  const KS = window.KS;
  const { h, t, ui } = KS;

  const GROUPS = [
    { id: 'computer', ids: ['os', 'policy', 'integrity', 'privileges', 'vm', 'clock'] },
    { id: 'surroundings', ids: ['displays', 'processes', 'usb'] },
    { id: 'connection', ids: ['network', 'bandwidth'] },
    { id: 'devices', ids: ['media'] },
  ];
  const ICON = { pass: 'check', fail: 'alert', warn: 'alert', skip: 'minus', running: 'refresh', pending: 'clock' };
  const TONE = { pass: 'ok', fail: 'bad', warn: 'warn', skip: 'muted', running: 'info', pending: 'muted' };
  const DONE = ['pass', 'fail', 'warn', 'skip'];

  const checkTitle = (c) => (KS.has(`c.${c.id}`) ? t(`c.${c.id}`) : c.title || c.id);
  const fixText = (c) => c.fix || (KS.has(`h.${c.id}`) ? t(`h.${c.id}`) : t('h.default'));

  /** A ring that fills as checks finish; the number is spoken through the live region by the caller. */
  function ring(done, total) {
    const R = 34; const C = 2 * Math.PI * R;
    const frac = total ? done / total : 0;
    return h('div', { class: 'ring', role: 'img', 'aria-label': t('checkProgress', { done, total }) },
      KS.svg('svg', { viewBox: '0 0 80 80', width: 88, height: 88, 'aria-hidden': 'true' },
        KS.svg('circle', { cx: 40, cy: 40, r: R, class: 'ring-track', fill: 'none', 'stroke-width': 7 }),
        KS.svg('circle', { cx: 40, cy: 40, r: R, class: 'ring-fill', fill: 'none', 'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-dasharray': `${(C * frac).toFixed(1)} ${C.toFixed(1)}`, transform: 'rotate(-90 40 40)' })),
      h('span', { class: 'ring-n', 'aria-hidden': 'true' }, `${done}/${total}`));
  }

  function row(c, s) {
    const st = c.status || 'pending';
    const needs = st === 'fail' || st === 'warn';
    return h('li', { class: `check check-${TONE[st]}`, dataset: { id: c.id, s: st } },
      h('span', { class: `check-ico ${st === 'running' ? 'spin' : ''}`, 'aria-hidden': 'true' }, ui.icon(ICON[st] || 'dot', 16)),
      h('div', { class: 'check-body' },
        h('div', { class: 'check-title' }, checkTitle(c), h('span', { class: 'sr-only' }, `: ${t(`s${st[0].toUpperCase()}${st.slice(1)}`)}`)),
        c.detail ? h('div', { class: 'check-detail' }, c.detail) : null,
        needs ? h('div', { class: 'check-fix' }, fixText(c)) : null,
        needs ? ui.button(s.busy ? t('fixing') : t('fixNow'), { kind: 'small', disabled: s.busy, onClick: () => recheckOne(c.id) }) : null),
      h('span', { class: 'check-tag' }, st === 'fail' || st === 'pass' || st === 'warn' ? (c.blocking ? ui.chip(t('checkRequired'), 'neutral') : ui.chip(t('checkOptional'), 'muted')) : null,
        h('span', { class: `status-word tone-${TONE[st]}` }, t(`s${st[0].toUpperCase()}${st.slice(1)}`))));
  }

  async function recheckOne(id) {
    KS.set({ busy: true, checks: KS.state.checks.map((c) => (c.id === id ? { ...c, status: 'running' } : c)) });
    const r = await KS.invoke('ui:preflight:fix', { id });
    KS.set({ busy: false, ...(r && r.checks ? { checks: r.checks, canStart: r.canStart } : {}) });
  }
  KS.runChecks = async function runChecks() {
    KS.set({ busy: true, checks: KS.state.checks.map((c) => ({ ...c, status: 'running' })) });
    const r = await KS.invoke('ui:preflight:run', {});
    KS.set({ busy: false, ...(r && r.checks ? { checks: r.checks, canStart: r.canStart } : {}) });
    KS.say(r && r.canStart ? t('checkAllGood') : t('checkFixFirst'), !(r && r.canStart));
  };

  KS.screen('check', {
    full: true,
    render(s) {
      const checks = s.checks || [];
      const done = checks.filter((c) => DONE.includes(c.status)).length;
      const allDone = checks.length > 0 && done === checks.length;
      const known = new Set(GROUPS.flatMap((g) => g.ids));
      const groups = GROUPS.map((g) => ({ id: g.id, items: checks.filter((c) => g.ids.includes(c.id)) }))
        .concat([{ id: 'computer', items: checks.filter((c) => !known.has(c.id)), merge: true }]);
      const merged = groups.filter((g) => !g.merge);
      if (groups.at(-1).items.length) merged[0].items = merged[0].items.concat(groups.at(-1).items);
      const notes = checks.filter((c) => c.status === 'warn').length;
      const summaryTone = !allDone ? 'info' : s.canStart ? 'ok' : 'bad';
      return h('section', { class: 'page page-wide' },
        h('div', { class: 'page-head' }, h('div', {}, ui.heading(t('checkTitle'), t('checkLead'))), ring(done, Math.max(checks.length, done))),
        merged.filter((g) => g.items.length).map((g) => h('section', { class: 'card check-group', 'aria-labelledby': `cg-${g.id}` },
          h('h2', { id: `cg-${g.id}` }, t(`g.${g.id}`)),
          h('ul', { class: 'checks' }, g.items.map((c) => row(c, s))))),
        allDone ? h('div', { class: `summary summary-${summaryTone}`, role: 'status' },
          h('strong', {}, s.canStart ? t('checkAllGood') : t('checkFixFirst')),
          notes ? h('span', {}, ` ${t('checkNotes', { n: notes })}`) : null) : null,
        h('div', { class: 'row row-end' },
          ui.button(s.busy ? t('checkRunning') : t('checkAgain'), { disabled: s.busy, onClick: KS.runChecks }),
          ui.button(t('next'), { kind: 'primary', disabled: !(allDone && s.canStart) || s.busy, autofocus: allDone && s.canStart, onClick: () => KS.set({ readyAccepted: false, checkPassed: true }) })));
    },
  });
})();
