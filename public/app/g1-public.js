// MEASUR Proctoring frontend, Batch G1: public pages that need no sign-in. Help, privacy, service status, browser check.
import { h, route, api, fmt, mount, poll } from './g1-core.js';
import { pageHead, card, chip, banner, button, viewState, kv, icon, progress, empty } from './g1-ui.js';

// FE-PUB-001 help for everyone
route('/help', {
  title: 'Help', public: true, code: 'FE-PUB-001',
  render() {
    const topics = [
      ['Before the exam', 'Run the browser check, charge your device, find a quiet place with good light, and keep your photo ID ready.'],
      ['During the exam', 'Stay in view of the camera. Your answers save as you type. Use "I have a problem" if anything goes wrong.'],
      ['If your connection drops', 'Stay on the page. The exam reconnects by itself and you can keep going.'],
      ['After the exam', 'Keep your receipt code. If a concern is raised, you will be told and can explain in your own words.'],
    ];
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Help', lede: 'How online exams with MEASUR Business College work.' }),
      h('div', { class: 'grid grid-2' }, topics.map(([t, b]) => card({ title: t, body: h('p', {}, b) }))),
      card({ title: 'Check your device', body: h('p', {}, 'Open the ', h('a', { href: '#/browser-check' }, 'browser check'), ' to test your camera, microphone and connection without starting an exam.') }),
      card({ title: 'Is the service running?', body: h('p', {}, 'See the ', h('a', { href: '#/status' }, 'service status'), '.') }));
  },
});

// FE-PUB-002 privacy summary in plain words
route('/privacy', {
  title: 'Privacy', public: true, code: 'FE-PUB-002',
  render() {
    const rows = [
      ['What is recorded', 'Your camera, microphone and screen during the exam, your answers, and technical details such as browser and connection quality.'],
      ['Why', 'To keep the exam fair for everyone. Recording is only on while an exam is running.'],
      ['Who can see it', 'Only authorised staff with a reason. Every viewing is logged.'],
      ['Automated tools', 'Software may flag moments for a person to look at. It never decides an outcome on its own.'],
      ['Your rights', 'You can ask what is held about you, ask for corrections, explain any concern, and appeal a finding.'],
    ];
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Privacy', lede: 'The short version. Signed-in candidates can see the full notice for their own exam.' }),
      h('div', { class: 'grid grid-2' }, rows.map(([t, b]) => card({ title: t, body: h('p', {}, b) }))));
  },
});

// FE-PUB-003 service status from /healthz
route('/status', {
  title: 'Service status', public: true, code: 'FE-PUB-003',
  render(ctx) {
    const body = h('div', {});
    const view = viewState(body, async () => {
      const started = performance.now();
      const res = await fetch('/healthz', { cache: 'no-store', signal: ctx.signal });
      const ms = Math.round(performance.now() - started);
      let data = {};
      try { data = await res.json(); } catch { /* plain text health */ }
      return { ok: res.ok, ms, data };
    }, ({ ok, ms, data }) => h('div', { class: 'stack' },
      banner({ kind: ok ? 'ok' : 'bad', title: ok ? 'Everything is running' : 'We are having a problem', body: ok ? 'Exams and sign-in are available.' : 'Please try again in a few minutes. Your saved answers are safe.' }),
      kv([['Checked', fmt.dateTime(Date.now())], ['Response time', `${ms} ms`], ...Object.entries(data).filter(([, v]) => typeof v !== 'object').slice(0, 6).map(([k, v]) => [fmt.words(k), String(v)])])),
    { signal: ctx.signal });
    poll(() => view.reload(), 30000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Service status', lede: 'Updates every 30 seconds.' }), body);
  },
});

// FE-PUB-004 browser check: no sign-in, nothing recorded or sent
route('/browser-check', {
  title: 'Browser check', public: true, code: 'FE-PUB-004',
  render() {
    const results = h('div', { class: 'stack' });
    const ua = navigator.userAgent;
    const checks = [
      ['Modern browser', () => 'fetch' in window && 'Promise' in window, 'Use a current version of Chrome, Edge or Firefox.'],
      ['Camera available', () => !!navigator.mediaDevices?.getUserMedia, 'Your browser cannot reach a camera. Try another browser.'],
      ['Secure connection', () => window.isSecureContext, 'The page must be opened over https.'],
      ['Local storage', () => { try { localStorage.setItem('g1.t', '1'); localStorage.removeItem('g1.t'); return true; } catch { return false; } }, 'Allow site data so your progress can be kept.'],
      ['Screen size', () => Math.min(screen.width, screen.height) >= 600, 'A larger screen is recommended for exams.'],
    ];
    const run = button({ label: 'Run the check', variant: 'primary', onClick: async () => {
      run.setLoading(true);
      const out = checks.map(([name, fn, fix]) => { let ok = false; try { ok = !!fn(); } catch { ok = false; } return h('li', { class: 'cluster' }, chip(ok ? 'ok' : 'bad', ok ? 'Ready' : 'Needs attention'), h('strong', {}, name), ok ? null : h('span', { class: 'muted' }, fix)); });
      const passed = out.length;
      mount(results, h('ul', { class: 'stack stack-3', style: { listStyle: 'none', padding: '0', margin: '0' } }, out), h('p', { class: 'small muted' }, `Browser: ${ua}`));
      run.setLoading(false);
    } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Browser check', lede: 'Nothing is recorded or sent to us during this check.' }), card({ body: h('div', { class: 'stack' }, run, results) }));
  },
});
import './g1-public-more.js';
import './g1-public-faq.js';
