// MEASUR Proctoring frontend, Batch G1: candidate preparation. Notice, instructions, how you are monitored, arrangements,
// equipment and network check, identity, readiness and the waiting room. One page, six steps, one next action at a time.
import { h, route, api, navigate, fmt, poll, mount, statusLabel, explainError, uid, sleep } from './g1-core.js';
import {
  pageHead, card, chip, statusChip, button, banner, viewState, progress, kv, toast, toastError, icon, announce, stepper, field, form, errorState, loadingBlock,
} from './g1-ui.js';
import { schemaForm } from './g1-schema.js';

/** A collapsible step card: a heading with a status chip, open when it still needs doing. */
function stepCard({ no, title, done, summary, body, open }) {
  const el = h('details', { class: 'card step-card', open: open ?? !done, dataset: { done: done ? '1' : '0' } },
    h('summary', { class: 'card-head step-head' },
      h('div', { class: 'cluster' }, h('span', { class: 'step-no', 'aria-hidden': 'true' }, String(no)), h('h3', {}, title)),
      done ? chip('covered', 'Done') : chip('waiting', 'To do')),
    h('div', { class: 'card-body stack' }, summary ? h('p', { class: 'muted' }, summary) : null, body));
  return el;
}

// FE-CAN-010 the preparation hub for one exam session
route('/candidate/session/:sid', {
  title: 'Get ready', roles: ['candidate'], code: 'FE-CAN-010',
  sample: { path: '/candidate/session/$SESSION_ID' },
  render(ctx) {
    const sid = ctx.params.sid;
    const root = h('div', { class: 'stack stack-5' });
    const headHost = h('div', {});
    const stepsHost = h('div', { class: 'stack' });
    root.append(headHost, stepsHost);

    const loadAll = async () => {
      const [preflight, waiting] = await Promise.all([
        api.get(`/v1/b8/me/sessions/${sid}/preflight`, { signal: ctx.signal }),
        api.get(`/v1/b8/me/sessions/${sid}/waiting`, { signal: ctx.signal }),
      ]);
      return { preflight, waiting };
    };
    const view = viewState(stepsHost, loadAll, ({ preflight, waiting }, { reload }) => {
      if (['active', 'paused'].includes(waiting.state)) {
        setTimeout(() => navigate(`/candidate/session/${sid}/exam`, { replace: true }), 0);
      }
      const done = (id) => !!preflight.items.find((i) => i.id === id)?.done;
      const doneCount = preflight.items.filter((i) => i.done).length;
      mount(headHost, pageHead({
        eyebrow: waiting.exam || 'Your exam',
        title: preflight.ready ? 'You are ready' : 'Get ready',
        lede: preflight.ready ? 'Everything is in place. Confirm below and we will tell you when you can start.' : `${preflight.remaining} thing${preflight.remaining === 1 ? '' : 's'} left before you can start. Work through the steps in order.`,
      }), h('div', { class: 'stack stack-2' },
        progress({ value: doneCount, max: Math.max(1, preflight.items.length), label: `${doneCount} of ${preflight.items.length} steps done` }),
        h('p', { class: 'small muted' }, `${doneCount} of ${preflight.items.length} steps done`)));
      const steps = [
        stepCard({ no: 1, title: 'Read the notice and agree', done: done('notice'), body: noticeStep(sid, reload) }),
        stepCard({ no: 2, title: 'Read the instructions', done: done('instructions'), body: instructionsStep(sid, reload, ctx) }),
        stepCard({ no: 3, title: 'How this exam is monitored', done: true, open: false, body: disclosureStep(sid, ctx) }),
        stepCard({ no: 4, title: 'Your arrangements', done: true, open: false, body: arrangementsStep(sid, ctx) }),
        stepCard({ no: 5, title: 'Check your equipment and connection', done: done('req_preflight'), body: equipmentStep(sid, reload, ctx) }),
        stepCard({ no: 6, title: 'Identity', done: done('req_identity'), body: identityStep(sid, reload, ctx) }),
        stepCard({ no: 7, title: 'Confirm you are ready', done: preflight.ready && waiting.state !== 'waiting' ? false : false, open: preflight.ready, body: readyStep(sid, preflight, waiting, reload, ctx) }),
      ];
      return h('div', { class: 'stack' }, steps);
    }, { signal: ctx.signal, skeletonLines: 6 });
    return root;
  },
});

