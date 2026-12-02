// Candidate page (PRO-WAIT, SEC-011/024, CAM-001/004, AUD-001, SCR-001, 2CAM-005, ACC-002/004, SES-006/012): entry → notice → equipment check → exam → receipt.
import { $, h, announce, status, getToken, makeApi, mmss, spoken, shell, errorBox, withLoading } from './common.js';
import { ProctorClient, EventBuffer, startTelemetry, startHeartbeat, startStreamReports, startSnapshots, startCameraAnalysis, startMicAnalysis, startScreen, syncClock } from '/client/proctor-client.js';
import { probeCapabilities, openCamera, webcamPreflight } from '/client/proctor-probe.js';
import { startLockdown } from '/client/lockdown-client.js';
import { MediaPublisher } from '/client/media-publisher.js';
import { qrSvg } from '/client/qr.js';

shell('Examination');
const main = $('#main'); const examId = new URLSearchParams(location.search).get('exam'); const locale = new URLSearchParams(location.search).get('lang') || 'en';
const token = getToken(); const api = token ? makeApi(token) : null; const stoppers = [];
const show = (...nodes) => { main.replaceChildren(...nodes); main.focus(); };

async function begin() {
  if (!api || !examId) return show(h('div', { class: 'banner warn', role: 'alert' }, 'Open this page from your MEASUR portal exam page (it adds your sign-in and the examination).'));
  show(h('h2', {}, 'Before you start'), h('p', {}, 'You will read how this examination is monitored, check your equipment, and then begin. Your time starts when you press “Start examination”.'),
    h('button', { id: 'enter', onclick: enter }, 'Enter examination'));
}
async function enter() {
  return withLoading(main, () => enter2());
}
async function enter2() {
  try {
    const r = await api.post(`/v1/exams/${encodeURIComponent(examId)}/enter`); const sid = r.sessionId;
    const notice = await api.get(`/v1/sessions/${sid}/notice?locale=${locale}`);
    const boxes = (notice.requiredAcknowledgements || []).map((a, i) => h('label', {}, h('input', { type: 'checkbox', id: `ack-${i}`, 'data-ack': a }), ' ', String(a).replace(/_/g, ' ')));
    const accept = h('button', { id: 'accept', disabled: true, onclick: () => consent(sid, notice) }, 'I have read this and agree');
    const upd = () => { accept.disabled = !boxes.every((b) => b.querySelector('input').checked); };
    boxes.forEach((b) => b.addEventListener('change', upd)); if (!boxes.length) accept.disabled = false;
    show(h('h2', {}, notice.title), h('pre', { id: 'notice-text', class: 'wrap' }, notice.text), h('p', {}, `Version ${notice.version}`), ...boxes.map((b) => h('div', {}, b)), accept);
  } catch (e) { show(errorBox(e)); }
}
async function consent(sid, notice) {
  try { await api.post(`/v1/sessions/${sid}/consent`, { noticeHash: notice.hash, acknowledgements: notice.requiredAcknowledgements }); preflight(sid); } catch (e) { show(errorBox(e)); }
}
async function preflight(sid) {
  const video = h('video', { id: 'preview', autoplay: true, muted: true, playsinline: true, 'aria-label': 'Your camera preview', width: 320 }); const out = h('div', { id: 'preflight-result', role: 'status' }, 'Checking your equipment…');
  show(h('h2', {}, 'Equipment check'), h('p', {}, 'Allow the camera if your browser asks. This preview stays on your device.'), video, out);
  let cam = null, stream = null;
  try { cam = await webcamPreflight(); stream = await openCamera(); video.srcObject = stream; } catch { /* the result below explains */ }
  const caps = await probeCapabilities(); let pf;
  try { pf = await api.post(`/v1/sessions/${sid}/preflight`, { capabilityReport: caps }); } catch (e) { return out.replaceChildren(errorBox(e)); }
  stream?.getTracks().forEach((t) => t.stop());
  const lines = [pf.canEnter ? status('Your device is ready.', 'ok') : status('Your device cannot start this examination yet.', 'bad'), ...(pf.blocking || []).map((b) => h('p', {}, status(String(b.message || b.reason || b), 'bad'))), ...(pf.limitations || []).map((b) => h('p', {}, status(String(b.message || b.reason || b), 'warn')))];
  out.replaceChildren(...lines);
  if (pf.canEnter) { const ok = await identityStep(sid); if (ok) main.append(h('button', { id: 'start', onclick: () => start(sid, cam, caps) }, 'Start examination')); }
}

