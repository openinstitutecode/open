// Batch G2: the exam workspace. FE-CAN-125 to 130 live here: the question navigator, flagging, autosave with an offline queue,
// the timer with spoken announcements, and the extra-time display. The help panels (FE-CAN-131 to 141) are built by g2-exam-help.js.
import {
  h,
  route,
  api,
  navigate,
  fmt,
  poll,
  mount,
  sessionStore,
  explainError,
  store,
  drafts,
  debounce,
  parseHash,
} from './g1-core.js';
import { icon } from './g1-icons.js';
import {
  button,
  banner,
  chip,
  toast,
  toastError,
  announce,
  errorState,
  countdown,
} from './g1-ui.js';
import {
  sessionApi,
  pathTo,
  createAnswerQueue,
  endTimeText,
  minutesWords,
  clockText,
  candidatePrefs,
  loadCandidatePrefs,
  withLoading,
} from './g2-kit.js';
import { createHelpDock } from './g2-exam-help.js';

const ME = (sid) => sessionApi(sid);
const B8 = (sid) => `/v1/b8/me/sessions/${sid}`;
const liveKey = (sid) => `g1.live.${sid}`;
const loadLib = () => import('/client/proctor-client.js');
const ENDED = ['submitted', 'closed', 'terminated'];

/**
 * Monitoring (camera, heartbeat, telemetry) belongs to the exam, not to one page. It keeps running while the candidate moves between the
 * exam, the review page and the request list, and stops as soon as they leave that group of pages.
 */