// FE-CAN-011 notice and consent: the exact text, its version, and one acknowledgement per statement
function noticeStep(sid, reload) {
  const host = h('div', {});
  viewState(host, () => api.get(`/v1/sessions/${sid}/notice`), (notice) => {
    const acks = (notice.requiredAcknowledgements || []).map((a) => ({ key: a, input: h('input', { type: 'checkbox', id: uid('ack') }) }));
    const accept = button({ label: 'I have read this and agree', variant: 'primary', icon: 'check', disabled: acks.length > 0, onClick: async () => {
      try {
        await api.post(`/v1/sessions/${sid}/consent`, { noticeHash: notice.hash, acknowledgements: notice.requiredAcknowledgements });
        toast('Thank you. Your agreement is recorded.');
        reload();
      } catch (e) { toastError(e); }
    } });
    const update = () => accept.setDisabled(!acks.every((a) => a.input.checked));
    acks.forEach((a) => a.input.addEventListener('change', update));
    return h('div', { class: 'stack' },
      h('h4', {}, notice.title),
      h('pre', { class: 'notice-text', tabindex: '0', 'aria-label': 'Notice text' }, notice.text),
      h('p', { class: 'small muted' }, `Version ${notice.version}. You can read this again at any time.`),
      acks.length ? h('div', { class: 'stack stack-2' }, h('p', { class: 'field-label' }, 'Tick each statement to agree'), ...acks.map((a) => h('label', { class: 'check check-card', for: a.input.id }, a.input, h('span', {}, fmt.words(a.key))))) : null,
      h('div', {}, accept));
  }, { skeletonLines: 4 });
  return host;
}

// FE-CAN-012 instructions
function instructionsStep(sid, reload, ctx) {
  const host = h('div', {});
  viewState(host, () => api.get(`/v1/b8/me/sessions/${sid}/instructions`, { signal: ctx.signal }), (d) => h('div', { class: 'stack' },
    h('ol', { class: 'stack stack-2 max-read' }, d.steps.map((s) => h('li', {}, s))),
    d.acknowledgedAt ? h('p', { class: 'small' }, chip('covered', `Read ${fmt.dateTime(d.acknowledgedAt)}`)) : h('div', {}, button({ label: 'I have read the instructions', variant: 'primary', icon: 'check', onClick: async () => {
      try { await api.post(`/v1/b8/me/sessions/${sid}/instructions/acknowledge`); reload(); } catch (e) { toastError(e); }
    } }))), { signal: ctx.signal });
  return host;
}

// FE-CAN-013 plain-language disclosure of what is collected, why, who sees it, for how long and what your rights are
function disclosureStep(sid, ctx) {
  const host = h('div', {});
  viewState(host, () => api.get(`/v1/b8/me/sessions/${sid}/disclosure`, { signal: ctx.signal }), (d) => h('div', { class: 'stack' },
    h('div', { class: 'grid grid-2' }, d.collected.map((c) => h('div', { class: 'card card-pad card-soft' }, h('strong', {}, c.what), h('p', { class: 'small mt-2' }, c.why)))),
    kv([['Who can see it', d.whoCanSee], ['Automated flagging', d.automated], ['How long it is kept', d.keptFor]]),
    h('div', {}, h('h4', {}, 'Your rights'), h('ul', { class: 'stack stack-2' }, (d.yourRights || []).map((r) => h('li', {}, r))))), { signal: ctx.signal });
  return host;
}

// FE-CAN-014 special arrangements recorded for this exam
function arrangementsStep(sid, ctx) {
  const host = h('div', {});
  viewState(host, () => api.get(`/v1/b8/me/sessions/${sid}/accommodation`, { signal: ctx.signal }), (d) => (d.none
    ? banner({ kind: 'info', title: 'No special arrangements recorded', body: d.message, actions: [h('a', { href: '#/candidate/accessibility' }, 'Ask for an arrangement')] })
    : h('ul', { class: 'stack stack-2' }, d.arrangements.map((a) => h('li', { class: 'card card-pad' }, typeof a === 'string' ? a : (a.text || fmt.words(a.kind || 'Arrangement')))))), { signal: ctx.signal });
  return host;
}

