// MEASUR Proctoring frontend, Batch G1: the exam itself. Server-held clock, answers saved as you type, warnings shown as
// messages (never verdicts), requests for a pause, more time or help, camera preview, and a submit that says what it does.
import { h, route, api, navigate, fmt, poll, mount, sessionStore, explainError, store, drafts, debounce } from './g1-core.js';
import {
  card, chip, statusChip, button, banner, countdown, toast, toastError, modal, confirmDialog, icon, announce, errorState, loadingBlock, tabs, tooltip,
} from './g1-ui.js';
import { schemaForm } from './g1-schema.js';

const liveKey = (sid) => `g1.live.${sid}`;

async function loadLib() {
  return import('/client/proctor-client.js');
}

/** Starts the session on the server (or resumes from the token kept in this tab). Returns the live session object. */
async function openSession(sid) {
  const kept = sessionStore.get(liveKey(sid), null);
  const status = await api.get(`/v1/b8/me/sessions/${sid}/status`);
  if (status.state === 'admitted') {
    const s = await api.post(`/v1/sessions/${sid}/start`, { traits: { screen: `${screen.width}x${screen.height}` }, label: 'Browser' });
    sessionStore.set(liveKey(sid), s);
    return { session: s, status: { ...status, state: 'active', remainingMs: s.remainingMs } };
  }
  if (['active', 'paused', 'disconnected'].includes(status.state) && kept) return { session: kept, status };
  return { session: null, status };
}

// FE-CAN-020 the exam page
route('/candidate/session/:sid/exam', {
  title: 'Your exam', roles: ['candidate'], code: 'FE-CAN-020',
  sample: { path: '/candidate/session/$SESSION_ID/exam' },
  async render(ctx) {
    const sid = ctx.params.sid;
    let opened;
    try { opened = await openSession(sid); } catch (e) { return h('div', { class: 'stack' }, h('h1', { id: 'g1-page-title', tabindex: '-1' }, 'We could not open your exam'), errorState(e, { onRetry: () => ctx.refresh() })); }
    const { session, status } = opened;
    if (['submitted', 'closed', 'terminated'].includes(status.state)) { navigate(`/candidate/session/${sid}/done`, { replace: true }); return h('p', { role: 'status' }, 'Taking you to your receipt…'); }
    if (!session) return reconnectPage(sid, status, ctx);
    return examSurface(sid, session, status, ctx);
  },
});

// FE-CAN-021 reconnection: when this tab lost its live session, say exactly what is kept and what to do next
async function reconnectPage(sid, status, ctx) {
  const rc = await api.get(`/v1/b8/me/sessions/${sid}/reconnect`, { signal: ctx.signal }).catch(() => null);
  return h('div', { class: 'stack stack-5 max-form' },
    h('h1', { id: 'g1-page-title', tabindex: '-1' }, 'Your exam is running'),
    banner({ kind: 'info', title: 'This page lost its link to your exam', body: rc?.reassurance || 'Your answers are kept. Ask your invigilator to help you reconnect.' }),
    rc ? card({ title: 'Where things stand', body: h('dl', { class: 'kv' },
      h('dt', {}, 'Connected'), h('dd', {}, rc.connected ? 'Yes' : 'No'),
      h('dt', {}, 'Time left'), h('dd', { class: 'num' }, fmt.duration(rc.remainingMs)),
      h('dt', {}, 'Clock'), h('dd', {}, rc.clockRunning ? 'Running' : 'Stopped'),
      rc.timeNote ? [h('dt', {}, 'About your time'), h('dd', {}, rc.timeNote)] : null) }) : null,
    card({ title: 'Ask for help now', body: supportForm(sid) }));
}

function supportForm(sid, onDone) {
  return schemaForm('support_request', {
    submitLabel: 'Send to the invigilator',
    overrides: { kind: { label: 'What is the problem?' }, detail: { label: 'What happened' } },
    onSubmit: async (v) => { await api.post(`/v1/b8/me/sessions/${sid}/support`, v); toast('Sent. An invigilator will answer here.'); onDone?.(); },
  });
}

