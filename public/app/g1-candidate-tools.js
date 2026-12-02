// MEASUR Proctoring frontend, Batch G1: tools a candidate can use before exam day. A checklist that remembers what you ticked,
// a device check that runs in your own browser and sends nothing, and a calendar file so you do not miss the start.
import { h, route, api, fmt, sessionStore, download } from './g1-core.js';
import { pageHead, card, chip, banner, button, viewState, kv, progress, empty, switchControl, toast } from './g1-ui.js';

const CAN = ['candidate'];

/* ───── FE-CAN-050 exam-day checklist ───── */
const CHECKLIST = [
  { id: 'id', group: 'Bring', text: 'Photo ID that shows your name and photo clearly' },
  { id: 'charger', group: 'Bring', text: 'Charger plugged in, or a full battery' },
  { id: 'water', group: 'Bring', text: 'Water, if the rules allow it' },
  { id: 'room', group: 'Room', text: 'A quiet room where nobody will walk in' },
  { id: 'light', group: 'Room', text: 'Light on your face, not behind you' },
  { id: 'desk', group: 'Room', text: 'Desk clear of everything the instructions do not allow' },
  { id: 'phone', group: 'Room', text: 'Phone away, unless it is your second camera' },
  { id: 'browser', group: 'Device', text: 'Latest Chrome, Edge or Firefox, with extensions turned off' },
  { id: 'updates', group: 'Device', text: 'No updates or restarts waiting' },
  { id: 'apps', group: 'Device', text: 'Other programs closed, notifications off' },
  { id: 'check', group: 'Device', text: 'Device check run and passed' },
  { id: 'time', group: 'Plan', text: 'I know when my exam opens and how long it lasts' },
  { id: 'arrive', group: 'Plan', text: 'I will sign in ten minutes early' },
  { id: 'help', group: 'Plan', text: 'I know where to press “I have a problem”' },
];
const KEY = 'g1.candidate.checklist';
const readTicks = () => { try { return new Set(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch { return new Set(); } };
const writeTicks = (s) => { try { localStorage.setItem(KEY, JSON.stringify([...s])); } catch { /* storage may be blocked; the list still works for this visit */ } };

route('/candidate/checklist', {
  title: 'Exam-day checklist', roles: CAN, code: 'FE-CAN-050',
  nav: { group: 'Prepare', label: 'Checklist', icon: 'check', order: 20 },
  render() {
    const ticks = readTicks();
    const list = h('div', { class: 'stack stack-4' });
    const meter = h('div', {});
    const paint = () => {
      const done = CHECKLIST.filter((c) => ticks.has(c.id)).length;
      meter.replaceChildren(progress({ value: done, max: CHECKLIST.length, label: `${done} of ${CHECKLIST.length} ready`, tone: done === CHECKLIST.length ? 'ok' : 'info' }));
    };
    const groups = [...new Set(CHECKLIST.map((c) => c.group))];
    for (const g of groups) {
      list.append(card({
        title: g,
        body: h('div', { class: 'stack stack-2' }, CHECKLIST.filter((c) => c.group === g).map((c) => {
          const box = h('input', { type: 'checkbox', id: `chk-${c.id}`, checked: ticks.has(c.id), onChange: () => { box.checked ? ticks.add(c.id) : ticks.delete(c.id); writeTicks(ticks); paint(); } });
          return h('label', { class: 'check-row', for: `chk-${c.id}` }, box, h('span', {}, c.text));
        })),
      }));
    }
    paint();
    const reset = button({ label: 'Start again', variant: 'ghost', onClick: () => { ticks.clear(); writeTicks(ticks); list.querySelectorAll('input').forEach((i) => { i.checked = false; }); paint(); } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'Exam-day checklist', lede: 'Tick things off as you go. Your ticks stay on this device.', actions: [reset] }), meter, list);
  },
});

/* ───── FE-CAN-051 device check that runs only in this browser ───── */
const CHECKS = [
  { id: 'secure', label: 'Secure connection', run: async () => (window.isSecureContext ? ok('This page is on a secure connection.') : bad('Cameras only work on a secure connection. Use the link from your email.')) },
  { id: 'browser', label: 'Browser', run: async () => {
    const ua = navigator.userAgent; const m = ua.match(/(Edg|Chrome|Firefox|Version)\/(\d+)/);
    const name = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Unknown';
    return m && name !== 'Unknown' ? ok(`${name} ${m[2]}`) : warn('We could not recognise this browser. Use Chrome, Edge or Firefox.');
  } },
  { id: 'screen', label: 'Screen size', run: async () => {
    const w = screen.width; const hgt = screen.height;
    return w >= 1024 && hgt >= 600 ? ok(`${w} × ${hgt}`) : warn(`${w} × ${hgt} is small. Use a laptop or desktop for the exam.`);
  } },
  { id: 'camera', label: 'Camera found', run: async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return bad('This browser cannot reach cameras.');
    const list = await navigator.mediaDevices.enumerateDevices(); const n = list.filter((d) => d.kind === 'videoinput').length;
    return n ? ok(`${n} camera${n > 1 ? 's' : ''} found`) : bad('No camera found. Plug one in or choose a device that has one.');
  } },
  { id: 'mic', label: 'Microphone found', run: async () => {
    const list = await navigator.mediaDevices.enumerateDevices(); const n = list.filter((d) => d.kind === 'audioinput').length;
    return n ? ok(`${n} microphone${n > 1 ? 's' : ''} found`) : bad('No microphone found.');
  } },
  { id: 'screenshare', label: 'Screen sharing available', run: async () => (navigator.mediaDevices?.getDisplayMedia ? ok('This browser can share your screen.') : bad('This browser cannot share your screen. Use a desktop browser.')) },
  { id: 'permissions', label: 'Camera and microphone permission', run: async () => {
    if (!navigator.permissions?.query) return warn('We cannot read permissions here. The real check asks you.');
    const out = [];
    for (const name of ['camera', 'microphone']) { try { out.push(`${name}: ${(await navigator.permissions.query({ name })).state}`); } catch { out.push(`${name}: unknown`); } }
    return out.some((s) => s.endsWith('denied')) ? bad(`${out.join(', ')}. Allow them in the browser’s address bar.`) : ok(out.join(', '));
  } },
  { id: 'storage', label: 'Saving answers on this device', run: async () => {
    try { localStorage.setItem('g1.test', '1'); localStorage.removeItem('g1.test'); return ok('Your browser can save your work on this device.'); } catch { return warn('Storage is blocked. Turn off private browsing.'); }
  } },
  { id: 'battery', label: 'Power', run: async () => {
    if (!navigator.getBattery) return ok('Not reported by this browser. Plug in anyway.');
    const b = await navigator.getBattery(); const pct = Math.round(b.level * 100);
    return b.charging || pct >= 60 ? ok(`${pct}%${b.charging ? ', charging' : ''}`) : warn(`${pct}% and not charging. Plug in before you start.`);
  } },
  { id: 'network', label: 'Connection to the service', run: async () => {
    const t0 = performance.now(); const res = await fetch('/healthz', { cache: 'no-store' }); const ms = Math.round(performance.now() - t0);
    if (!res.ok) return bad('The service did not answer. Try again in a minute.');
    return ms < 400 ? ok(`Answered in ${ms} ms`) : ms < 1200 ? warn(`Answered in ${ms} ms. A wired connection would be steadier.`) : bad(`Answered in ${ms} ms. This is too slow for a live exam.`);
  } },
  { id: 'clock', label: 'Device clock', run: async () => {
    const res = await fetch('/healthz', { cache: 'no-store' }); const server = Date.parse(res.headers.get('date') || '');
    if (!server) return ok('Not checked.');
    const skew = Math.abs(Date.now() - server) / 1000;
    return skew < 60 ? ok('Your clock is right.') : bad(`Your clock is ${Math.round(skew / 60)} minutes out. Set it to automatic.`);
  } },
];
function ok(text) { return { kind: 'ok', text }; }
function warn(text) { return { kind: 'warn', text }; }
function bad(text) { return { kind: 'bad', text }; }