/* ───────────── equipment and network ───────────── */
async function measureNetwork(sid) {
  const rtts = [];
  for (let i = 0; i < 5; i += 1) {
    const t0 = performance.now();
    try { await fetch('/healthz', { cache: 'no-store' }); } catch { /* counted as a slow sample below */ }
    rtts.push(performance.now() - t0);
    await sleep(60);
  }
  rtts.sort((a, b) => a - b);
  const rttMs = Math.round(rtts[Math.floor(rtts.length / 2)]);
  const lossPct = Math.round((rtts.filter((r) => r > 2000).length / rtts.length) * 100);
  let downKbps = 0;
  try {
    const t0 = performance.now();
    const res = await fetch('/client/proctor-client.js', { cache: 'no-store' });
    const bytes = (await res.arrayBuffer()).byteLength;
    downKbps = Math.round((bytes * 8) / 1000 / Math.max(0.02, (performance.now() - t0) / 1000));
  } catch { downKbps = 0; }
  let upKbps = 0;
  try {
    const payload = JSON.stringify({ message: 'x'.repeat(24000) });
    const t0 = performance.now();
    await api.post('/v1/b8/ui/describe-error', JSON.parse(payload), { quiet: true, retry: 0 }).catch(() => {});
    upKbps = Math.round((payload.length * 8) / 1000 / Math.max(0.02, (performance.now() - t0) / 1000));
  } catch { upKbps = 0; }
  return { rttMs, downKbps, upKbps, lossPct };
}

// FE-CAN-015 equipment and network check: browser, camera, microphone, screen, connection, in plain words
function equipmentStep(sid, reload, ctx) {
  const results = h('div', { class: 'stack', 'aria-live': 'polite' });
  const preview = h('video', { autoplay: true, muted: true, playsinline: true, 'aria-label': 'Your camera preview. It stays on your device.', hidden: true });
  const frame = h('div', { class: 'cam-frame', hidden: true }, preview);
  let stream = null;
  const row = (state, label, detail) => h('li', { dataset: { state } }, icon(state === 'ok' ? 'check-circle' : state === 'bad' ? 'alert-circle' : 'clock', { size: 20 }), h('div', {}, h('strong', {}, label), detail ? h('div', { class: 'small muted' }, detail) : null));
  const run = button({ label: 'Run the check', variant: 'primary', icon: 'play', onClick: async () => {
    mount(results, loadingBlock('Checking your device and connection…'));
    const lines = [];
    let caps = {};
    let hasCamera = false;
    let hasMic = false;
    try {
      const probe = await import('/client/proctor-probe.js');
      caps = await probe.probeCapabilities();
      try {
        stream = await probe.openCamera();
        preview.srcObject = stream; preview.hidden = false; frame.hidden = false; hasCamera = true;
        hasMic = stream.getAudioTracks().length > 0;
        await preview.play().catch(() => {});
      } catch (e) { lines.push(row('bad', 'Camera', `The browser did not let us use it (${e.name || 'blocked'}). Allow the camera in the address bar and run the check again.`)); }
    } catch (e) { lines.push(row('bad', 'Browser check', 'We could not read your browser features. Reload and try again.')); }
    try {
      const eq = await api.post(`/v1/b8/me/sessions/${sid}/equipment`, { ...caps, hasCamera, hasMicrophone: hasMic, screenWidth: screen.width, screenHeight: screen.height, deviceMemory: navigator.deviceMemory || null, userAgent: navigator.userAgent });
      for (const item of eq.items || []) lines.push(row(item.ok ? 'ok' : (item.blocking ? 'bad' : 'wait'), fmt.words(item.id), item.message));
    } catch (e) { lines.push(row('bad', 'Equipment', explainError(e).message)); }
    try {
      const net = await measureNetwork(sid);
      const diag = await api.post(`/v1/b8/me/sessions/${sid}/network`, net);
      lines.push(row(diag.ok ? 'ok' : diag.grade === 'poor' ? 'bad' : 'wait', `Connection: ${diag.grade}`, `Round trip ${net.rttMs} ms, down ${fmt.number(net.downKbps)} kbps, up ${fmt.number(net.upKbps)} kbps`));
      for (const issue of diag.issues || []) lines.push(row('wait', fmt.words(issue.id), issue.message || issue.advice));
    } catch (e) { lines.push(row('wait', 'Connection', explainError(e).message)); }
    try {
      const pf = await api.post(`/v1/sessions/${sid}/preflight`, { capabilityReport: caps });
      lines.push(row(pf.canEnter ? 'ok' : 'bad', pf.canEnter ? 'Your device is ready for this exam' : 'Your device cannot start this exam yet', (pf.blocking || []).map((b) => b.message || b.id).join('. ')));
      if (pf.canEnter) setTimeout(reload, 1200);
    } catch (e) { lines.push(row('bad', 'Exam requirements', explainError(e).message)); }
    mount(results, h('ul', { class: 'checklist' }, lines));
    announce('Equipment check finished');
  } });
  ctx.onCleanup(() => stream?.getTracks().forEach((t) => t.stop()));
  const mic = micHelp(sid);
  return h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'This checks your browser, camera, microphone, screen and connection. The camera picture stays on your device.'), h('div', { class: 'cluster' }, run), frame, results, mic);
}

