// The exam is hidden for exactly one reason at a time on screen (others are listed underneath). Every reason has its own screen with its own
// picture, explanation, steps and live detail, because "close this program" and "reconnect to the internet" are different jobs.
(() => {
  const KS = window.KS;
  const { h, svg, t, ui } = KS;

  /** Maps a block id from the main process to a screen kind. */
  KS.blockKind = function blockKind(id) {
    const s = String(id || '');
    if (s.startsWith('proc:')) return 'proc';
    return ['display', 'usb', 'network', 'integrity', 'clock', 'media', 'focus', 'offline', 'capture'].includes(s) ? s : 'other';
  };

  // ───── pictures (small, decorative, aria-hidden) ─────
  const S = (kids, w = 160, hgt = 110) => svg('svg', { viewBox: `0 0 ${w} ${hgt}`, width: w, height: hgt, 'aria-hidden': 'true', class: 'pic' }, kids);
  const r = (x, y, w, hgt, cls, rx = 6) => svg('rect', { x, y, width: w, height: hgt, rx, class: cls });
  const line = (x1, y1, x2, y2, cls) => svg('line', { x1, y1, x2, y2, class: cls, 'stroke-width': 5, 'stroke-linecap': 'round' });
  const circ = (cx, cy, rr, cls) => svg('circle', { cx, cy, r: rr, class: cls });
  const cross = (cx, cy) => [line(cx - 11, cy - 11, cx + 11, cy + 11, 'pic-bad'), line(cx + 11, cy - 11, cx - 11, cy + 11, 'pic-bad')];

  const PICS = {
    display: () => S([r(10, 20, 62, 42, 'pic-fill'), r(88, 20, 62, 42, 'pic-fill'), r(34, 66, 14, 6, 'pic-line'), r(112, 66, 14, 6, 'pic-line'), r(52, 82, 56, 6, 'pic-line'), cross(119, 41)]),
    proc: () => S([r(20, 14, 120, 70, 'pic-fill'), r(20, 14, 120, 16, 'pic-line', 6), circ(32, 22, 3, 'pic-bad'), circ(43, 22, 3, 'pic-warn'), r(34, 44, 40, 8, 'pic-line', 3), r(34, 58, 70, 8, 'pic-line', 3), cross(118, 58)]),
    usb: () => S([r(58, 14, 44, 30, 'pic-fill'), r(66, 4, 8, 12, 'pic-line', 2), r(86, 4, 8, 12, 'pic-line', 2), r(50, 44, 60, 52, 'pic-fill'), r(72, 56, 16, 6, 'pic-line', 2), cross(80, 80)]),
    network: () => S([svg('path', { d: 'M20 50 Q80 -4 140 50', class: 'pic-stroke', fill: 'none', 'stroke-width': 6, 'stroke-linecap': 'round' }), svg('path', { d: 'M40 68 Q80 34 120 68', class: 'pic-stroke', fill: 'none', 'stroke-width': 6, 'stroke-linecap': 'round' }), circ(80, 88, 7, 'pic-line'), line(34, 100, 126, 10, 'pic-bad')]),
    integrity: () => S([svg('path', { d: 'M80 8 L132 28 V58 C132 82 110 98 80 106 C50 98 28 82 28 58 V28 Z', class: 'pic-fill' }), line(62, 44, 98, 80, 'pic-bad'), line(98, 44, 62, 80, 'pic-bad')]),
    clock: () => S([circ(80, 55, 44, 'pic-fill'), line(80, 55, 80, 28, 'pic-line'), line(80, 55, 102, 66, 'pic-line'), circ(80, 55, 4, 'pic-line'), svg('path', { d: 'M28 20 L18 8 M132 20 L142 8', class: 'pic-warn', 'stroke-width': 5, 'stroke-linecap': 'round' })]),
    media: () => S([r(36, 28, 88, 60, 'pic-fill', 10), r(52, 18, 28, 12, 'pic-line', 4), circ(80, 58, 18, 'pic-line'), circ(80, 58, 8, 'pic-fill'), line(30, 96, 130, 14, 'pic-bad')]),
    focus: () => S([r(14, 18, 100, 70, 'pic-fill'), r(14, 18, 100, 14, 'pic-line', 6), r(60, 48, 86, 52, 'pic-warn-fill'), line(72, 66, 130, 66, 'pic-line'), line(72, 80, 112, 80, 'pic-line')]),
    offline: () => S([svg('path', { d: 'M44 82 H114 A24 24 0 0 0 112 36 A34 34 0 0 0 48 42 A20 20 0 0 0 44 82 Z', class: 'pic-fill' }), line(46, 96, 118, 18, 'pic-bad')]),
    capture: () => S([r(20, 14, 120, 76, 'pic-fill'), circ(112, 30, 9, 'pic-bad'), r(36, 40, 50, 8, 'pic-line', 3), r(36, 56, 66, 8, 'pic-line', 3)]),
    other: () => S([circ(80, 55, 40, 'pic-fill'), line(80, 34, 80, 62, 'pic-warn'), circ(80, 78, 4, 'pic-warn')]),
  };

  // ───── per-kind detail (extra card under the steps) ─────
  const DETAIL = {
    offline(s) {
      const sync = s.sync || {}; const limit = (s.maxOfflineMinutes || 15) * 60000; const ms = sync.offlineSince ? Math.max(0, Date.now() - sync.offlineSince) : (sync.offlineMs || 0);
      const pct = Math.min(100, Math.round((ms / limit) * 100));
      return h('div', { class: 'card detail' }, h('div', { class: 'detail-row' }, h('span', {}, t('stripOffline')), h('strong', {}, KS.fmt.clock(ms))),
        h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct }, h('div', { class: ['bar-fill', 'bar-warn', `w-${Math.round(pct / 5) * 5}`] })),
        h('p', { class: 'small' }, t('r.offline_minutes', { n: s.maxOfflineMinutes || 15 })), sync.pending ? h('p', { class: 'small' }, t('stripPending', { n: sync.pending })) : null);
    },
    clock() { return h('div', { class: 'card detail' }, h('div', { class: 'detail-row' }, h('span', {}, t('c.clock')), h('strong', { class: 'mono' }, new Date().toLocaleTimeString()))); },
    integrity(s) { return s.sessionRef ? h('div', { class: 'card detail' }, h('div', { class: 'detail-row' }, h('span', {}, t('helpSession')), h('strong', { class: 'mono' }, s.sessionRef))) : null; },
    focus() { return h('p', { class: 'notice notice-info', role: 'status' }, t('invigilatorSees')); },
  };

  function params(kind, b) {
    const m = String(b.message || '');
    if (kind === 'display') { const n = (m.match(/(\d+) screens/) || [])[1]; const max = (m.match(/until only (\d+)/) || [])[1]; return { n: n || '2', max: max || '1' }; }
    if (kind === 'proc') return { name: (m.match(/Close (.+?)[.]( Check|$)/) || [])[1] || b.title };
    if (kind === 'usb') return { name: (m.match(/Remove (.+?) to continue/) || [])[1] || '' };
    return { detail: m.replace(/^Turn off: /, '') };
  }

  function blockedPage(s) {
    const [first, ...rest] = s.blocks;
    const kind = KS.blockKind(first.id);
    const pre = `b.${kind}`;
    const p = params(kind, first);
    const stepKeys = ['s1', 's2', 's3'].map((k) => `${pre}.${k}`).filter(KS.has);
    const since = s.blockedAt ? Date.now() - s.blockedAt : 0;
    return h('section', { class: `page page-wide blocked blocked-${kind}`, dataset: { kind } },
      h('div', { class: 'blocked-head' }, h('div', { class: 'pic-wrap' }, (PICS[kind] || PICS.other)()),
        h('div', {}, h('p', { class: 'eyebrow' }, s.blocks.length > 1 ? t('blockedMany', { n: s.blocks.length }) : t('blockedTitle')),
          h('h1', { id: 'title' }, t(`${pre}.title`)), h('p', { class: 'lead lead-strong' }, t(`${pre}.why`, p)),
          h('p', { class: 'lead' }, t('blockedLead', { safe: t('yourTimeIsSafe') })))),
      h('section', { class: 'card', 'aria-labelledby': 'bs' }, h('h2', { id: 'bs' }, t('blockedStepsTitle')), ui.steps(stepKeys)),
      (DETAIL[kind] || (() => null))(s),
      rest.length ? h('section', { class: 'card', 'aria-labelledby': 'bo' }, h('h2', { id: 'bo' }, t('blockedMany', { n: s.blocks.length })), h('ul', { class: 'plain-list' }, s.blocks.map((b) => h('li', {}, h('strong', {}, t(`b.${KS.blockKind(b.id)}.title`)))))) : null,
      since > 5000 ? h('p', { class: 'small' }, t('blockedSince', { t: KS.fmt.span(since) })) : null);
  }

  // One registered screen per kind so each can be targeted (and previewed) by name.
  for (const kind of ['display', 'proc', 'usb', 'network', 'integrity', 'clock', 'media', 'focus', 'offline', 'capture', 'other']) KS.screen(`blocked-${kind}`, { full: true, render: blockedPage });
})();