function pauseForm(sid, onDone) {
  return schemaForm('pause_request', {
    submitLabel: 'Ask for a pause',
    overrides: { kind: { label: 'Type of pause', optionLabels: { technical: 'Technical problem', accessibility: 'Accessibility need', welfare: 'Welfare or health' } }, reason: { label: 'Reason' } },
    hint: 'Your clock may keep running until an invigilator accepts. Accepted pauses stop it.',
    onSubmit: async (v) => { await api.post(`/v1/b8/me/sessions/${sid}/pause`, v); toast('Pause requested. Stay on this page.'); onDone?.(); },
  });
}

function requestDialog(sid, requestsHost) {
  const dlg = modal({ title: 'I have a problem', size: 'md', body: null, actions: [] });
  const done = () => { dlg.close(); requestsHost.reload?.(); };
  const body = tabs({ persist: null, label: 'Kinds of help', tabs: [
    { id: 'help', label: 'Ask for help', render: () => supportForm(sid, done) },
    { id: 'pause', label: 'Ask for a pause', render: () => pauseForm(sid, done) },
    { id: 'more', label: 'Ask for more time', render: () => extensionDialogBody(sid, done) },
  ] });
  dlg.body.replaceChildren(body);
  return dlg;
}

function extensionDialogBody(sid, done) {
  const host = h('div', {});
  import('./g1-forms.js').then(({ form }) => {
    const f = form({
      fields: [
        { name: 'minutes', label: 'Minutes you ask for', type: 'number', required: true, min: 1, max: 120, hint: 'A person decides. We cannot add time automatically.' },
        { name: 'reason', label: 'Why you need more time', type: 'textarea', required: true, minLength: 10, maxLength: 500 },
      ],
      submitLabel: 'Send request',
      onSubmit: async (v) => { await api.post(`/v1/b8/me/sessions/${sid}/extension`, { minutes: Number(v.minutes), reason: v.reason }); toast('Request sent to staff.'); done?.(); },
    });
    host.append(f.el);
  });
  return host;
}