// FE-CAN-016 microphone level and camera help: guided fixes rather than a failure message
function micHelp(sid) {
  const out = h('div', { 'aria-live': 'polite' });
  const btn = button({ label: 'Test my microphone', icon: 'mic', onClick: async () => {
    try {
      const media = await navigator.mediaDevices.getUserMedia({ audio: true });
      const ctxAudio = new AudioContext();
      const analyser = ctxAudio.createAnalyser();
      ctxAudio.createMediaStreamSource(media).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const samples = [];
      mount(out, h('p', {}, 'Say a few words now…'));
      for (let i = 0; i < 20; i += 1) {
        analyser.getByteTimeDomainData(data);
        let peak = 0; for (const v of data) peak = Math.max(peak, Math.abs(v - 128) / 128);
        samples.push(Number(peak.toFixed(3)));
        await sleep(100);
      }
      media.getTracks().forEach((t) => t.stop()); ctxAudio.close();
      const verdict = await api.post(`/v1/b8/me/sessions/${sid}/help/microphone-level`, { samples });
      mount(out, banner({ kind: verdict.ok === false ? 'warn' : 'ok', title: verdict.verdict ? fmt.words(verdict.verdict) : 'Microphone checked', body: verdict.advice || verdict.message || 'We heard you clearly enough.' }));
    } catch (e) { mount(out, banner({ kind: 'warn', title: 'We could not hear a microphone', body: 'Allow the microphone in the address bar, then try again. If this exam does not use audio, you can skip this.' })); }
  } });
  return h('div', { class: 'stack stack-2' }, h('div', {}, btn), out);
}

/* ───────────── identity ───────────── */
// FE-CAN-017 identity: status, photo with ID card when required, retry and human help
function identityStep(sid, reload, ctx) {
  const host = h('div', {});
  viewState(host, () => Promise.all([api.get(`/v1/b8/me/sessions/${sid}/identity`, { signal: ctx.signal }), api.get(`/v1/sessions/${sid}/requirements`).catch(() => ({ items: [] }))]), ([id, req]) => {
    const reqItem = (req.items || []).find((i) => i.id === 'identity');
    const needsPhoto = reqItem && !reqItem.ok && id.state !== 'passed';
    return h('div', { class: 'stack' },
      h('div', { class: 'cluster' }, statusChip('identity', id.state), id.attempts ? h('span', { class: 'small muted' }, `${fmt.plural(id.attempts, 'attempt')}, ${id.failures} not accepted`) : null),
      needsPhoto ? photoCapture(sid, reload) : null,
      id.state !== 'passed' && id.options?.length ? h('ul', { class: 'stack stack-2' }, id.options.map((o) => h('li', { class: 'card card-pad' }, typeof o === 'string' ? o : (o.text || fmt.words(o.id))))) : null,
      id.state === 'failed' || id.state === 'rejected' ? h('div', { class: 'cluster' }, button({ label: 'Try again', icon: 'refresh', onClick: async () => { try { await api.post(`/v1/b8/me/sessions/${sid}/identity/retry`); reload(); } catch (e) { toastError(e); } } })) : null,
      id.state !== 'passed' ? card({ title: 'I need help with identity', class: 'card-soft', body: identityHelp(sid) }) : null);
  }, { signal: ctx.signal });
  return host;
}

