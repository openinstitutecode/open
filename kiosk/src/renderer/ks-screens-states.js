// Screens for states the candidate does not control: paused by an invigilator, screen locked, exam over, and "the program could not continue".
(() => {
  const KS = window.KS;
  const { h, t, ui } = KS;

  KS.screen('paused', {
    full: true,
    render(s) {
      return h('section', { class: 'page page-center' },
        h('div', { class: 'big-icon tone-warn' }, ui.icon('pause', 42)),
        ui.heading(t('pausedTitle'), t('pausedLead')),
        s.remainingMs !== null ? h('div', { class: 'timer', role: 'timer', 'aria-label': `${t('timeLeft')}: ${KS.fmt.span(s.remainingMs)}` }, KS.fmt.clock(s.remainingMs)) : null,
        h('p', { class: 'small' }, t('pausedClock')),
        h('p', { class: 'lead' }, t('invigilatorSees')),
        s.sync && s.sync.online === false ? h('p', { class: 'notice notice-warn', role: 'status' }, t('stripOffline')) : null);
    },
  });

  KS.screen('locked', {
    full: true,
    render() {
      return h('section', { class: 'page page-center' },
        h('div', { class: 'big-icon tone-bad' }, ui.icon('lock', 42)),
        ui.heading(t('lockedTitle'), t('lockedLead')),
        h('p', { class: 'lead' }, t('yourTimeIsSafe')));
    },
  });

  const ENDED = {
    submitted: ['endedSubmittedTitle', 'endedSubmittedLead', 'ok', 'check'],
    exit: ['endedSubmittedTitle', 'endedSubmittedLead', 'ok', 'check'],
    session_over: ['endedTimeTitle', 'endedTimeLead', 'info', 'clock'],
    terminate: ['endedByStaffTitle', 'endedByStaffLead', 'warn', 'user'],
  };

  KS.screen('ended', {
    full: true,
    render(s) {
      const [title, lead, tone, icon] = ENDED[s.endedReason] || ['endedGenericTitle', 'endedGenericLead', 'info', 'check'];
      return h('section', { class: 'page page-center' },
        h('div', { class: `big-icon tone-${tone}` }, ui.icon(icon, 42)),
        ui.heading(t(title), t(lead)),
        h('div', { class: 'row row-center' }, ui.button(t('endedClose'), { kind: 'primary', autofocus: true, onClick: () => window.close() })),
        h('p', { class: 'small' }, t('endedCodeHint')));
    },
  });

  /** An invalid or already-used launch link is not an "error" the candidate can fix by retrying: it gets its own wording. */
  const isLinkProblem = (s) => s.errorKind === 'launch_link' || /launch link|link is not valid|link has expired|already used/i.test(s.error || '');

  KS.screen('error-link', {
    full: true,
    render(s) {
      return h('section', { class: 'page page-center' },
        h('div', { class: 'big-icon tone-bad' }, ui.icon('exit', 42)),
        ui.heading(t('errorLinkTitle'), t('errorLinkLead')),
        ui.list([t('errorLinkT1'), t('errorLinkT2')], 'plain-list left'),
        s.error ? h('p', { class: 'small mono' }, `${t('errorDetail')}: ${s.error}`) : null);
    },
  });

  KS.screen('error', {
    full: true,
    render(s) {
      return h('section', { class: 'page page-center' },
        h('div', { class: 'big-icon tone-bad' }, ui.icon('alert', 42)),
        ui.heading(t('errorTitle'), t('errorLead')),
        h('section', { class: 'card left', 'aria-labelledby': 'eh' }, h('h2', { id: 'eh' }, t('errorWhat')), ui.steps(['errorT1', 'errorT2', 'errorT3', 'errorT4'])),
        s.error ? h('p', { class: 'small mono', role: 'note' }, `${t('errorDetail')}: ${s.error}`) : null,
        h('div', { class: 'row row-center' }, ui.button(t('retry'), { kind: 'primary', autofocus: true, onClick: () => { KS.set({ phase: 'connecting', connectStartedAt: Date.now(), error: null }); KS.invoke('ui:retry'); } })));
    },
  });

  KS.errorScreenFor = (s) => (isLinkProblem(s) ? 'error-link' : 'error');
})();