// FE-CAN-022 the live exam surface: timer, connection, warnings, questions, requests, submit
async function examSurface(sid, session, status, ctx) {
  const lib = await loadLib();
  const client = new lib.ProctorClient({ apiBase: '', session });
  const buf = new lib.EventBuffer(client);
  const stoppers = [() => buf.stop()];
  ctx.onCleanup(() => stoppers.forEach((fn) => { try { fn(); } catch { /* already stopped */ } }));

  const deadline = Date.now() + (status.remainingMs ?? session.remainingMs ?? 0);
  const timer = countdown(deadline, {
    marks: [30 * 60e3, 10 * 60e3, 5 * 60e3, 60e3, 30e3],
    onMark: (ms) => announce(`${Math.round(ms / 60000) || Math.round(ms / 1000)} ${ms >= 60000 ? 'minutes' : 'seconds'} left`, ms <= 60000 ? 'assertive' : 'polite'),
    onDone: () => announce('Time is up. Your exam is being submitted.', 'assertive'),
  });
  stoppers.push(() => timer.stop());

  const connection = h('span', { class: 'chip chip-covered' }, icon('wifi', { size: 16 }), h('span', {}, 'Connected'));
  const saveState = h('span', { class: 'save-state', role: 'status' }, 'Your answers save as you type.');
  const warningsHost = h('div', { class: 'stack stack-3', 'aria-live': 'polite' });
  const pauseBanner = h('div', {});
  const requestsHost = { reload: () => loadRequests() };
  const requestList = h('div', { class: 'stack stack-2' });
  const monitor = h('div', { class: 'monitor-strip', role: 'status' }, icon('camera', { size: 18 }), h('span', { id: 'mon-text' }, 'Starting monitoring…'));
  const video = h('video', { class: 'cam-self', autoplay: true, muted: true, playsinline: true, 'aria-label': 'Your camera, as the invigilator sees it' });

  /* questions and autosave */
  const questions = (session.questions || []).map((q) => q.question_ref);
  const revisions = {};
  let answered = 0;
  const saveAnswer = async (ref, text) => {
    const rev = (revisions[ref] = (revisions[ref] || 0) + 1);
    saveState.textContent = 'Saving…';
    try {
      await client.request('PUT', '/v1/live/answers', { questionRef: ref, answer: { text }, revision: rev, idempotencyKey: `${ref}:${rev}` });
      saveState.textContent = `Saved at ${fmt.time(Date.now())}`;
    } catch (e) {
      saveState.textContent = e.code === 'deadline_passed' ? 'Time is up. Your exam has been submitted.' : 'Could not save yet. Keep working; it tries again when you type.';
    }
  };
  const questionNodes = questions.map((ref, i) => {
    const key = `exam.${sid}.${ref}`;
    const ta = h('textarea', { class: 'textarea', id: `ans-${ref}`, 'aria-describedby': `ans-help-${ref}`, value: drafts.load(key, '') });
    const debounced = debounce((text) => saveAnswer(ref, text), 700);
    ta.addEventListener('input', () => { drafts.save(key, ta.value); saveState.textContent = 'Saving…'; debounced(ta.value); });
    ta.addEventListener('blur', () => debounced.flush(ta.value));
    return h('section', { class: 'question', id: `q-${ref}` },
      h('p', { class: 'question-no' }, `Question ${i + 1} of ${questions.length}`),
      h('label', { class: 'field-label', for: `ans-${ref}` }, `Your answer to question ${ref}`),
      ta, h('p', { class: 'field-hint', id: `ans-help-${ref}` }, 'Write here. You can come back and change this until you submit.'));
  });
  const navigator = questions.length > 1 ? h('nav', { class: 'cluster', 'aria-label': 'Jump to a question' }, questions.map((ref, i) => h('a', { class: 'btn btn-secondary btn-sm', href: `#q-${ref}`, onClick: (ev) => { ev.preventDefault(); document.getElementById(`q-${ref}`)?.scrollIntoView({ behavior: 'smooth' }); } }, String(i + 1)))) : null;

  /* polling: authoritative status and warnings */
  const seen = new Set();
  const refreshStatus = async () => {
    const s = await api.get(`/v1/b8/me/sessions/${sid}/status`, { signal: ctx.signal, quiet: true });
    timer.setDeadline(Date.now() + s.remainingMs);
    connection.className = `chip chip-${s.connection === 'good' ? 'covered' : s.connection === 'poor' ? 'waiting' : 'missing'}`;
    connection.replaceChildren(icon(s.connection === 'good' ? 'wifi' : 'wifi-off', { size: 16 }), h('span', {}, s.connection === 'good' ? 'Connected' : s.connection === 'poor' ? 'Weak connection' : 'Connection lost'));
    mount(pauseBanner, s.state === 'paused' ? banner({ kind: 'info', title: 'Your exam is paused', body: s.message || 'Your clock is stopped. Wait for the invigilator to resume it.' }) : s.pauseRequested ? banner({ kind: 'info', title: 'Pause requested', body: 'An invigilator has been told. Keep this page open.' }) : null);
    if (['submitted', 'closed', 'terminated'].includes(s.state)) navigate(`/candidate/session/${sid}/done`, { replace: true });
  };
  const refreshWarnings = async () => {
    const w = await api.get(`/v1/b8/me/sessions/${sid}/warnings`, { signal: ctx.signal, quiet: true });
    for (const item of (w.items || []).filter((x) => !x.acknowledgedAt)) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      const el = banner({ kind: 'warn', title: 'A message from your invigilator', body: item.text || item.message, actions: [button({ label: 'I have read this', size: 'sm', onClick: async () => { await api.post(`/v1/b8/me/sessions/${sid}/warnings/${item.id}/acknowledge`); el.remove(); } })] });
      warningsHost.append(el);
      announce(item.text || item.message, 'assertive');
    }
  };
  async function loadRequests() {
    try {
      const r = await api.get(`/v1/b8/me/sessions/${sid}/requests`, { signal: ctx.signal, quiet: true });
      mount(requestList, (r.items || []).length ? (r.items || []).map((x) => h('div', { class: 'card card-pad' }, h('div', { class: 'cluster between' }, h('strong', {}, fmt.words(x.kind)), x.status === 'answered' ? chip('covered', 'Answered') : chip('waiting', 'Waiting')), h('p', { class: 'small muted' }, x.detail), x.answer ? h('p', { class: 'mt-2' }, h('strong', {}, 'Reply: '), x.answer) : null)) : h('p', { class: 'small muted' }, 'You have not asked for anything yet.'));
    } catch { /* shown next time */ }
  }
  poll(refreshStatus, 6000, { signal: ctx.signal });
  poll(refreshWarnings, 5000, { signal: ctx.signal });
  poll(loadRequests, 12000, { signal: ctx.signal });

  /* monitoring, started alongside so the exam is visible at once */
  startMonitoring(lib, client, buf, video, monitor, stoppers);

  /* submit */
  const submit = button({ label: 'Submit my exam', variant: 'primary', size: 'lg', icon: 'send', onClick: async () => {
    const empty = questions.filter((ref) => !document.getElementById(`ans-${ref}`)?.value.trim()).length;
    const ok = await confirmDialog({
      title: 'Submit your exam?',
      consequence: `You cannot change your answers after this. ${empty ? `${fmt.plural(empty, 'question')} ${empty === 1 ? 'has' : 'have'} no answer yet.` : 'Every question has an answer.'}`,
      confirmLabel: 'Submit and finish', cancelLabel: 'Keep working',
    });
    if (!ok) return;
    try {
      await buf.flush();
      const r = await client.post('/v1/live/submit', {});
      sessionStore.remove(liveKey(sid));
      stoppers.forEach((fn) => { try { fn(); } catch { /* done */ } });
      navigate(`/candidate/session/${sid}/done`, { query: { receipt: r.receiptCode } });
    } catch (e) { toastError(e); }
  } });

  return h('div', { class: 'stack stack-5' },
    h('header', { class: 'page-head' },
      h('div', {}, h('p', { class: 'eyebrow' }, 'Exam in progress'), h('h1', { id: 'g1-page-title', class: 'focus-target', tabindex: '-1' }, 'Your exam')),
      h('div', { class: 'stack stack-2', style: { alignItems: 'flex-end' } }, h('div', { class: 'cluster' }, h('span', { class: 'small muted' }, 'Time left'), timer), connection)),
    pauseBanner, warningsHost, monitor,
    h('div', { class: 'cluster between' }, saveState, navigator),
    h('div', { class: 'stack stack-5' }, questionNodes.length ? questionNodes : banner({ kind: 'info', title: 'Your questions are shown by your exam portal', body: 'Keep this page open. Answers you give in the portal are saved here too.' })),
    h('div', { class: 'cluster between' }, button({ label: 'I have a problem', icon: 'life-buoy', onClick: () => requestDialog(sid, requestsHost) }), submit),
    card({ title: 'Your requests', subtitle: 'Help, pauses and extra time you asked for', body: requestList }),
    video);
}