const hubs = new Map();
const KEEP = ['exam', 'review', 'requests', 'help', 'emergency'];
export const getHub = (sid) => hubs.get(sid) || null;
function guardHub(hub) {
  const check = () => {
    const m = location.hash.match(/^#\/candidate\/session\/([^/?]+)\/([^/?]+)/);
    if (!m || m[1] !== hub.sid || !KEEP.includes(m[2])) hub.stop();
  };
  window.addEventListener('hashchange', check);
  hub.stoppers.push(() => window.removeEventListener('hashchange', check));
}

/** Starts the session on the server, or picks up the one this tab already has. */
async function openSession(sid) {
  const kept = sessionStore.get(liveKey(sid), null);
  const status = await api.get(`${B8(sid)}/status`);
  if (status.state === 'admitted') {
    const s = await api.post(`/v1/sessions/${sid}/start`, {
      traits: { screen: `${screen.width}x${screen.height}` },
      label: 'Browser',
    });
    sessionStore.set(liveKey(sid), s);
    return { session: s, status: { ...status, state: 'active', remainingMs: s.remainingMs } };
  }
  if (['active', 'paused', 'disconnected'].includes(status.state) && kept)
    return { session: kept, status };
  return { session: null, status };
}

route('/candidate/session/:sid/exam', {
  title: 'Your exam',
  roles: ['candidate'],
  code: 'FE-CAN-125',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/exam' },
  async render(ctx) {
    const sid = ctx.params.sid;
    let opened;
    try {
      opened = await openSession(sid);
    } catch (e) {
      return h(
        'div',
        { class: 'stack' },
        h('h1', { id: 'g1-page-title', tabindex: '-1' }, 'We could not open your exam'),
        errorState(e, { onRetry: () => ctx.refresh() }),
      );
    }
    const { session, status } = opened;
    if (ENDED.includes(status.state)) {
      navigate(pathTo(sid, 'done'), { replace: true });
      return h('p', { role: 'status' }, 'Taking you to your receipt…');
    }
    if (!session) {
      navigate(pathTo(sid, 'reconnect'), { replace: true });
      return h('p', { role: 'status' }, 'Reconnecting…');
    }
    await loadCandidatePrefs({ signal: ctx.signal });
    return examWorkspace(sid, session, status, ctx);
  },
});

/* ───────────── the workspace ───────────── */
async function examWorkspace(sid, session, status, ctx) {
  const lib = await loadLib();
  let hub = hubs.get(sid);
  if (!hub) {
    const client0 = new lib.ProctorClient({ apiBase: '', session });
    const buf0 = new lib.EventBuffer(client0);
    hub = {
      sid,
      client: client0,
      buf: buf0,
      lib,
      stream: null,
      monitoring: false,
      stoppers: [() => buf0.stop()],
      stop() {
        for (const fn of this.stoppers.splice(0)) {
          try {
            fn();
          } catch {
            /* already stopped */
          }
        }
        hubs.delete(sid);
      },
    };
    hubs.set(sid, hub);
    guardHub(hub);
  }
  const { client, buf } = hub;
  const stoppers = []; // page-level: the queue, the timer and listeners that belong to this page only
  ctx.onCleanup(() =>
    stoppers.forEach((fn) => {
      try {
        fn();
      } catch {
        /* already stopped */
      }
    }),
  );

  const refs = (session.questions || []).map((q) => q.question_ref);
  const wanted = parseHash().query.q;
  const view = {
    current: refs.includes(wanted) ? wanted : refs[0] || null,
    filter: 'all',
    nav: null,
    time: null,
    visited: new Set(),
    skipped: new Set(),
    paused: status.state === 'paused',
  };

  /* ---------- autosave and the offline queue (FE-CAN-127, 128) ---------- */
  const queue = createAnswerQueue(sid, async (item) => {
    await client.request('PUT', '/v1/live/answers', {
      questionRef: item.ref,
      answer: { text: item.text },
      revision: item.rev,
      idempotencyKey: item.key,
    });
  });
  stoppers.push(() => queue.stop());
  const saveHost = h('div', { class: 'save-panel', role: 'status', 'aria-live': 'polite' });
  const offlineHost = h('div', {});
  let lastAnnounced = '';
  let hadPending = false;
  queue.on((q) => {
    if (hadPending && q.pending === 0 && !q.sending) {
      hadPending = false;
      loadNavSoon();
    }
    if (q.pending > 0) hadPending = true;
    let line;
    let tone = 'ok';
    if (q.pending === 0)
      line = q.lastSavedAt
        ? `All saved at ${fmt.time(q.lastSavedAt)}`
        : 'Your answers save as you type.';
    else if (!q.online) {
      line = `Offline. ${q.pending} ${q.pending === 1 ? 'answer is' : 'answers are'} kept on this computer and will be sent when you are back.`;
      tone = 'warn';
    } else if (q.sending) {
      line = 'Saving…';
      tone = 'info';
    } else if (q.lastError) {
      line = `Could not save ${q.pending} ${q.pending === 1 ? 'answer' : 'answers'} yet. Trying again.`;
      tone = 'warn';
    } else line = `${q.pending} waiting to save`;
    mount(
      saveHost,
      h(
        'span',
        { class: `save-state save-${tone}` },
        icon(tone === 'ok' ? 'check-circle' : tone === 'warn' ? 'wifi-off' : 'refresh', {
          size: 16,
        }),
        ' ',
        line,
      ),
      q.pending && q.lastError
        ? button({ label: 'Try now', size: 'sm', onClick: () => queue.retryNow() })
        : null,
    );
    mount(
      offlineHost,
      !q.online
        ? banner({
            kind: 'warn',
            title: 'You are offline',
            body: 'Keep working. Nothing you type is lost. Your clock keeps running.',
            live: false,
          })
        : null,
    );
    if (line !== lastAnnounced && (q.pending === 0 || !q.online)) {
      lastAnnounced = line;
      if (!q.online) announce(line);
    }
  });
  const onlineHandler = () => store.set('online', navigator.onLine);
  window.addEventListener('online', onlineHandler);
  window.addEventListener('offline', onlineHandler);
  stoppers.push(() => {
    window.removeEventListener('online', onlineHandler);
    window.removeEventListener('offline', onlineHandler);
  });

  /* ---------- timer with announcements (FE-CAN-129) and extra time (FE-CAN-130) ---------- */
  const deadline = Date.now() + (status.remainingMs ?? session.remainingMs ?? 0);
  const timerHost = h('div', { class: 'time-panel' });
  const timer = countdown(deadline, {
    marks: [30 * 60e3, 15 * 60e3, 10 * 60e3, 5 * 60e3, 2 * 60e3, 60e3, 30e3],
    onMark: (ms) => {
      const mins = Math.round(ms / 60000);
      announce(
        ms >= 60000
          ? `${mins} ${mins === 1 ? 'minute' : 'minutes'} left`
          : `${Math.round(ms / 1000)} seconds left`,
        ms <= 120000 ? 'assertive' : 'polite',
      );
      const unanswered = view.nav?.totals?.unanswered;
      if (ms <= 600000 && unanswered)
        toast(
          `${unanswered} ${unanswered === 1 ? 'question has' : 'questions have'} no answer yet.`,
          { kind: 'info' },
        );
    },
    onDone: () => announce('Time is up. Your exam is being submitted.', 'assertive'),
  });
  stoppers.push(() => timer.stop());

  function drawTime() {
    const t = view.time;
    mount(
      timerHost,
      h(
        'div',
        { class: 'time-main' },
        h('span', { class: 'small muted' }, 'Time left'),
        h('span', { class: 'time-big' }, timer),
      ),
      t
        ? h(
            'div',
            { class: 'time-detail small' },
            h('span', {}, `Ends about ${endTimeText(t.endsAt)}`),
            t.extraMinutes
              ? h(
                  'span',
                  { class: 'chip chip-info', title: t.explanation },
                  `Includes ${minutesWords(t.extraMinutes)} extra time`,
                )
              : null,
            t.clockRunning ? null : h('span', { class: 'chip chip-waiting' }, 'Clock stopped'),
          )
        : null,
    );
  }
  async function loadTime() {
    try {
      view.time = await api.get(`${ME(sid)}/time`, { signal: ctx.signal, quiet: true });
      drawTime();
    } catch {
      /* the countdown still runs */
    }
  }

  /* ---------- status, connection, pause ---------- */
  const connection = h(
    'span',
    { class: 'chip chip-covered' },
    icon('wifi', { size: 16 }),
    h('span', {}, 'Connected'),
  );
  const pauseBanner = h('div', {});
  async function refreshStatus() {
    const s = await api.get(`${B8(sid)}/status`, { signal: ctx.signal, quiet: true });
    timer.setDeadline(Date.now() + s.remainingMs);
    connection.className = `chip chip-${s.connection === 'good' ? 'covered' : s.connection === 'poor' ? 'waiting' : 'missing'}`;
    mount(
      connection,
      icon(s.connection === 'good' ? 'wifi' : 'wifi-off', { size: 16 }),
      h(
        'span',
        {},
        s.connection === 'good'
          ? 'Connected'
          : s.connection === 'poor'
            ? 'Weak connection'
            : 'Connection lost',
      ),
    );
    view.paused = s.state === 'paused';
    mount(
      pauseBanner,
      s.state === 'paused'
        ? banner({
            kind: 'info',
            title: 'Your exam is paused',
            body: s.message || 'Your clock is stopped. Wait for the invigilator to resume it.',
          })
        : null,
    );
    if (ENDED.includes(s.state)) navigate(pathTo(sid, 'done'), { replace: true });
  }
  poll(refreshStatus, 6000, { signal: ctx.signal });
  poll(loadTime, 30000, { signal: ctx.signal });

  /* ---------- question navigator (FE-CAN-125, 126) ---------- */
  const navHost = h('nav', { class: 'q-nav', 'aria-label': 'Questions' });
  const filterHost = h('div', { class: 'seg seg-small', role: 'group', 'aria-label': 'Show' });
  const stateOf = (item) => {
    if (item.flagged) return 'flagged';
    if (item.answered || queue.pendingFor(item.ref)) return 'answered';
    if (view.skipped.has(item.ref)) return 'skipped';
    return 'open';
  };
  const stateLabel = {
    flagged: 'flagged for review',
    answered: 'answered',
    skipped: 'skipped',
    open: 'not answered',
  };

  function drawNav() {
    const nav = view.nav;
    if (!nav) return;
    const items = nav.items.filter((it) =>
      view.filter === 'all'
        ? true
        : view.filter === 'flagged'
          ? it.flagged
          : view.filter === 'unanswered'
            ? !it.answered && !queue.pendingFor(it.ref)
            : true,
    );
    mount(
      filterHost,
      [
        ['all', `All ${nav.totals.total}`],
        ['unanswered', `Open ${nav.totals.unanswered}`],
        ['flagged', `Flagged ${nav.totals.flagged}`],
      ].map(([key, label]) =>
        h(
          'button',
          {
            type: 'button',
            class: `seg-btn ${view.filter === key ? 'is-on' : ''}`,
            'aria-pressed': String(view.filter === key),
            onClick: () => {
              view.filter = key;
              drawNav();
            },
          },
          label,
        ),
      ),
    );
    mount(
      navHost,
      items.length
        ? h(
            'ol',
            { class: 'q-grid' },
            items.map((it) => {
              const st = stateOf(it);
              return h(
                'li',
                {},
                h(
                  'button',
                  {
                    type: 'button',
                    class: `q-dot q-${st} ${view.current === it.ref ? 'is-current' : ''}`,
                    'aria-current': view.current === it.ref ? 'true' : null,
                    'aria-label': `Question ${it.number}, ${stateLabel[st]}`,
                    onClick: () => go(it.ref),
                  },
                  st === 'flagged' ? icon('flag', { size: 12 }) : null,
                  String(it.number),
                ),
              );
            }),
          )
        : h('p', { class: 'small muted' }, 'Nothing matches this filter.'),
    );
  }
  const loadNavSoon = debounce(() => loadNav(), 400);
  async function loadNav() {
    try {
      view.nav = await api.get(`${ME(sid)}/navigator`, { signal: ctx.signal, quiet: true });
      drawNav();
      drawQuestion();
    } catch {
      /* try next time */
    }
  }
  const legend = h(
    'ul',
    { class: 'q-legend small muted' },
    h('li', {}, h('span', { class: 'q-dot q-answered' }), ' answered'),
    h('li', {}, h('span', { class: 'q-dot q-open' }), ' not answered'),
    h('li', {}, h('span', { class: 'q-dot q-flagged' }), ' flagged'),
    h('li', {}, h('span', { class: 'q-dot q-skipped' }), ' skipped'),
  );

  /* ---------- the question itself ---------- */
  const questionHost = h('section', { class: 'q-main', 'aria-live': 'off' });
  const visitPing = debounce(
    (ref) =>
      api
        .post(`${ME(sid)}/navigator/${encodeURIComponent(ref)}/visit`, {}, { quiet: true })
        .catch(() => {}),
    400,
  );

  function go(ref) {
    if (!ref || ref === view.current) return;
    const leaving = view.current;
    const el = document.getElementById(`ans-${leaving}`);
    if (leaving && el && !el.value.trim() && !queue.pendingFor(leaving)) view.skipped.add(leaving);
    view.current = ref;
    view.visited.add(ref);
    visitPing(ref);
    drawQuestion();
    drawNav();
    document.getElementById(`ans-${ref}`)?.focus();
  }
  const move = (delta) => {
    const i = refs.indexOf(view.current);
    const n = refs[i + delta];
    if (n) go(n);
  };

  function drawQuestion() {
    const ref = view.current;
    if (!ref) {
      mount(
        questionHost,
        banner({
          kind: 'info',
          title: 'Your questions are shown by your exam portal',
          body: 'Keep this page open. Answers you give in the portal are saved here too.',
        }),
      );
      return;
    }
    const number = refs.indexOf(ref) + 1;
    const key = `exam.${sid}.${ref}`;
    const item = view.nav?.items.find((x) => x.ref === ref);
    const area = h('textarea', {
      class: 'textarea q-answer',
      id: `ans-${ref}`,
      rows: 14,
      'aria-describedby': `ans-help-${ref}`,
      value: drafts.load(key, ''),
      disabled: view.paused,
    });
    const persist = debounce((text) => {
      queue.add(ref, text);
    }, 600);
    area.addEventListener('input', () => {
      drafts.save(key, area.value);
      persist(area.value);
      view.skipped.delete(ref);
      drawNavSoon();
    });
    area.addEventListener('blur', () => {
      if (drafts.load(key, '') !== undefined && area.value.trim()) {
        persist.flush?.(area.value);
      }
    });
    const flagged = !!item?.flagged;
    const flagBtn = button({
      label: flagged ? 'Remove flag' : 'Flag for review',
      icon: 'flag',
      'aria-pressed': flagged,
      variant: flagged ? 'primary' : 'secondary',
      size: 'sm',
      onClick: async () => {
        try {
          await api.put(`${ME(sid)}/navigator/${encodeURIComponent(ref)}/flag`, {
            flagged: !flagged,
          });
          announce(flagged ? 'Flag removed' : 'Flagged for review');
          await loadNav();
        } catch (e) {
          toastError(e);
        }
      },
    });
    mount(
      questionHost,
      h(
        'header',
        { class: 'cluster between wrap' },
        h(
          'div',
          {},
          h('p', { class: 'eyebrow' }, `Question ${number} of ${refs.length}`),
          h('h2', { class: 'h2', id: 'q-title', tabindex: '-1' }, `Question ${number}`),
        ),
        flagBtn,
      ),
      h('label', { class: 'field-label', for: `ans-${ref}` }, 'Your answer'),
      area,
      h(
        'p',
        { class: 'field-hint', id: `ans-help-${ref}` },
        'Write here. You can come back and change this until you submit. Alt + Right Arrow goes to the next question, Alt + Left Arrow to the previous one, Alt + F flags this one.',
      ),
      h(
        'div',
        { class: 'cluster between' },
        button({
          label: 'Previous',
          icon: 'arrow-left',
          disabled: number <= 1,
          onClick: () => move(-1),
        }),
        number < refs.length
          ? button({
              label: 'Next',
              iconRight: 'arrow-right',
              variant: 'primary',
              onClick: () => move(1),
            })
          : button({
              label: 'Review and submit',
              icon: 'send',
              variant: 'primary',
              onClick: () => navigate(pathTo(sid, 'review')),
            }),
      ),
    );
  }
  const drawNavSoon = debounce(() => {
    if (view.nav) drawNav();
  }, 300);

  const keyHandler = (ev) => {
    if (!ev.altKey) return;
    if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      move(1);
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      move(-1);
    } else if (ev.key.toLowerCase() === 'f' && view.current) {
      ev.preventDefault();
      document.querySelector('.q-main .btn[aria-pressed]')?.click();
    }
  };
  document.addEventListener('keydown', keyHandler);
  stoppers.push(() => document.removeEventListener('keydown', keyHandler));

  /* ---------- monitoring, as the exam policy allows ---------- */
  const monitor = h(
    'div',
    { class: 'monitor-strip', role: 'status' },
    icon('camera', { size: 18 }),
    h('span', { id: 'mon-text' }, 'Starting monitoring…'),
  );
  const video = h('video', {
    class: 'g2-cam-self',
    autoplay: true,
    muted: true,
    playsinline: true,
    'aria-label': 'Your camera, as the invigilator sees it',
  });
  if (!hub.monitoring) {
    hub.monitoring = true;
    startMonitoring(lib, hub, video, monitor);
  } else if (hub.stream) {
    video.srcObject = hub.stream;
    video.play().catch(() => {});
    mount(
      monitor.querySelector('#mon-text'),
      'Your camera is on, as described in the notice you agreed to.',
    );
  } else video.hidden = true;

  /* ---------- help dock ---------- */
  const dock = createHelpDock({
    sid,
    client,
    signal: ctx.signal,
    onCleanup: (fn) => stoppers.push(fn),
    paused: () => view.paused,
  });

  /* ---------- layout ---------- */
  drawTime();
  if (view.current) {
    view.visited.add(view.current);
    visitPing(view.current);
  }
  drawQuestion();
  queue.resume();
  withLoading(
    navHost,
    () => api.get(`${ME(sid)}/navigator`, { signal: ctx.signal }),
    (nav) => {
      queueMicrotask(() => {
        view.nav = nav;
        drawNav();
        drawQuestion();
      });
      return h('span', {});
    },
    { signal: ctx.signal },
  );
  loadTime();
  const sidebar = h(
    'aside',
    { class: 'q-side stack stack-4', 'aria-label': 'Question navigator' },
    h('h2', { class: 'h4' }, 'Questions'),
    filterHost,
    navHost,
    legend,
    monitor,
    video,
  );
  return h(
    'div',
    { class: 'exam-shell stack stack-4' },
    h(
      'header',
      { class: 'exam-top' },
      h(
        'div',
        {},
        h('p', { class: 'eyebrow' }, 'Exam in progress'),
        h('h1', { id: 'g1-page-title', class: 'focus-target', tabindex: '-1' }, 'Your exam'),
      ),
      h('div', { class: 'exam-top-right' }, timerHost, connection),
    ),
    pauseBanner,
    offlineHost,
    dock.banners,
    h('div', { class: 'cluster between wrap' }, saveHost, dock.toolbar),
    h(
      'div',
      { class: 'exam-grid' },
      sidebar,
      h('div', { class: 'stack stack-4' }, questionHost, dock.panels),
    ),
    h(
      'div',
      { class: 'cluster between' },
      h('span', { class: 'small muted' }, 'Your answers are saved as you type.'),
      button({
        label: 'Review and submit',
        icon: 'send',
        variant: 'primary',
        size: 'lg',
        onClick: () => navigate(pathTo(sid, 'review')),
      }),
    ),
  );
}

