// While the exam runs the kiosk interface is invisible unless something needs the candidate's attention. Then a thin strip slides over
// the top of the exam: the notice, the time left, and whether answers are reaching the server. It never covers the exam content with a dialog.
(() => {
  const KS = window.KS;
  const { h, t, ui } = KS;

  const LEVEL_ICON = { info: 'help', warn: 'alert', bad: 'alert' };

  KS.screen('strip', {
    render(s) {
      const b = s.banners[s.banners.length - 1];
      if (!b) return h('div', {});
      const queued = s.banners.length - 1;
      const sync = s.sync || {};
      return h('div', { class: `strip-inner level-${b.level || 'info'}` },
        h('span', { class: 'strip-ico', 'aria-hidden': 'true' }, ui.icon(LEVEL_ICON[b.level] || 'help', 22)),
        h('span', { class: 'strip-msg' }, b.text),
        queued > 0 ? ui.chip(`+${queued}`, 'muted') : null,
        s.remainingMs !== null ? h('span', { class: 'strip-time', 'aria-label': `${t('stripTime')}: ${KS.fmt.span(s.remainingMs)}` }, KS.fmt.clock(s.remainingMs)) : null,
        h('span', { class: ['strip-net', sync.online === false ? 'off' : 'on'], role: 'status' }, sync.online === false ? t('stripOffline') : sync.pending > 0 ? t('stripPending', { n: sync.pending }) : t('stripSaved')),
        h('button', { type: 'button', class: 'btn btn-small', onclick: () => KS.dismissBanner(b), 'aria-label': t('stripDismiss') }, t('ok')));
    },
  });

  KS.dismissBanner = function dismissBanner(b) {
    KS.set({ banners: KS.state.banners.filter((x) => x !== b) });
    KS.invoke('ui:acknowledge', { id: b.id });
  };
})();
