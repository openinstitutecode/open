// MEASUR Proctoring frontend: the exam program (kiosk) screens. Three dedicated pages, one per audience:
//   candidate  → get the program, open the exam in it, see that it is running
//   invigilator / supervisor → see every candidate's program at a glance and act on one candidate
//   admin → program releases, prohibited-program list, exit PIN per exam, per-exam rules
// Browser pages smoke-tested against seeded EX1 data. Native Electron handoff, signed installers, and OS lockdown still need platform-specific testing.
import { h, route, api, fmt, mount, poll, parseHash } from './g1-core.js';
import { pageHead, card, chip, button, banner, empty, stat, table, toast, toastError, confirmDialog, promptDialog, modal, copyButton, announce } from './g1-ui.js';
import { examPicker, withLoading } from './g3-kit.js';

/** A success message that is both shown and announced to screen readers. */
const ok = (msg) => { toast(msg); announce(msg); };

const ago = (iso) => (iso ? fmt.relative?.(iso) || fmt.dateTime(iso) : '—');
const bytes = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n >= 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} B`);
const PLATFORM_NAME = { windows: 'Windows', win32: 'Windows', macos: 'macOS', darwin: 'macOS', linux: 'Linux' };
const platformName = (p) => PLATFORM_NAME[String(p || '').toLowerCase()] || String(p || 'Unknown');

function guessPlatform() {
  const ua = navigator.userAgent || '';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Mac OS X|Macintosh/i.test(ua)) return 'macos';
  return 'other';
}
const matchesPlatform = (rel, want) => {
  const p = String(rel.platform || '').toLowerCase();
  return want === 'windows' ? /^win/.test(p) : want === 'macos' ? /^(mac|darwin)/.test(p) : false;
};

const KIOSK_STATE = {
  running: ['ok', 'Open and running'],
  silent: ['warn', 'Not heard from'],
  closed: ['neutral', 'Closed'],
  not_opened: ['neutral', 'Not opened yet'],
};
const kioskChip = (k) => { const [kind, text] = KIOSK_STATE[k] || ['neutral', 'Unknown']; return chip(kind, text); };

/* ═══════════════════════════ candidate: get the program and open my exam in it ═══════════════════════════ */

route('/candidate/kiosk', {
  title: 'Exam program', roles: ['candidate'],
  nav: { group: 'My exams', label: 'Exam program', icon: 'monitor', order: 6 },
  render(ctx) {
    const host = h('div', { class: 'stack stack-5' });
    const wanted = parseHash().query.session || null;

    const load = async () => {
      const [dash, dl] = await Promise.all([
        api.get('/v1/b8/me/dashboard', { signal: ctx.signal, quiet: true }).catch(() => ({ items: [] })),
        api.get('/v1/kiosk/downloads', { signal: ctx.signal, quiet: true }).catch(() => ({ downloads: [] })),
      ]);
      const usable = (dash.items || []).filter((i) => i.sessionId && ['waiting', 'admitted', 'active', 'paused', 'disconnected'].includes(i.state));
      const item = usable.find((i) => i.sessionId === wanted) || usable[0] || null;
      const status = item ? await api.get(`/v1/sessions/${encodeURIComponent(item.sessionId)}/kiosk/status`, { signal: ctx.signal, quiet: true }).catch(() => null) : null;
      return { item, status, downloads: dl.downloads || [] };
    };

    const view = withLoading(host, load, (d, { reload }) => candidatePage(d, reload), { signal: ctx.signal });
    poll(() => view.reload(), 8000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5 kx' },
      pageHead({ title: 'Use the exam program', lede: 'Some exams must be taken in the MEASUR exam program. It keeps your exam in front of you and tells your invigilator if something needs attention. This page walks you through it in three steps.' }),
      host);
  },
});

function candidatePage({ item, status, downloads }, reload) {
  const want = guessPlatform();
  const sorted = downloads.slice().sort((a, b) => Number(matchesPlatform(b, want)) - Number(matchesPlatform(a, want)));
  const running = !!status?.running;
  const opened = !!status?.opened;

  const needed = status
    ? (status.required ? banner({ kind: 'info', title: 'Your exam must be taken in the exam program', body: 'You cannot start it in the browser. Follow the steps below.' })
      : banner({ kind: 'ok', title: 'The exam program is optional for this exam', body: 'You can use it, or take the exam in your browser as usual.' }))
    : banner({ kind: 'info', title: 'Get ready before exam day', body: 'Install the program now so you are not rushed later. Your exam appears here once it is set up for you.' });

  const step1 = card({
    title: '1. Get the program', subtitle: 'Free. About a minute to download on a normal connection.',
    body: sorted.length
      ? h('div', { class: 'stack stack-3' }, sorted.map((r, i) => h('div', { class: 'kx-download' },
        h('div', {}, h('strong', {}, `MEASUR Exam Program for ${platformName(r.platform)}`), ' ', i === 0 && matchesPlatform(r, want) ? chip('info', 'For this computer') : null,
          h('p', { class: 'small muted' }, `Version ${r.version} · ${bytes(r.size)}${r.mandatory ? ' · required update' : ''}`),
          h('details', { class: 'small' }, h('summary', {}, 'Check the file is genuine'), h('p', { class: 'muted' }, 'After downloading, its SHA-256 fingerprint must match:'), h('code', { class: 'kx-hash' }, r.sha256), copyButton(r.sha256, { label: 'Copy fingerprint' }))),
        button({ label: 'Download', icon: 'download', variant: i === 0 ? 'primary' : 'secondary', href: r.url })))
      )
      : empty({ icon: 'download', title: 'No download is published yet', message: 'Ask your exam team to publish the program for your computer type.' }),
  });

  const step2 = card({ title: '2. Install it', subtitle: 'Run the file you downloaded.', body: h('ol', { class: 'kx-steps' },
    h('li', {}, 'Open the downloaded file and follow the screens.'),
    h('li', {}, 'Use a normal account. You do not need administrator rights to take the exam.'),
    h('li', {}, 'Close other programs such as screen recorders, chat apps and remote-help tools.')) });

  const launchBtn = button({
    label: running ? 'Open my exam in the program again' : 'Open my exam in the program', icon: 'monitor', variant: 'primary', size: 'lg', disabled: !item,
    onClick: async () => {
      launchBtn.setLoading?.(true);
      try {
        const r = await api.post(`/v1/sessions/${encodeURIComponent(item.sessionId)}/kiosk-launch`, {});
        mount(linkBox, launchResult(r.url, r.expiresInSec));
        window.location.href = r.url;
      } catch (e) { toastError(e); } finally { launchBtn.setLoading?.(false); }
    },
  });
  const linkBox = h('div', {});
  const step3 = card({
    title: '3. Open your exam in the program', subtitle: item ? item.title || 'Your exam' : 'Available once your exam is set up',
    body: h('div', { class: 'stack stack-3' },
      h('div', { class: 'cluster cluster-3' }, launchBtn, running ? chip('ok', 'Program is open') : opened ? chip('warn', 'Program was opened, now closed') : chip('neutral', 'Program not opened yet')),
      h('p', { class: 'small muted' }, 'Your browser will ask to open the MEASUR Exam Program. Choose “Open”. The link works once and only on this computer.'), linkBox),
  });

  const help = card({ title: 'If something goes wrong', body: h('div', { class: 'stack stack-2' },
    faq('The browser does not ask to open the program', 'Install the program first (step 2). Then press the button again. If you use a school-managed computer, ask IT to allow “measur-kiosk” links.'),
    faq('The link says it is not valid', 'Links expire after a few minutes and work for one computer only. Press the button again to get a fresh one.'),
    faq('The program closed in the middle of my exam', 'Open the exam from this page again. You continue where you stopped, on the same computer. Your invigilator is told.'),
    faq('I use assistive technology', 'Screen readers and magnifiers keep working in the program. Tell your invigilator if something does not.')) });

  return h('div', { class: 'stack stack-5' }, needed, h('div', { class: 'stack stack-4' }, step1, step2, step3), help,
    button({ label: 'Check again', variant: 'tertiary', icon: 'refresh', onClick: reload }));
}

const faq = (q, a) => h('details', { class: 'kx-faq' }, h('summary', {}, q), h('p', { class: 'muted' }, a));
function launchResult(url, secs) {
  return h('div', { class: 'kx-link' }, h('p', { class: 'small muted' }, `If nothing opened, copy this link into the program (valid for ${Math.round((secs || 900) / 60)} minutes):`), h('code', { class: 'kx-hash' }, url), copyButton(url, { label: 'Copy link' }));
}

/* ═══════════════════════════ invigilator: every candidate's program in one list ═══════════════════════════ */

route('/desk/kiosk', {
  title: 'Exam programs', roles: ['invigilator', 'supervisor'],
  nav: { group: 'Exam day', label: 'Exam programs', icon: 'monitor', order: 12 },
  render(ctx) {
    const host = h('div', {});
    let view;
    const picker = examPicker({ value: parseHash().query.exam || null, signal: ctx.signal, onChange: () => view?.reload() });
    view = withLoading(host, async () => { await picker.ready; return picker.value() ? api.get(`/v1/exams/${encodeURIComponent(picker.value())}/kiosk/fleet`, { signal: ctx.signal, quiet: true }) : null; },
      (d, { reload }) => (d ? fleetPage(d, reload) : empty({ icon: 'calendar', title: 'Choose an exam', message: 'Pick an exam above to see its candidates.' })), { signal: ctx.signal });
    poll(() => view.reload(), 10000, { signal: ctx.signal, immediate: false });
    return h('div', { class: 'stack stack-5 kx' }, pageHead({ title: 'Exam programs', lede: 'Who has the exam program open, who has gone quiet, and what you can do for each candidate.', actions: [picker.el || picker] }), host);
  },
});

function fleetPage(d, reload) {
  const s = d.summary;
  const needAttention = d.sessions.filter((r) => r.kiosk === 'silent' || r.watchdogAlerts > 0 || r.restarts > 1);
  return h('div', { class: 'stack stack-5' },
    h('div', { class: 'grid grid-4' }, stat({ label: 'Open and running', value: s.running, tone: 'ok' }), stat({ label: 'Gone quiet', value: s.silent, tone: s.silent ? 'warn' : undefined }), stat({ label: 'Closed', value: s.closed }), stat({ label: 'Not opened yet', value: s.notOpened })),
    needAttention.length ? banner({ kind: 'warn', title: `${needAttention.length} candidate${needAttention.length === 1 ? '' : 's'} may need a look`, body: 'A quiet program may just be a slow connection. Send a ping before assuming anything.' }) : null,
    table({
      caption: 'Candidates', filter: d.sessions.length > 8 ? { placeholder: 'Find a candidate' } : null, pageSize: 25, exportName: 'exam-programs',
      columns: [
        { key: 'studentRef', label: 'Candidate', render: (r) => h('strong', {}, r.studentRef) },
        { key: 'kiosk', label: 'Program', render: (r) => kioskChip(r.kiosk), value: (r) => r.kiosk },
        { key: 'state', label: 'Exam', render: (r) => r.state },
        { key: 'platform', label: 'Computer', render: (r) => (r.platform ? `${platformName(r.platform)} · v${r.version}` : '—'), value: (r) => r.platform || '' },
        { key: 'lastSeenAt', label: 'Last heard', render: (r) => (r.lastSeenAt ? ago(r.lastSeenAt) : '—'), value: (r) => r.lastSeenAt || '' },
        { key: 'restarts', label: 'Restarts', render: (r) => (r.restarts ? String(r.restarts) : '0'), value: (r) => r.restarts ?? 0 },
        { key: 'act', label: '', render: (r) => (r.kiosk === 'not_opened' ? '' : button({ label: 'Act', size: 'sm', onClick: () => actDialog(r, reload) })), value: () => '' },
      ],
      rows: d.sessions,
    }));
}

const ACTIONS = [
  { id: 'message', label: 'Send a message', hint: 'Shown on the candidate’s screen until they dismiss it.', needs: 'text' },
  { id: 'warn', label: 'Send a warning', hint: 'Same as a message, but marked as a warning.', needs: 'text' },
  { id: 'ping', label: 'Check the program is alive', hint: 'Asks the program to answer. Safe to use at any time.' },
  { id: 'pause', label: 'Pause the exam', hint: 'Hides the exam and holds the candidate’s time.' },
  { id: 'resume', label: 'Resume the exam', hint: 'Brings a paused exam back.' },
  { id: 'lock', label: 'Lock the screen', hint: 'Covers the screen until you unlock it.' },
  { id: 'unlock', label: 'Unlock the screen', hint: '' },
  { id: 'permit', label: 'Let this candidate leave', hint: 'Gives a one-time exit code. A written reason is required and recorded.', needs: 'reason' },
  { id: 'terminate', label: 'End this candidate’s session', hint: 'Closes the program. This cannot be undone.', needs: 'reason', danger: true },
];

function actDialog(row, reload) {
  let chosen = 'message';
  const text = h('textarea', { class: 'textarea', rows: 3, maxlength: 280, 'aria-label': 'Text or reason' });
  const needsRow = h('div', { class: 'field' });
  const list = h('div', { class: 'stack stack-2', role: 'radiogroup', 'aria-label': 'What to do' }, ACTIONS.map((a) => h('label', { class: 'kx-choice' },
    h('input', { type: 'radio', name: 'kx-act', 'aria-label': a.label, value: a.id, checked: a.id === chosen, onchange: () => { chosen = a.id; paint(); } }),
    h('span', {}, h('strong', {}, a.label), a.hint ? h('span', { class: 'small muted' }, ` ${a.hint}`) : null))));
  const paint = () => {
    const a = ACTIONS.find((x) => x.id === chosen);
    mount(needsRow, a.needs ? h('div', {}, h('label', { class: 'label' }, a.needs === 'reason' ? 'Reason (at least 10 characters)' : 'Message'), text) : null);
  };
  paint();
  const dlg = modal({
    title: `Act for ${row.studentRef}`, description: `Program: ${KIOSK_STATE[row.kiosk]?.[1] || row.kiosk}`, body: h('div', { class: 'stack stack-3' }, list, needsRow),
    actions: [
      button({ label: 'Cancel', variant: 'tertiary', onClick: () => dlg.close() }),
      button({ label: 'Do it', variant: 'primary', onClick: async () => {
        const a = ACTIONS.find((x) => x.id === chosen); const v = text.value.trim();
        if (a.needs === 'text' && !v) return toast('Write the message first.', { kind: 'warn' });
        if (a.needs === 'reason' && v.length < 10) return toast('Give a reason of at least 10 characters.', { kind: 'warn' });
        if (a.danger && !(await confirmDialog({ title: `${a.label}?`, consequence: `${row.studentRef}’s exam program will close. Their saved answers are kept.`, confirmLabel: a.label, danger: true }))) return;
        try {
          if (a.id === 'permit') {
            const r = await api.post(`/v1/sessions/${encodeURIComponent(row.sessionId)}/kiosk/exit-permit`, { reason: v });
            dlg.close(); showExitCode(row, r);
          } else {
            const params = a.needs === 'text' ? { text: v } : a.id === 'terminate' ? { reason: v } : {};
            const r = await api.post(`/v1/sessions/${encodeURIComponent(row.sessionId)}/kiosk/command`, { cmd: a.id, params });
            ok(r.delivered === 'pushed' ? 'Sent. The program has it.' : 'Queued. It arrives when the program next checks in.'); dlg.close();
          }
          reload();
        } catch (e) { toastError(e); }
      } }),
    ],
  });
}

function showExitCode(row, r) {
  const dlg = modal({
    title: `Exit code for ${row.studentRef}`, body: h('div', { class: 'stack stack-3' },
      h('p', {}, 'Give this code to the candidate. It works once, on their computer only, and expires soon.'), h('code', { class: 'kx-hash kx-code' }, r.code), copyButton(r.code, { label: 'Copy code' })),
    actions: [button({ label: 'Done', variant: 'primary', onClick: () => dlg.close() })],
  });
}

/* ═══════════════════════════ admin: releases, prohibited programs, PIN, rules ═══════════════════════════ */

route('/admin/kiosk', {
  title: 'Exam program setup', roles: ['admin'],
  nav: { group: 'Service', label: 'Exam program', icon: 'monitor', order: 8 },
  render(ctx) {
    const TABS = [['releases', 'Program versions'], ['blocklist', 'Prohibited programs'], ['exam', 'Per-exam settings']];
    let tab = parseHash().query.tab || 'releases';
    const body = h('div', {});
    const bar = h('div', { class: 'kx-tabs', role: 'tablist' });
    const paint = () => {
      mount(bar, TABS.map(([id, label]) => h('button', { type: 'button', role: 'tab', class: ['kx-tab', id === tab ? 'on' : ''], 'aria-selected': String(id === tab), onclick: () => { tab = id; paint(); } }, label)));
      mount(body, tab === 'releases' ? releasesTab(ctx) : tab === 'blocklist' ? blocklistTab(ctx) : examTab(ctx));
    };
    paint();
    return h('div', { class: 'stack stack-5 kx' }, pageHead({ title: 'Exam program setup', lede: 'Which versions candidates can download, which programs are refused during an exam, and the exit PIN and rules for each exam.' }), bar, body);
  },
});

function releasesTab(ctx) {
  const host = h('div', {});
  withLoading(host, () => api.get('/v1/admin/kiosk/releases', { signal: ctx.signal }), (d, { reload }) => h('div', { class: 'stack stack-4' },
    d.releases.length ? table({
      caption: 'Program versions', pageSize: 20,
      columns: [
        { key: 'version', label: 'Version', render: (r) => h('strong', {}, r.version) },
        { key: 'platform', label: 'Computer', render: (r) => `${platformName(r.platform)} (${r.arch})`, value: (r) => r.platform },
        { key: 'size', label: 'Size', render: (r) => bytes(r.size), value: (r) => r.size },
        { key: 'mandatory', label: 'Update', render: (r) => (r.mandatory ? chip('warn', 'Required') : 'Optional'), value: (r) => r.mandatory },
        { key: 'published', label: 'Status', render: (r) => (r.published ? chip('ok', 'Published') : chip('neutral', 'Not published')), value: (r) => r.published },
        { key: 'created_at', label: 'Added', render: (r) => ago(r.created_at), value: (r) => r.created_at },
        { key: 'act', label: '', render: (r) => (r.published ? '' : button({ label: 'Publish', size: 'sm', variant: 'primary', onClick: async () => {
          if (!(await confirmDialog({ title: `Publish ${r.version} for ${platformName(r.platform)}?`, consequence: 'Candidates can download it straight away. Programs older than the minimum version are told to update.', confirmLabel: 'Publish' }))) return;
          try { await api.post(`/v1/admin/kiosk/releases/${encodeURIComponent(r.id)}/publish`, {}); ok('Published.'); reload(); } catch (e) { toastError(e); }
        } })), value: () => '' },
      ], rows: d.releases,
    }) : empty({ icon: 'package', title: 'No versions yet', message: 'Add one with the signing tool, then publish it here. Nothing is shown to candidates until it is published.' }),
    h('p', { class: 'small muted' }, 'New versions are registered with the release signing tool (scripts/sign-update-manifest.js) so the file’s fingerprint is signed. This page only publishes versions that already exist.')), { signal: ctx.signal });
  return host;
}

function blocklistTab(ctx) {
  const host = h('div', {});
  withLoading(host, () => api.get('/v1/admin/kiosk/blocklist', { signal: ctx.signal }), (d, { reload }) => h('div', { class: 'stack stack-4' },
    card({ title: d.version ? `Version ${d.version}` : 'Built-in list only', subtitle: d.version ? `Published ${ago(d.publishedAt)}${d.note ? ` · ${d.note}` : ''}` : 'No extra programs have been added yet.',
      body: d.entries.length ? table({ caption: 'Extra prohibited programs', pageSize: 15, columns: [
        { key: 'id', label: 'Name', render: (r) => h('strong', {}, r.id) }, { key: 'category', label: 'Kind' },
        { key: 'names', label: 'Program files', render: (r) => (r.names || []).join(', ') || '—', value: (r) => (r.names || []).join(' ') },
        { key: 'severity', label: 'Seriousness', render: (r) => chip(r.severity === 'critical' ? 'bad' : 'warn', r.severity), value: (r) => r.severity },
      ], rows: d.entries }) : h('p', { class: 'muted' }, 'The program already refuses the standard list (screen recorders, remote-control tools, virtual machines). Add anything specific to your exams here.'),
      actions: [button({ label: 'Add a program', icon: 'plus', variant: 'primary', onClick: () => addEntry(d, reload) })] }),
    (d.allowed || []).length ? card({ title: 'Allowed despite the standard list', body: h('div', { class: 'cluster cluster-2' }, d.allowed.map((a) => chip('info', a))) }) : null,
  ), { signal: ctx.signal });
  return host;
}

async function addEntry(current, reload) {
  const name = await promptDialog({ title: 'Add a prohibited program', label: 'Program file name, for example obs64.exe', hint: 'Matches the running program’s file name. Letters, digits, dots and dashes.', confirmLabel: 'Next', validate: (v) => (/^[\w. -]{2,80}$/.test(v) ? null : 'Use the file name only, up to 80 characters.') });
  if (!name) return;
  const note = await promptDialog({ title: 'Why is it being added?', label: 'A short note for the record', confirmLabel: 'Publish list', minLength: 5 });
  if (!note) return;
  const id = name.toLowerCase().replace(/\.exe$/, '').replace(/[^\w.-]+/g, '-').slice(0, 40);
  try {
    const keep = (current.entries || []).map((e) => ({ id: e.id, category: e.category, names: e.names, pathGlobs: e.pathGlobs, severity: e.severity }));
    const r = await api.post('/v1/admin/kiosk/blocklist', { entries: [...keep.filter((e) => e.id !== id), { id, category: 'automation', names: [name.trim()], severity: 'high' }], remove: current.removed || [], allow: current.allowed || [], note });
    ok(`Published version ${r.version}. Running programs pick it up within minutes.`); reload();
  } catch (e) { toastError(e); }
}

function examTab(ctx) {
  const host = h('div', {});
  let view;
  const picker = examPicker({ value: parseHash().query.exam || null, signal: ctx.signal, onChange: () => view?.reload() });
  view = withLoading(host, async () => {
    await picker.ready; const id = picker.value(); if (!id) return null;
    const [pin, pol] = await Promise.all([api.get(`/v1/admin/kiosk/exams/${encodeURIComponent(id)}/pin`, { signal: ctx.signal }), api.get(`/v1/admin/kiosk/exams/${encodeURIComponent(id)}/policy`, { signal: ctx.signal })]);
    return { id, pin, policy: pol.policy || {} };
  }, (d, { reload }) => (d ? examSettings(d, reload) : empty({ icon: 'calendar', title: 'Choose an exam' })), { signal: ctx.signal });
  return h('div', { class: 'stack stack-4' }, picker.el || picker, host);
}

function examSettings({ id, pin, policy }, reload) {
  const clip = policy.clipboard?.mode || 'block';
  const maxScreens = policy.displays?.max ?? 1;
  const offline = policy.telemetry?.maxOfflineMinutes ?? 15;
  const selClip = h('select', { class: 'select', id: 'kx-clip' }, [['block', 'Not allowed'], ['within_exam', 'Inside the exam only'], ['allow', 'Allowed']].map(([v, l]) => h('option', { value: v, selected: v === clip ? true : undefined }, l)));
  const selScreens = h('select', { class: 'select', id: 'kx-screens' }, [1, 2].map((n) => h('option', { value: n, selected: n === maxScreens ? true : undefined }, n === 1 ? 'One screen' : 'Up to two screens')));
  const inOffline = h('input', { class: 'input', id: 'kx-offline', type: 'number', min: 1, max: 60, value: offline });
  return h('div', { class: 'stack stack-4' },
    card({ title: 'Exit PIN', subtitle: pin.set ? `Set ${ago(pin.rotatedAt)}` : 'Not set yet', body: h('p', { class: 'muted' }, 'An invigilator can type this PIN on a candidate’s computer to let them leave. Six to ten digits. The PIN is never shown again after you set it.'),
      actions: [button({ label: pin.set ? 'Change PIN' : 'Set PIN', variant: 'primary', onClick: async () => {
        const v = await promptDialog({ title: 'Set the exit PIN', label: '6 to 10 digits', confirmLabel: 'Save PIN', validate: (x) => (/^\d{6,10}$/.test(x) ? null : 'Use 6 to 10 digits only.') });
        if (!v) return;
        try { await api.put(`/v1/admin/kiosk/exams/${encodeURIComponent(id)}/pin`, { pin: v }); ok('PIN saved.'); reload(); } catch (e) { toastError(e); }
      } })] }),
    card({ title: 'Rules for this exam', subtitle: 'Apply to candidates who start after you save. Sessions already started keep their rules.', body: h('div', { class: 'stack stack-3 kx-form' },
      h('div', { class: 'field' }, h('label', { class: 'label', for: 'kx-clip' }, 'Copy and paste'), selClip),
      h('div', { class: 'field' }, h('label', { class: 'label', for: 'kx-screens' }, 'Screens allowed'), selScreens),
      h('div', { class: 'field' }, h('label', { class: 'label', for: 'kx-offline' }, 'Minutes a candidate can work offline'), inOffline, h('p', { class: 'small muted' }, 'Answers are kept safely on the computer and sent when the connection returns.')),
      h('p', { class: 'small muted' }, 'The program cannot be switched to monitor-only here, and leaving without a code cannot be turned on.')),
    actions: [button({ label: 'Save rules', variant: 'primary', onClick: async () => {
      const next = { ...policy, clipboard: { ...(policy.clipboard || {}), mode: selClip.value }, displays: { ...(policy.displays || {}), max: Number(selScreens.value) }, telemetry: { ...(policy.telemetry || {}), maxOfflineMinutes: Math.min(60, Math.max(1, Number(inOffline.value) || 15)) } };
      try { await api.put(`/v1/admin/kiosk/exams/${encodeURIComponent(id)}/policy`, { policy: next }); ok('Rules saved for new candidates.'); reload(); } catch (e) { toastError(e); }
    } })] }));
}