/** Camera preview, heartbeat, telemetry and snapshots as the policy allows. A refusal is shown, never hidden. */
async function startMonitoring(lib, hub, video, monitor) {
  const { client, buf, stoppers } = hub;
  const text = monitor.querySelector('#mon-text');
  try {
    const policy = await client.get('/v1/live/policy').catch(() => ({}));
    const probe = await import('/client/proctor-probe.js');
    let stream = null;
    if (policy.webcam?.mode && policy.webcam.mode !== 'off') {
      stream = await probe.openCamera();
      hub.stream = stream;
      video.srcObject = stream;
      await video.play().catch(() => {});
      stoppers.push(() => stream.getTracks().forEach((t) => t.stop()));
      stoppers.push(lib.startStreamReports(client, 'primary_cam', video));
      stoppers.push(
        lib.startSnapshots(client, video, { intervalSec: policy.webcam?.snapshotIntervalSec }),
      );
    } else video.hidden = true;
    stoppers.push(await lib.startHeartbeat(client, {}));
    stoppers.push(lib.startTelemetry(buf));
    lib.syncClock(client).catch(() => {});
    text.textContent = stream
      ? 'Your camera is on, as described in the notice you agreed to.'
      : 'Monitoring is active. Your camera is not used for this exam.';
  } catch (e) {
    video.hidden = true;
    text.textContent = `We could not start the camera (${e.name || 'blocked'}). Allow it in the address bar, or press “I have a problem” and tell your invigilator.`;
    monitor.classList.add('monitor-problem');
    buf.push('technical_issue_reported', { area: 'camera', message: String(e.name || e.message) });
  }
}

void chip;
void candidatePrefs;
void explainError;