route('/candidate/device-check', {
  title: 'Device check', roles: CAN, code: 'FE-CAN-051',
  nav: { group: 'Prepare', label: 'Device check', icon: 'shield', order: 21 },
  render(ctx) {
    const results = new Map();
    const table = h('div', { class: 'stack stack-3' });
    const summary = h('div', {});
    const draw = () => {
      table.replaceChildren(...CHECKS.map((c) => {
        const r = results.get(c.id);
        return card({ title: c.label, actions: [r ? chip(r.kind, r.kind === 'ok' ? 'Good' : r.kind === 'warn' ? 'Check' : 'Fix') : chip('info', 'Waiting')], body: h('p', {}, r ? r.text : 'Not run yet.') });
      }));
      const vals = [...results.values()];
      const fix = vals.filter((v) => v.kind === 'bad').length; const check = vals.filter((v) => v.kind === 'warn').length;
      summary.replaceChildren(vals.length < CHECKS.length ? progress({ value: vals.length, max: CHECKS.length, label: 'Checking…' })
        : fix ? banner({ kind: 'bad', title: `${fix} thing${fix > 1 ? 's' : ''} to fix`, body: 'Fix these before exam day. Each card says how.' })
          : check ? banner({ kind: 'warn', title: 'Nearly there', body: `${check} thing${check > 1 ? 's' : ''} worth a look.` })
            : banner({ kind: 'ok', title: 'Your device looks ready', body: 'Run this again on exam day.' }));
    };
    const runAll = async () => {
      results.clear(); draw();
      for (const c of CHECKS) {
        if (ctx.signal?.aborted) return;
        try { results.set(c.id, await c.run()); } catch (e) { results.set(c.id, bad(`This check could not run: ${e.message || 'unknown reason'}.`)); }
        draw();
      }
    };
    draw(); runAll();
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Device check', lede: 'Runs in your browser. Nothing here is sent to anyone.', actions: [button({ label: 'Run again', variant: 'primary', onClick: runAll })] }),
      summary, table, card({ body: h('p', {}, 'For a full test with your camera and microphone, use the ', h('a', { href: '#/browser-check' }, 'browser check'), '.') }));
  },
});