/** Camera preview, heartbeat, telemetry and snapshots as the exam policy allows. A refusal is shown, never hidden. */
async function startMonitoring(lib, client, buf, video, monitor, stoppers) {
  const text = monitor.querySelector('#mon-text');
  try {
    const policy = await client.get('/v1/live/policy').catch(() => ({}));
    const probe = await import('/client/proctor-probe.js');
    let stream = null;
    if (policy.webcam?.mode && policy.webcam.mode !== 'off') {
      stream = await probe.openCamera();
      video.srcObject = stream; await video.play().catch(() => {});
      stoppers.push(() => stream.getTracks().forEach((t) => t.stop()));
      stoppers.push(lib.startStreamReports(client, 'primary_cam', video));
      stoppers.push(lib.startSnapshots(client, video, { intervalSec: policy.webcam?.snapshotIntervalSec }));
    } else video.hidden = true;
    stoppers.push(await lib.startHeartbeat(client, {}));
    stoppers.push(lib.startTelemetry(buf));
    lib.syncClock(client).catch(() => {});
    text.textContent = stream ? 'Your camera is on, as described in the notice you agreed to.' : 'Monitoring is active. Your camera is not used for this exam.';
  } catch (e) {
    video.hidden = true;
    text.textContent = `We could not start the camera (${e.name || 'blocked'}). Allow it in the address bar, or press "I have a problem" and tell your invigilator.`;
    monitor.classList.add('monitor-problem');
    buf.push('technical_issue_reported', { area: 'camera', message: String(e.name || e.message) });
  }
}