/** Identity (PRO-ID-002/003): when the policy asks for a reviewed photo, the candidate holds up their student ID beside their face; a human reviewer decides. */
async function identityStep(sid) {
  const first = (await api.get(`/v1/sessions/${sid}/requirements`)).items.find((i) => i.id === 'identity'); if (!first || first.ok) return true;
  const box = h('div', { id: 'identity', class: 'card' }); main.append(box);
  const video = h('video', { id: 'id-video', autoplay: true, muted: true, playsinline: true, width: 320, 'aria-label': 'Camera preview for your identity photo' }); const msg = h('p', { id: 'id-status', role: 'status' });
  let stream; try { stream = await openCamera(); video.srcObject = stream; await video.play().catch(() => {}); } catch (e) { box.replaceChildren(errorBox(e)); return false; }
  const take = h('button', { id: 'id-take', onclick: async () => {
    take.disabled = true; msg.textContent = 'Sending your photo…';
    try {
      const c = document.createElement('canvas'); c.width = Math.min(video.videoWidth || 640, 960); c.height = Math.round(c.width * (video.videoHeight || 480) / (video.videoWidth || 640)); c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      const bytes = new Uint8Array(await (await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85))).arrayBuffer());
      const ev = await api.post(`/v1/sessions/${sid}/evidence`, { kind: 'identity_image', source: 'browser_camera', mime: 'image/jpeg', expectedBytes: bytes.length, capturedAt: new Date().toISOString() });
      await api.putRaw(`/v1/sessions/${sid}/evidence/${ev.id}?offset=0`, bytes); await api.post(`/v1/sessions/${sid}/evidence/${ev.id}/seal`, {}); await api.post(`/v1/sessions/${sid}/identity/photo`, { evidenceId: ev.id });
      stream.getTracks().forEach((t) => t.stop()); msg.textContent = 'Photo sent. Waiting for an invigilator to check it. Keep this page open.'; announce(msg.textContent);
    } catch (e) { msg.replaceChildren(errorBox(e)); take.disabled = false; }
  } }, 'Take identity photo');
  box.replaceChildren(h('h2', {}, 'Identity check'), h('p', {}, 'Hold your student ID card next to your face so both are clear, then take the photo. It is seen only by the invigilators for this examination.'), video, h('p', {}, take), msg);
  return new Promise((resolve) => { const t = setInterval(async () => { try { const i = (await api.get(`/v1/sessions/${sid}/requirements`)).items.find((x) => x.id === 'identity'); if (i?.ok) { clearInterval(t); box.replaceChildren(status('Your identity was confirmed.', 'ok')); announce('Your identity was confirmed.'); resolve(true); } } catch { /* keep waiting */ } }, 2500); });
}