function photoCapture(sid, reload) {
  const video = h('video', { autoplay: true, muted: true, playsinline: true, 'aria-label': 'Camera preview for your identity photo' });
  const msg = h('p', { role: 'status' }, 'Hold your student ID next to your face so both are clear, then take the photo. Only the invigilators for this exam see it.');
  let stream = null;
  const take = button({ label: 'Take identity photo', variant: 'primary', icon: 'camera', disabled: true, onClick: async () => {
    try {
      mount(msg, 'Sending your photo…');
      const canvas = document.createElement('canvas');
      canvas.width = Math.min(video.videoWidth || 640, 960);
      canvas.height = Math.round(canvas.width * (video.videoHeight || 480) / (video.videoWidth || 640));
      canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const ev = await api.post(`/v1/sessions/${sid}/evidence`, { kind: 'identity_image', source: 'browser_camera', mime: 'image/jpeg', expectedBytes: bytes.length, capturedAt: new Date().toISOString() });
      await api.putRaw(`/v1/sessions/${sid}/evidence/${ev.id}?offset=0`, bytes);
      await api.post(`/v1/sessions/${sid}/evidence/${ev.id}/seal`, {});
      await api.post(`/v1/sessions/${sid}/identity/photo`, { evidenceId: ev.id });
      stream?.getTracks().forEach((t) => t.stop());
      mount(msg, 'Photo sent. An invigilator will check it. Keep this page open; we update it for you.');
      announce('Identity photo sent');
      setTimeout(reload, 4000);
    } catch (e) { mount(msg, explainError(e).message); toastError(e); }
  } });
  const start = button({ label: 'Turn on camera', icon: 'video', onClick: async () => {
    try {
      const probe = await import('/client/proctor-probe.js');
      stream = await probe.openCamera();
      video.srcObject = stream; await video.play().catch(() => {});
      take.setDisabled(false);
    } catch (e) { mount(msg, 'The camera is blocked. Allow it in the address bar, then press Turn on camera again.'); }
  } });
  return h('div', { class: 'stack' }, h('div', { class: 'cam-frame' }, video), msg, h('div', { class: 'cluster' }, start, take));
}

function identityHelp(sid) {
  return schemaForm('identity_help', {
    submitLabel: 'Ask for help',
    overrides: { kind: { label: 'What is the problem?' }, detail: { label: 'Tell us a little more', required: false } },
    onSubmit: async (v) => { await api.post(`/v1/b8/me/sessions/${sid}/identity/help`, v); toast('Your request is with the invigilator.'); },
  });
}

/* ───────────── ready and waiting room ───────────── */
// FE-CAN-018 readiness confirmation and waiting room with honest status
function readyStep(sid, preflight, waiting, reload, ctx) {
  if (!preflight.ready) {
    const todo = preflight.items.filter((i) => !i.done).map((i) => i.label);
    return banner({ kind: 'warn', title: `We can't confirm yet. ${todo.length} thing${todo.length === 1 ? ' is' : 's are'} left`, body: h('ul', {}, todo.map((t) => h('li', {}, fmt.words(t)))) });
  }
  const status = h('div', { class: 'stack', 'aria-live': 'polite' });
  const paint = (w) => mount(status,
    h('div', { class: 'cluster' }, statusChip('session', w.state), w.candidatesAhead ? h('span', { class: 'muted' }, `${fmt.plural(w.candidatesAhead, 'candidate')} ahead of you`) : null),
    h('p', {}, w.message || ''),
    w.opensInMin ? h('p', { class: 'num' }, `The exam opens in ${fmt.plural(w.opensInMin, 'minute')}.`) : null,
    w.canStart ? button({ label: 'Start your exam', variant: 'primary', size: 'lg', iconRight: 'arrow-right', onClick: () => navigate(`/candidate/session/${sid}/exam`) }) : null);
  paint(waiting);
  const confirmBtn = button({ label: 'I am ready', variant: 'primary', size: 'lg', icon: 'check', onClick: async () => {
    try { await api.post(`/v1/b8/me/sessions/${sid}/ready`); toast('Thank you. We will tell you when you can start.'); reload(); } catch (e) { toastError(e); }
  } });
  poll(async () => paint(await api.get(`/v1/b8/me/sessions/${sid}/waiting`, { signal: ctx.signal })), 8000, { signal: ctx.signal, immediate: false });
  return h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Your time does not start until you press Start. When you are in the waiting room, keep this page open.'), h('div', {}, confirmBtn), status);
}
