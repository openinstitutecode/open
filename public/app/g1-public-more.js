// MEASUR Proctoring frontend, Batch G1: more public pages. The full privacy notice read from the service, and a browser guide
// that checks your own browser against the rules of the college. No sign-in is needed for either.
import { h, route, api, fmt, parseHash } from './g1-core.js';
import { pageHead, card, chip, banner, button, viewState, kv, empty, tag } from './g1-ui.js';

const LISTS = [
  ['supported', 'Works well', 'ok'],
  ['notRecommended', 'Works, but not recommended', 'warn'],
  ['notAllowed', 'Not allowed for exams', 'bad'],
];

function bullets(items, emptyText) {
  if (!items || !items.length) return h('p', { class: 'muted' }, emptyText);
  return h('ul', { class: 'stack stack-2 help-article' }, items.map((i) => h('li', {}, typeof i === 'string' ? i : (i.name || i.label || JSON.stringify(i)))));
}

// FE-PUB-005 the full privacy notice
route('/privacy/notice', {
  title: 'Privacy notice', public: true, code: 'FE-PUB-005',
  render(ctx) {
    const inst = parseHash().query.inst;
    const body = h('div', {});
    viewState(body, () => api.get(`/v1/b8/public/privacy-info${inst ? `?inst=${encodeURIComponent(inst)}` : ''}`, { signal: ctx.signal, quiet: true }), (d) => h('div', { class: 'stack stack-5' },
      card({ title: 'Who is responsible', body: kv([
        ['Controller', d.controller || 'Your institution'],
        ['Contact', d.contact ? h('a', { href: `mailto:${d.contact}` }, d.contact) : 'Ask your examinations office'],
      ]) }),
      card({ title: 'Why this is done', body: h('p', {}, d.lawfulBasis || '') }),
      card({ title: 'Companies that handle data for us', body: bullets((d.processors || []).map((p) => (typeof p === 'string' ? p : `${p.name}${p.purpose ? ` — ${p.purpose}` : ''}`)), 'No outside company handles your data.') }),
      card({ title: 'How long data is kept', body: (d.retention || []).length
        ? h('div', { class: 'stack stack-2' }, d.retention.map((r) => h('div', { class: 'row-between' }, h('span', {}, fmt.words(r.kind || r.category || r.name || 'Data')), chip('info', r.days ? `${r.days} days` : fmt.words(r.period || 'See notice')))))
        : h('p', { class: 'muted' }, 'Retention periods are set per exam. Ask your examinations office.') }),
      card({ title: 'Your rights', body: bullets(d.yourRights, 'Ask your examinations office.') }),
      card({ title: 'Automated tools', body: h('p', {}, d.automatedDecisions || '') }),
      d.howToAsk ? card({ title: 'How to ask', body: h('p', {}, d.howToAsk) }) : null,
    ), { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Privacy notice', lede: 'The full notice, in plain words.', actions: [button({ label: 'Short version', variant: 'ghost', onClick: () => { location.hash = '#/privacy'; } })] }), body);
  },
});

// FE-PUB-006 browser guide for the browser you are using
route('/browser-guide', {
  title: 'Browser guide', public: true, code: 'FE-PUB-006',
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/public/browser-help', { signal: ctx.signal, quiet: true }), (d) => {
      const yb = d.yourBrowser || {};
      const tone = yb.verdict === 'supported' ? 'ok' : yb.verdict === 'not_allowed' ? 'bad' : yb.verdict === 'not_recommended' ? 'warn' : 'info';
      return h('div', { class: 'stack stack-5' },
        banner({ kind: tone === 'ok' ? 'ok' : tone === 'bad' ? 'bad' : tone === 'warn' ? 'warn' : 'info', title: `Your browser: ${fmt.words(yb.browser || 'unknown')}${yb.version ? ` ${yb.version}` : ''}`, body: yb.message || '' }),
        h('div', { class: 'grid grid-3' }, LISTS.map(([key, title, kind]) => card({ title, tone: kind, body: bullets(d[key], 'Nothing listed.') }))),
        card({ title: 'Tips', body: bullets(d.tips, 'No tips.') }),
        card({ body: h('p', {}, 'Ready to test the hardware? Open the ', h('a', { href: '#/browser-check' }, 'browser check'), '.') }));
    }, { signal: ctx.signal });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Browser guide', lede: 'Which browsers we accept, and how to prepare yours.' }), body);
  },
});

// FE-PUB-007 contact and where to go for what
route('/contact', {
  title: 'Who to ask', public: true, code: 'FE-PUB-007',
  render() {
    const rows = [
      ['I cannot sign in', 'Ask your examinations office to resend your link. Links expire for safety.'],
      ['My equipment does not work', 'Run the browser check, then contact support. Have your exam name ready.'],
      ['I have a disability or need arrangements', 'Ask for arrangements in good time. You can do this from your candidate home once you are signed in.'],
      ['A concern was raised about my exam', 'Sign in and open the case. You can explain in your own words and appeal a finding.'],
      ['I want to know what is held about me', 'See the privacy notice, then ask your examinations office.'],
    ];
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Who to ask', lede: 'Pick what matches your problem.' }),
      h('div', { class: 'stack stack-3' }, rows.map(([t, b]) => card({ title: t, body: h('p', {}, b) }))),
      card({ body: h('p', {}, 'More: ', h('a', { href: '#/help' }, 'Help'), ' · ', h('a', { href: '#/privacy/notice' }, 'Privacy notice'), ' · ', h('a', { href: '#/status' }, 'Service status')) }));
  },
});