async function start(sid, camReport, caps) {
  let s; try { s = await api.post(`/v1/sessions/${sid}/start`, { traits: { screen: `${screen.width}x${screen.height}` }, label: 'Browser' }); } catch (e) { return show(errorBox(e)); }
  const client = new ProctorClient({ apiBase: '', session: s }); const buf = new EventBuffer(client); stoppers.push(() => buf.stop());
  const policy = await client.get('/v1/live/policy').catch(() => ({})); window.__proctor = { client, buf, policy };
  // layout first, so the candidate sees the exam immediately; monitoring starts alongside
  const clock = $('#clock'); const timerText = h('div', { id: 'timer-text', class: 'timer' }); const alerts = h('div', { id: 'alerts', 'aria-label': 'Messages from your invigilator' });
  const monitor = h('div', { id: 'monitor', class: 'card' }, h('strong', {}, 'Monitoring'), ' ', h('span', { id: 'mon-state' }, 'starting'));
  const video = h('video', { id: 'self-view', autoplay: true, muted: true, playsinline: true, width: 160, 'aria-label': 'Your camera' });
  const qs = h('div', { id: 'questions' }); const saved = h('span', { id: 'save-state', role: 'status' }, '');
  show(h('div', { class: 'card' }, h('strong', {}, 'Time remaining: '), timerText), alerts, monitor, video, qs, h('div', { id: 'pairing' }), h('p', {}, saved), h('button', { id: 'submit', onclick: () => submit(client, buf) }, 'Submit examination'));
  runTimer(client, s, timerText, clock); runWarnings(client, alerts); runQuestions(client, s, qs, saved);
  const mon = (t) => { const e = $('#mon-state'); if (e) e.textContent = t; };
  try {
    const stream = await openCamera(); video.srcObject = stream; await video.play().catch(() => {}); stoppers.push(() => stream.getTracks().forEach((t) => t.stop()));
    if (camReport) await client.post('/v1/live/camera-check', camReport).catch(() => {});
    stoppers.push(startStreamReports(client, 'primary_cam', video));
    const hb = await startHeartbeat(client, { onPlan: (p) => (window.__plan = p) }); stoppers.push(hb);
    stoppers.push(startTelemetry(buf));
    stoppers.push(startSnapshots(client, video, { intervalSec: policy.webcam?.snapshotIntervalSec }));
    stoppers.push(await startCameraAnalysis(client, video, policy.sampling));
    if (policy.microphone?.mode && policy.microphone.mode !== 'off') stoppers.push(await startMicAnalysis(client).catch(() => () => {}));
    if (policy.screen?.mode && policy.screen.mode !== 'off') { const sc = await startScreen(client, buf, { record: !!policy.screen.recording }).catch((e) => { buf.push('technical_issue_reported', { area: 'screen_share', message: e.name }); return null; }); if (sc) stoppers.push(sc.stop); }
    stoppers.push(startLockdown(client, policy, { onBlocked: (w) => announce(`${w}. This action is not allowed in this examination.`, 'polite') })); window.__proctor.lockdownReady = true;
    const pub = new MediaPublisher(client, 'primary_cam', stream); pub.start().then(() => stoppers.push(() => pub.stop())).catch(() => {}); // live viewing is opt-in by policy; refusal is normal
    syncClock(client).catch(() => {});
    mon('active — your camera is being monitored as described in the notice');
  } catch (e) { mon(`problem: ${e.name || e.message}. Tell your invigilator.`); buf.push('technical_issue_reported', { area: 'camera', message: String(e.name || e.message) }); }
  if (policy.secondaryCamera?.mode && policy.secondaryCamera.mode !== 'off') secondary(client);
}

async function secondary(client) {
  const box = $('#pairing'); const btn = h('button', { id: 'pair-phone', class: 'secondary', onclick: async () => {
    const p = await client.get('/v1/live/pairing/qr'); const url = p.url;
    box.replaceChildren(h('h2', {}, 'Second camera'), h('p', {}, 'Scan this code with your phone camera, then follow the steps on the phone.'), h('div', { id: 'qr', innerHTML: '' }), h('p', {}, 'Or open: ', h('code', { id: 'pair-url' }, url)), h('p', {}, `The code works once and expires in ${Math.round(p.expiresInSec / 60)} minutes.`));
    $('#qr').innerHTML = qrSvg(url, { scale: 5, label: 'QR code that pairs your phone as the second camera' }); // markup is generated by our own encoder from a URL we issued // xss-reviewed: qrSvg() is the local encoder: it emits only fixed <rect> elements from module bits
    const g = await client.get(`/v1/live/placement-guide?locale=${locale === 'sw' ? 'sw' : 'en'}`).catch(() => null);
    if (g && !g.disabled) box.append(h('h3', {}, 'Where to put the phone'), h('p', { id: 'placement-text' }, g.guide), h('p', {}, 'The camera may only show: ', g.approvedArea || 'your desk area'), h('div', { id: 'placement-diagram', innerHTML: '' })), $('#placement-diagram').innerHTML = g.diagramSvg; // server-generated, text escaped there // xss-reviewed: diagramSvg is a fixed server-side guide drawing; no user text in it
    const confirmBox = h('div', { id: 'ownership', role: 'status' }); box.append(confirmBox);
    const poll = setInterval(async () => { try { const st = await client.get('/v1/live/secondary-camera');
      if (st.device && !st.ownershipConfirmed && !confirmBox.firstChild) confirmBox.append(h('p', {}, `A phone called “${st.device.label}” has connected. Is it yours?`), h('button', { id: 'confirm-phone', onclick: async () => { await client.post('/v1/live/companion/confirm', { deviceId: st.device.id, statement: 'this_is_my_device' }); confirmBox.replaceChildren(status('Thank you: you confirmed this is your own phone.', 'ok')); announce('Phone confirmed.'); } }, 'Yes, this is my phone'));
      if (st.ownershipConfirmed) { clearInterval(poll); } } catch { /* retry */ } }, 3000); stoppers.push(() => clearInterval(poll));
  } }, 'Pair a phone as second camera'); box.replaceChildren(btn);
}