/* ───── FE-CAN-052 calendar file for upcoming exams ───── */
const icsStamp = (iso) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
const icsText = (s) => String(s).replace(/([,;\\])/g, '\\$1').replace(/\n/g, '\\n');
function buildIcs(exams) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MEASUR Business College//Exams//EN', 'CALSCALE:GREGORIAN'];
  for (const e of exams) {
    lines.push('BEGIN:VEVENT', `UID:${e.examId}-${e.sessionId || 'x'}@measur`, `DTSTAMP:${icsStamp(new Date().toISOString())}`,
      `DTSTART:${icsStamp(e.opensAt)}`, `DTEND:${icsStamp(e.closesAt)}`, `SUMMARY:${icsText(`Exam: ${e.title}`)}`,
      `DESCRIPTION:${icsText(`Sign in ten minutes early. Run the device check first. Duration ${e.durationMinutes} minutes.`)}`,
      'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', 'DESCRIPTION:Exam in one hour', 'END:VALARM', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

route('/candidate/calendar', {
  title: 'My exam calendar', roles: CAN, code: 'FE-CAN-052',
  nav: { group: 'Prepare', label: 'Calendar', icon: 'calendar', order: 22 },
  render(ctx) {
    const body = h('div', {});
    viewState(body, () => api.get('/v1/b8/me/dashboard', { signal: ctx.signal }), (d) => {
      const items = (d.items || []).filter((e) => e.opensAt && e.closesAt).sort((a, b) => Date.parse(a.opensAt) - Date.parse(b.opensAt));
      return h('div', { class: 'stack stack-4' },
        ...items.map((e) => card({
          title: e.title, subtitle: `${fmt.dateTime(e.opensAt)} to ${fmt.dateTime(e.closesAt)}`,
          actions: [chip(e.state === 'active' ? 'ok' : 'info', fmt.words(e.state || 'upcoming'))],
          body: kv([['Length', `${e.durationMinutes} minutes`], ['Attempts', `${e.attempts} of ${e.attemptLimit}`], ['Opens', fmt.relative(e.opensAt)]]),
        })),
        button({ label: 'Download calendar file', variant: 'primary', onClick: () => { download('my-exams.ics', buildIcs(items), 'text/calendar;charset=utf-8'); toast('Calendar file saved. Open it to add the exams.'); } }));
    }, { signal: ctx.signal, isEmpty: (d) => !(d.items || []).length, emptyState: { icon: 'calendar', title: 'No exams yet', message: 'When you are booked onto an exam it appears here.' } });
    return h('div', { class: 'stack stack-5' }, pageHead({ title: 'My exam calendar', lede: 'Every exam you are booked on. Add them to your own calendar with one file.' }), body);
  },
});

/* ───── FE-CAN-053 reminders preference kept on this device ───── */
route('/candidate/reminders', {
  title: 'Reminders', roles: CAN, code: 'FE-CAN-053',
  nav: { group: 'Prepare', label: 'Reminders', icon: 'bell', order: 23 },
  render() {
    const store = (k, def) => { try { const v = localStorage.getItem(`g1.rem.${k}`); return v === null ? def : v === '1'; } catch { return def; } };
    const put = (k, v) => { try { localStorage.setItem(`g1.rem.${k}`, v ? '1' : '0'); } catch { /* ignore */ } };
    const opts = [
      ['hour', 'Tell me when an exam is one hour away', true],
      ['check', 'Remind me to run the device check the day before', true],
      ['sound', 'Play a soft sound when a staff message arrives during an exam', false],
    ];
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'Reminders', lede: 'These apply only while this page is open on this device.' }),
      card({ body: h('div', { class: 'stack stack-3' }, opts.map(([k, label, def]) => switchControl({ label, checked: store(k, def), onChange: (v) => put(k, v) }))) }),
      banner({ kind: 'info', title: 'Want reminders when the page is closed?', body: 'Download the calendar file. Your calendar app will remind you.' }));
  },
});