function runTimer(client, s, el, clock) {
  const deadline = s.deadlineAt - s.serverTime + performance.now() + 0; const marks = [30 * 60e3, 10 * 60e3, 5 * 60e3, 60e3, 30e3]; const said = new Set();
  const tick = () => { const left = deadline - performance.now(); el.textContent = mmss(left); clock.textContent = mmss(left);
    for (const m of marks) if (left <= m && !said.has(m)) { said.add(m); announce(spoken(m), m <= 60e3 ? 'assertive' : 'polite'); } };
  tick(); const t = setInterval(tick, 1000); stoppers.push(() => clearInterval(t));
  const sync = setInterval(async () => { try { const r = await client.get('/v1/live/timer'); if (r.state && r.state !== 'active') { announce(`Your examination is ${r.state}.`, 'assertive'); } } catch { /* offline: local clock continues */ } }, 15000); stoppers.push(() => clearInterval(sync));
}
function runWarnings(client, box) {
  const seen = new Set();
  const t = setInterval(async () => { try { const { warnings } = await client.get('/v1/live/warnings');
    for (const w of warnings) { if (seen.has(w.id)) continue; seen.add(w.id);
      const el = h('div', { class: 'banner warn', role: w.ariaLive === 'assertive' ? 'alert' : 'status', 'data-testid': 'warning' }, w.text, ' ', h('button', { class: 'secondary', onclick: async () => { await client.post(`/v1/live/warnings/${w.id}/ack`, {}); el.remove(); } }, 'I understand'));
      box.append(el); announce(w.text, w.ariaLive === 'assertive' ? 'assertive' : 'polite'); } } catch { /* retry */ } }, 4000); stoppers.push(() => clearInterval(t));
}
function runQuestions(client, s, box, saved) {
  const rev = {}; const timers = {}; const refs = (s.questions || []).map((q) => q.question_ref);
  const contentUrl = null; void contentUrl; // when the portal renders question content itself, embed it here in an <iframe> and keep this autosave for the answers it posts back
  if (!refs.length) box.append(h('p', {}, 'The questions are shown by your examination portal in this window.'));
  for (const ref of refs) {
    const ta = h('textarea', { id: `ans-${ref}`, 'aria-label': `Answer for question ${ref}` }); rev[ref] = 0;
    ta.addEventListener('input', () => { clearTimeout(timers[ref]); saved.textContent = 'Saving…'; timers[ref] = setTimeout(async () => {
      try { const r = ++rev[ref]; await client.request('PUT', '/v1/live/answers', { questionRef: ref, answer: { text: ta.value }, revision: r, idempotencyKey: `${ref}:${r}` }); saved.textContent = `Saved at ${new Date().toLocaleTimeString()}`; }
      catch (e) { saved.textContent = e.code === 'deadline_passed' ? 'Time is up: your examination was submitted.' : 'Could not save yet; keep working, it will retry when you type again.'; } }, 700); });
    box.append(h('div', { class: 'card' }, h('label', { for: `ans-${ref}` }, h('strong', {}, `Question ${ref}`)), ta));
  }
}
async function submit(client, buf) {
  if (!confirm('Submit your examination now? You cannot change your answers afterwards.')) return;
  try { await buf.flush(); const r = await client.post('/v1/live/submit', {}); stoppers.forEach((f) => { try { f(); } catch { /* already stopped */ } });
    show(h('h2', {}, 'Examination submitted'), h('p', {}, 'Your receipt code is ', h('strong', { id: 'receipt' }, r.receiptCode), '. Keep it as proof of submission.')); announce('Examination submitted.', 'assertive');
  } catch (e) { main.prepend(errorBox(e)); }
}
begin();
