// Batch G2: the end of the exam and what comes after it. FE-CAN-137 to 139 and 142 to 148, plus the feedback of FE-CAN-176 and 177.
// Requests, reconnecting, resuming, reviewing before submitting, the submission itself, the receipt and what happens next.
import {
  h,
  route,
  api,
  navigate,
  fmt,
  mount,
  poll,
  explainError,
  sleep,
  sessionStore,
  parseHash,
} from './g1-core.js';
import { icon } from './g1-icons.js';
import {
  button,
  banner,
  card,
  chip,
  toast,
  toastError,
  confirmDialog,
  announce,
  copyButton,
  progress,
} from './g1-ui.js';
import { qrNode } from '/client/qr.js';
import {
  sessionApi,
  pathTo,
  workspace,
  withLoading,
  clockText,
  sectionCard,
  minutesWords,
  endTimeText,
} from './g2-kit.js';
import { getHub } from './g2-exam.js';

const ME = (sid) => sessionApi(sid);
const B8 = (sid) => `/v1/b8/me/sessions/${sid}`;
const liveKey = (sid) => `g1.live.${sid}`;
const simplePage = (title, lede, body, eyebrow = 'Your exam') =>
  h(
    'div',
    { class: 'stack stack-5 max-form' },
    h(
      'header',
      { class: 'page-head' },
      h(
        'div',
        {},
        h('p', { class: 'eyebrow' }, eyebrow),
        h('h1', { id: 'g1-page-title', class: 'focus-target', tabindex: '-1' }, title),
        lede ? h('p', { class: 'lede' }, lede) : null,
      ),
    ),
    body,
  );

/* ───────────── FE-CAN-137: everything I asked for ───────────── */
const SOURCE_LABEL = {
  support: 'Help request',
  pause: 'Pause request',
  extension: 'More time',
  resume: 'Resume request',
  break: 'Break',
  thread_question: 'Question',
  thread_problem: 'Problem',
  thread_identity_help: 'Identity help',
  thread_staff: 'Message from staff',
  emergency: 'Emergency',
};
const STATUS_CHIP = (status) => {
  const s = String(status);
  if (['approved', 'accepted', 'answered', 'returned', 'closed', 'resolved', 'granted'].includes(s))
    return chip('covered', fmt.words(s));
  if (['declined', 'rejected', 'cancelled', 'expired'].includes(s))
    return chip('missing', fmt.words(s));
  return chip('waiting', fmt.words(s));
};

route('/candidate/session/:sid/requests', {
  title: 'My requests',
  roles: ['candidate'],
  code: 'FE-CAN-137',
  sample: { path: '/candidate/session/$SESSION_ID/requests' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-4' });
    let filter = 'all';
    const draw = (d, { reload }) => {
      const items = d.items.filter((i) =>
        filter === 'open'
          ? ['requested', 'open', 'pending', 'approved', 'started', 'queued'].includes(
              String(i.status),
            )
          : true,
      );
      const seg = h(
        'div',
        { class: 'seg seg-small', role: 'group', 'aria-label': 'Show' },
        [
          ['all', `All ${d.items.length}`],
          ['open', `Open ${d.open}`],
        ].map(([k, label]) =>
          h(
            'button',
            {
              type: 'button',
              class: `seg-btn ${filter === k ? 'is-on' : ''}`,
              'aria-pressed': String(filter === k),
              onClick: () => {
                filter = k;
                mount(host, draw(d, { reload }));
              },
            },
            label,
          ),
        ),
      );
      return h(
        'div',
        { class: 'stack stack-4' },
        seg,
        items.length
          ? h(
              'ul',
              { class: 'tracker' },
              items.map((i) =>
                h(
                  'li',
                  { class: 'tracker-row' },
                  h(
                    'div',
                    { class: 'stack stack-1 grow' },
                    h('strong', {}, i.title),
                    h(
                      'span',
                      { class: 'small muted' },
                      `${SOURCE_LABEL[i.source] || fmt.words(i.source)} · ${i.at ? fmt.dateTime(i.at) : ''}`,
                    ),
                    i.detail ? h('span', { class: 'small' }, i.detail) : null,
                  ),
                  STATUS_CHIP(i.status),
                ),
              ),
            )
          : h('p', { class: 'muted' }, 'You have not asked for anything in this exam.'),
        button({ label: 'Refresh', icon: 'refresh', size: 'sm', onClick: reload }),
      );
    };
    withLoading(host, () => api.get(`${ME(sid)}/tracker`, { signal: ctx.signal }), draw, {
      signal: ctx.signal,
    });
    poll(
      async () => {
        try {
          const d = await api.get(`${ME(sid)}/tracker`, { quiet: true });
          mount(host, draw(d, { reload: () => ctx.refresh() }));
        } catch {
          /* the list stays */
        }
      },
      10000,
      { signal: ctx.signal, immediate: false },
    );
    return simplePage(
      'Everything I asked for',
      'Help, pauses, more time, breaks and questions in this exam, with their answers.',
      h(
        'div',
        { class: 'stack stack-4' },
        host,
        h('a', { class: 'btn btn-primary', href: `#${pathTo(sid, 'exam')}` }, 'Back to my exam'),
      ),
    );
  },
});

/* ───────────── FE-CAN-138: reconnect ───────────── */
route('/candidate/session/:sid/reconnect', {
  title: 'Reconnecting',
  roles: ['candidate'],
  code: 'FE-CAN-138',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/reconnect' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    let attempts = 0;
    const draw = (rc) => {
      const safe = banner({
        kind: 'ok',
        title: 'It is safe to wait',
        body: 'Your answers were saved as you typed and are not lost. You will not be marked down for a dropped connection.',
      });
      return h(
        'div',
        { class: 'stack stack-5' },
        safe,
        banner({
          kind: 'info',
          title: rc.connected ? 'You are connected again' : 'Trying to reconnect',
          body: rc.reassurance || 'This page keeps trying. You do not need to do anything.',
        }),
        card({
          title: 'Where things stand',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h(
              'dl',
              { class: 'kv' },
              h('dt', {}, 'Connection'),
              h('dd', {}, rc.connected ? 'Connected' : 'Not connected'),
              h('dt', {}, 'Time left'),
              h('dd', { class: 'num' }, rc.remainingMs == null ? '—' : clockText(rc.remainingMs)),
              h('dt', {}, 'Your clock'),
              h('dd', {}, rc.clockRunning ? 'Running' : 'Stopped'),
              h('dt', {}, 'Tries so far'),
              h('dd', { class: 'num' }, String(attempts)),
            ),
            rc.timeNote ? h('p', { class: 'muted' }, rc.timeNote) : null,
          ),
        }),
        h(
          'div',
          { class: 'cluster' },
          button({
            label: 'Try now',
            variant: 'primary',
            icon: 'refresh',
            onClick: () => tick(true),
          }),
          h(
            'a',
            { class: 'btn btn-secondary', href: `#${pathTo(sid, 'resume')}` },
            'I was disconnected for a while',
          ),
          h('a', { class: 'btn btn-secondary', href: `#${pathTo(sid, 'help')}` }, 'I need help'),
        ),
      );
    };
    async function tick(manual) {
      attempts += 1;
      try {
        const rc = await api.get(`${B8(sid)}/reconnect`, { signal: ctx.signal, quiet: true });
        mount(host, draw(rc));
        if (rc.connected && sessionStore.get(liveKey(sid), null)) {
          announce('Reconnected');
          navigate(pathTo(sid, 'exam'), { replace: true });
        } else if (manual)
          toast(rc.connected ? 'Connected.' : 'Still not connected. Keep waiting.');
      } catch (e) {
        mount(
          host,
          banner({
            kind: 'warn',
            title: 'We cannot reach the server',
            body: `${explainError(e).message} Your answers are safe. This page tries again every few seconds.`,
          }),
          h('p', { class: 'muted' }, `Tries so far: ${attempts}`),
        );
      }
    }
    tick(false);
    poll(() => tick(false), 4000, { signal: ctx.signal, immediate: false });
    return simplePage('Reconnecting you', 'Your exam is still running.', host);
  },
});

/* ───────────── FE-CAN-139: resume after an interruption ───────────── */
route('/candidate/session/:sid/resume', {
  title: 'Carry on with your exam',
  roles: ['candidate'],
  code: 'FE-CAN-139',
  sample: { path: '/candidate/session/$SESSION_ID/resume' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const draw = (d, { reload }) => {
      const ticks = new Set();
      const items = d.checklist || [];
      const go = button({
        label: 'I am ready to carry on',
        variant: 'primary',
        icon: 'play',
        disabled: !!items.length,
        onClick: async () => {
          try {
            const r = await api.post(`${B8(sid)}/resume`, {
              understood: true,
              traits: { screen: `${screen.width}x${screen.height}` },
            });
            toast(r.message || 'Done.');
            announce('Resume requested');
            if (r.outcome === 'resumed') navigate(pathTo(sid, 'exam'));
            else reload();
          } catch (e) {
            toastError(e);
          }
        },
      });
      const boxes = items.map((text, i) => {
        const input = h('input', {
          type: 'checkbox',
          id: `rs-${i}`,
          onChange: () => {
            if (input.checked) ticks.add(i);
            else ticks.delete(i);
            go.setDisabled(ticks.size !== items.length);
          },
        });
        return h('label', { class: 'check-row', for: `rs-${i}` }, input, h('span', {}, text));
      });
      return h(
        'div',
        { class: 'stack stack-5' },
        banner({ kind: d.canResumeYourself ? 'info' : 'warn', title: d.why, body: d.safeToLeave }),
        card({
          title: 'Your time',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h(
              'dl',
              { class: 'kv' },
              h('dt', {}, 'Time left'),
              h('dd', { class: 'num' }, clockText(d.remainingMs)),
              d.awayMs
                ? [h('dt', {}, 'You were away for'), h('dd', {}, fmt.duration(d.awayMs))]
                : null,
            ),
            d.clockNote ? h('p', { class: 'muted' }, d.clockNote) : null,
          ),
        }),
        d.feedsToRestore?.length
          ? sectionCard(
              'Turn these back on',
              h(
                'ul',
                { class: 'bullets' },
                d.feedsToRestore.map((f) =>
                  h('li', {}, typeof f === 'string' ? f : f.label || f.feed),
                ),
              ),
            )
          : null,
        d.waitingForStaff
          ? banner({
              kind: 'info',
              title: 'Waiting for staff',
              body: 'You asked to resume. A member of staff will let you back in. Keep this page open.',
            })
          : null,
        d.canResumeYourself
          ? sectionCard('Before you carry on', h('div', { class: 'stack stack-2' }, boxes), go)
          : sectionCard(
              'Who can resume you',
              h('p', {}, d.whoCanResume || 'A member of staff.'),
              h('div', { class: 'cluster' }, go.setDisabled(false) || go),
            ),
        d.lastConfirmation
          ? h(
              'p',
              { class: 'small muted' },
              `Last confirmation: ${fmt.words(d.lastConfirmation.outcome)} at ${fmt.time(d.lastConfirmation.at)}`,
            )
          : null,
      );
    };
    withLoading(host, () => api.get(`${B8(sid)}/resume`, { signal: ctx.signal }), draw, {
      signal: ctx.signal,
    });
    poll(
      async () => {
        try {
          const d = await api.get(`${B8(sid)}/resume`, { quiet: true });
          if (d.state === 'active' && sessionStore.get(liveKey(sid), null))
            navigate(pathTo(sid, 'exam'));
        } catch {
          /* keep */
        }
      },
      6000,
      { signal: ctx.signal, immediate: false },
    );
    return simplePage(
      'Carry on with your exam',
      'Read this, then press the button. Your time is shown honestly.',
      host,
    );
  },
});

/* ───────────── FE-CAN-142, 143: review and submit ───────────── */
route('/candidate/session/:sid/review', {
  title: 'Review before you submit',
  roles: ['candidate'],
  code: 'FE-CAN-142',
  sample: { path: '/candidate/session/$SESSION_ID/review' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    if (!getHub(sid)) {
      navigate(pathTo(sid, 'exam'), { replace: true });
      return h('p', { role: 'status' }, 'Going back to your exam…');
    }
    const draw = (d) => {
      const typed = h('input', {
        class: 'input',
        type: 'text',
        id: 'phrase',
        autocomplete: 'off',
        'aria-describedby': 'phrase-help',
        placeholder: d.phrase || '',
      });
      const list = (title, items, tone) =>
        items.length
          ? sectionCard(
              title,
              h(
                'ul',
                { class: 'jump-list' },
                items.map((q) =>
                  h(
                    'li',
                    {},
                    h(
                      'a',
                      {
                        class: `jump jump-${tone}`,
                        href: `#${pathTo(sid, 'exam')}?q=${encodeURIComponent(q.ref)}`,
                      },
                      `Question ${q.number}`,
                    ),
                  ),
                ),
              ),
            )
          : null;
      const submit = button({
        label: 'Submit my exam',
        variant: 'primary',
        size: 'lg',
        icon: 'send',
        onClick: async () => {
          const ok = await confirmDialog({
            title: 'Submit your exam?',
            consequence: `${d.irreversible}${d.totals.unanswered ? ` ${d.totals.unanswered} ${d.totals.unanswered === 1 ? 'question has' : 'questions have'} no answer.` : ''}`,
            confirmLabel: 'Yes, submit',
            danger: true,
          });
          if (!ok) return;
          submit.setLoading?.(true, 'Submitting…');
          try {
            await api.post(`${ME(sid)}/submit-confirm`, { typed: typed.value });
            const hub = getHub(sid);
            await hub.buf.flush().catch(() => {});
            const r = await hub.client.post('/v1/live/submit', {});
            hub.stop();
            sessionStore.remove?.(liveKey(sid));
            announce('Your exam was submitted', 'assertive');
            navigate(
              `${pathTo(sid, 'submitting')}${r.receiptCode ? `?receipt=${encodeURIComponent(r.receiptCode)}` : ''}`,
              { replace: true },
            );
          } catch (e) {
            toastError(e);
            submit.setLoading?.(false);
          }
        },
      });
      return h(
        'div',
        { class: 'stack stack-5' },
        h(
          'div',
          { class: 'cluster between wrap' },
          h(
            'div',
            {},
            h('p', { class: 'eyebrow' }, 'Time left'),
            h('p', { class: 'big-num', role: 'timer' }, clockText(d.remainingMs)),
          ),
          h(
            'a',
            { class: 'btn btn-secondary', href: `#${pathTo(sid, 'exam')}` },
            'Back to my questions',
          ),
        ),
        d.warning
          ? banner({
              kind: 'warn',
              title: d.warning,
              body: 'You can go back and answer them. Blank answers get no marks.',
            })
          : banner({
              kind: 'ok',
              title: 'Every question has an answer',
              body: 'You can still go back and change them.',
            }),
        h(
          'dl',
          { class: 'kv kv-4' },
          h('dt', {}, 'Questions'),
          h('dd', {}, String(d.totals.total)),
          h('dt', {}, 'Answered'),
          h('dd', {}, String(d.totals.answered)),
          h('dt', {}, 'Not answered'),
          h('dd', {}, String(d.totals.unanswered)),
          h('dt', {}, 'Flagged'),
          h('dd', {}, String(d.totals.flagged)),
        ),
        list('Not answered', d.unanswered, 'open'),
        list('Flagged for review', d.flagged, 'flagged'),
        d.earlyFinish
          ? card({
              title: 'You still have time',
              body: h(
                'div',
                { class: 'stack stack-2' },
                h(
                  'p',
                  {},
                  `You have about ${minutesWords(Math.round(d.remainingMs / 60000))} left. To finish early, type the word below.`,
                ),
                h('label', { class: 'field-label', for: 'phrase' }, `Type ${d.phrase}`, typed),
                h(
                  'p',
                  { class: 'small muted', id: 'phrase-help' },
                  'This stops you submitting by accident.',
                ),
              ),
            })
          : null,
        h('p', { class: 'strong' }, d.irreversible),
        submit,
      );
    };
    withLoading(host, () => api.get(`${ME(sid)}/submit-review`, { signal: ctx.signal }), draw, {
      signal: ctx.signal,
    });
    return simplePage(
      'Review before you submit',
      'Check what is left. You cannot change anything after you submit.',
      host,
    );
  },
});

/* ───────────── FE-CAN-144: submission progress ───────────── */
route('/candidate/session/:sid/submitting', {
  title: 'Submitting',
  roles: ['candidate'],
  code: 'FE-CAN-144',
  sample: { path: '/candidate/session/$SESSION_ID/submitting' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const kept = parseHash().query.receipt;
    const STAGES = [
      ['not_submitted', 'Sending your answers'],
      ['closing', 'Closing your session'],
      ['finishing_uploads', 'Finishing the recording upload'],
      ['complete', 'Done'],
    ];
    async function tick() {
      try {
        const d = await api.get(`${B8(sid)}/submission`, { signal: ctx.signal, quiet: true });
        const at = Math.max(
          0,
          STAGES.findIndex(([k]) => k === d.stage),
        );
        mount(
          host,
          h(
            'ol',
            { class: 'stages' },
            STAGES.map(([k, label], i) =>
              h(
                'li',
                { class: `stage ${i < at ? 'is-done' : ''} ${i === at ? 'is-current' : ''}` },
                icon(
                  i < at || d.stage === 'complete' ? 'check-circle' : i === at ? 'loader' : 'clock',
                  { size: 18 },
                ),
                h('span', {}, label),
              ),
            ),
          ),
          progress({ value: at, max: STAGES.length - 1, label: 'Submission progress', thin: true }),
          banner({
            kind: d.stage === 'complete' ? 'ok' : 'info',
            title: d.message || 'Working…',
            body:
              d.stage === 'complete'
                ? null
                : 'Keep this page open. If you close it, nothing is lost.',
          }),
        );
        if (d.stage === 'complete') {
          await sleep(900);
          navigate(
            `${pathTo(sid, 'receipt')}${kept ? `?receipt=${encodeURIComponent(kept)}` : ''}`,
            { replace: true },
          );
        }
      } catch (e) {
        mount(
          host,
          banner({
            kind: 'warn',
            title: 'We could not check progress',
            body: explainError(e).message,
          }),
        );
      }
    }
    tick();
    poll(tick, 2500, { signal: ctx.signal, immediate: false });
    return simplePage('Submitting your exam', 'Your answers are being sent.', host, 'Almost done');
  },
});

/* ───────────── FE-CAN-145, 146: receipt ───────────── */
route('/candidate/session/:sid/receipt', {
  title: 'Your receipt',
  roles: ['candidate'],
  code: 'FE-CAN-145',
  sample: { path: '/candidate/session/$SESSION_ID/receipt' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const draw = (r, { reload }) => {
      const code = r.receiptCode;
      const qr = h('div', {
        class: 'qr-box',
        role: 'img',
        'aria-label': `QR code of receipt ${code}`,
      });
      qr.replaceChildren(qrNode(`${location.origin}/#/receipt/${code}`, {
        scale: 5,
        margin: 2,
        label: `Receipt ${code}`,
      }));
      const email = h('input', {
        class: 'input',
        type: 'email',
        'aria-label': 'Email address',
        placeholder: 'name@example.com',
      });
      const sendBtn = button({
        label: 'Email me a copy',
        icon: 'mail',
        onClick: async () => {
          sendBtn.setLoading?.(true, 'Sending…');
          try {
            const res = await api.post(`${ME(sid)}/receipt-email`, {
              to: email.value || undefined,
            });
            toast(res.message, { kind: res.sent ? 'ok' : 'warn' });
            announce(res.message);
          } catch (e) {
            toastError(e);
          } finally {
            sendBtn.setLoading?.(false);
          }
        },
      });
      const save = () => {
        const text = `Exam: ${r.exam}\nReceipt code: ${code}\nSubmitted: ${r.submittedAt}\nAnswers received: ${r.answerCount}\nDigest: ${r.digest}\n`;
        const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
        const a = h('a', { href: url, download: `receipt-${code}.txt` });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      };
      void reload;
      return h(
        'div',
        { class: 'stack stack-5 receipt-sheet' },
        h(
          'div',
          { class: 'g2-hero' },
          h(
            'div',
            {},
            h('p', { class: 'eyebrow' }, 'Exam submitted'),
            h(
              'h1',
              { class: 'display focus-target', id: 'g1-page-title', tabindex: '-1' },
              'Your answers are in',
            ),
            h('p', {}, 'Keep this code. It proves that you submitted, and when.'),
          ),
          h(
            'div',
            { class: 'stack stack-2' },
            h('span', { class: 'small' }, 'Receipt code'),
            h('strong', { class: 'mono big-timer', id: 'receipt-code' }, code),
            copyButton(code, { label: 'Copy code' }),
          ),
        ),
        card({
          title: 'Receipt',
          body: h(
            'div',
            { class: 'receipt-grid' },
            h(
              'dl',
              { class: 'kv' },
              h('dt', {}, 'Exam'),
              h('dd', {}, r.exam),
              h('dt', {}, 'Submitted'),
              h('dd', {}, fmt.dateTime(r.submittedAt)),
              h('dt', {}, 'Answers received'),
              h('dd', {}, String(r.answerCount)),
              h('dt', {}, 'Digest'),
              h('dd', { class: 'mono small' }, String(r.digest)),
            ),
            qr,
          ),
        }),
        h(
          'div',
          { class: 'cluster no-print' },
          button({ label: 'Print', icon: 'printer', onClick: () => window.print() }),
          button({ label: 'Save as a file', icon: 'download', onClick: save }),
        ),
        card({
          title: 'Email me a copy',
          class: 'no-print',
          body: h(
            'div',
            { class: 'stack stack-2' },
            h(
              'label',
              { class: 'field-label' },
              'Send to (leave empty to use your saved address)',
              email,
            ),
            sendBtn,
          ),
        }),
        h(
          'div',
          { class: 'cluster no-print' },
          h(
            'a',
            { class: 'btn btn-primary', href: `#${pathTo(sid, 'evidence')}` },
            'Next: recording status',
          ),
          h(
            'a',
            { class: 'btn btn-secondary', href: `#${pathTo(sid, 'done')}` },
            'What happens next',
          ),
        ),
      );
    };
    withLoading(host, () => api.get(`${B8(sid)}/receipt`, { signal: ctx.signal }), draw, {
      signal: ctx.signal,
    });
    return host;
  },
});

/* ───────────── FE-CAN-147: evidence upload status ───────────── */
route('/candidate/session/:sid/evidence', {
  title: 'Recording status',
  roles: ['candidate'],
  code: 'FE-CAN-147',
  sample: { path: '/candidate/session/$SESSION_ID/evidence' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const draw = (d) => {
      const entries = Object.entries(d).filter(
        ([k, v]) =>
          k !== 'sessionId' &&
          (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'),
      );
      const done = d.state === 'complete' || d.allUploaded === true || d.pending === 0;
      return h(
        'div',
        { class: 'stack stack-4' },
        banner({
          kind: done ? 'ok' : 'info',
          title: done ? 'Everything has been uploaded' : 'Some recordings are still uploading',
          body:
            d.message ||
            (done
              ? 'Nothing more is needed from you.'
              : 'Keep this page open if you can. It continues by itself.'),
        }),
        card({
          title: 'Details',
          body: h(
            'dl',
            { class: 'kv' },
            entries.map(([k, v]) => [
              h('dt', {}, fmt.words(k)),
              h('dd', {}, typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)),
            ]),
          ),
        }),
        h(
          'div',
          { class: 'cluster' },
          h('a', { class: 'btn btn-primary', href: `#${pathTo(sid, 'done')}` }, 'Next'),
        ),
      );
    };
    withLoading(host, () => api.get(`${B8(sid)}/evidence-status`, { signal: ctx.signal }), draw, {
      signal: ctx.signal,
    });
    poll(
      async () => {
        try {
          mount(host, draw(await api.get(`${B8(sid)}/evidence-status`, { quiet: true })));
        } catch {
          /* keep */
        }
      },
      8000,
      { signal: ctx.signal, immediate: false },
    );
    return simplePage(
      'Recording status',
      'Whether the recordings from your exam have finished uploading.',
      host,
      'After your exam',
    );
  },
});

/* ───────────── FE-CAN-148, 176, 177: completion, feedback and the one-question pulse ───────────── */
const FEEL = [
  [1, 'Very hard', 'x'],
  [2, 'Hard', 'minus'],
  [3, 'Okay', 'info'],
  [4, 'Easy', 'check'],
  [5, 'Very easy', 'thumbs-up'],
];

route('/candidate/session/:sid/done', {
  title: 'Submitted',
  roles: ['candidate'],
  code: 'FE-CAN-148',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/done' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const pulseHost = h('div', {});
    const formHost = h('div', {});
    const next = (c) => {
      const steps = c.nextSteps || c.steps || c.whatNext || [];
      const list = Array.isArray(steps) ? steps : Object.values(steps);
      return card({
        title: 'What happens next',
        body: list.length
          ? h(
              'ol',
              { class: 'steps' },
              list.map((s) =>
                h('li', {}, typeof s === 'string' ? s : s.text || s.title || JSON.stringify(s)),
              ),
            )
          : h(
              'dl',
              { class: 'kv' },
              Object.entries(c)
                .filter(([k, v]) => k !== 'sessionId' && typeof v !== 'object')
                .map(([k, v]) => [h('dt', {}, fmt.words(k)), h('dd', {}, String(v))]),
            ),
      });
    };
    /* FE-CAN-177: one question, one tap */
    async function drawPulse() {
      const mine = await api.get(`${ME(sid)}/feedback`, { quiet: true }).catch(() => null);
      if (mine?.pulse) {
        mount(
          pulseHost,
          h(
            'p',
            { class: 'ok-text' },
            icon('check-circle', { size: 18 }),
            ' Thank you for telling us.',
          ),
        );
        return;
      }
      mount(
        pulseHost,
        card({
          title: 'How was getting into the exam?',
          body: h(
            'div',
            {
              class: 'pulse',
              role: 'group',
              'aria-label': 'How easy was it to get ready and start',
            },
            FEEL.map(([n, label, ic]) =>
              h(
                'button',
                {
                  type: 'button',
                  class: 'pulse-btn',
                  onClick: async () => {
                    try {
                      await api.post(`${ME(sid)}/feedback/pulse`, { score: n });
                      announce('Thank you');
                      drawPulse();
                    } catch (e) {
                      toastError(e);
                    }
                  },
                },
                icon(ic, { size: 22 }),
                h('span', {}, label),
              ),
            ),
          ),
        }),
      );
    }
    /* FE-CAN-176: the longer form */
    async function drawForm() {
      const qs = (
        await api.get('/v1/g2/me/feedback/questions', { quiet: true }).catch(() => ({ items: [] }))
      ).items;
      const mine = await api.get(`${ME(sid)}/feedback`, { quiet: true }).catch(() => null);
      if (mine?.form) {
        mount(
          formHost,
          h(
            'p',
            { class: 'ok-text' },
            icon('check-circle', { size: 18 }),
            ' Your feedback was sent. Thank you.',
          ),
        );
        return;
      }
      const rating = {};
      const comment = h('textarea', {
        class: 'textarea',
        rows: 3,
        maxlength: 1000,
        'aria-label': 'Anything else',
      });
      const rows = qs.map((q) =>
        h(
          'fieldset',
          { class: 'likert' },
          h('legend', {}, q.label),
          h(
            'div',
            { class: 'cluster' },
            [1, 2, 3, 4, 5].map((n) =>
              h(
                'label',
                { class: 'likert-opt' },
                h('input', {
                  type: 'radio',
                  'aria-label': `${q.label}: ${n} out of 5`,
                  name: `lk-${q.key}`,
                  value: n,
                  onChange: () => {
                    rating[q.key] = n;
                  },
                }),
                h('span', {}, String(n)),
              ),
            ),
          ),
        ),
      );
      mount(
        formHost,
        card({
          title: 'Tell us more (optional)',
          subtitle: '1 is disagree, 5 is agree. Your institution can see this with your exam.',
          body: h(
            'div',
            { class: 'stack stack-3' },
            rows,
            h('label', { class: 'field-label' }, 'Anything else?', comment),
            button({
              label: 'Send feedback',
              icon: 'send',
              onClick: async () => {
                try {
                  await api.post(`${ME(sid)}/feedback`, {
                    ratings: rating,
                    comment: comment.value,
                  });
                  toast('Thank you.');
                  drawForm();
                } catch (e) {
                  toastError(e);
                }
              },
            }),
          ),
        }),
      );
    }
    const G2_FEEDBACK = '/v1/g2/me/feedback';
    withLoading(
      host,
      async () => {
        const [receipt, completion] = await Promise.all([
          api.get(`${B8(sid)}/receipt`, { signal: ctx.signal, quiet: true }).catch(() => null),
          api.get(`${B8(sid)}/completion`, { signal: ctx.signal, quiet: true }).catch(() => ({})),
        ]);
        return { receipt, completion };
      },
      ({ receipt, completion }) =>
        h(
          'div',
          { class: 'stack stack-5' },
          h(
            'div',
            { class: 'g2-hero' },
            h(
              'div',
              {},
              h('p', { class: 'eyebrow' }, receipt ? 'Exam submitted' : 'Exam finished'),
              h(
                'h1',
                { class: 'display focus-target', id: 'g1-page-title', tabindex: '-1' },
                receipt ? 'Your answers are in' : 'This exam is finished',
              ),
              h('p', {}, 'You do not need to do anything else for now.'),
            ),
            receipt
              ? h(
                  'div',
                  { class: 'stack stack-2' },
                  h('span', { class: 'small' }, 'Receipt code'),
                  h('strong', { class: 'mono big-timer' }, receipt.receiptCode),
                  h('a', { href: `#${pathTo(sid, 'receipt')}` }, 'Open the full receipt'),
                )
              : null,
          ),
          next(completion),
          pulseHost,
          formHost,
          h(
            'div',
            { class: 'cluster' },
            button({
              label: 'Back to home',
              variant: 'primary',
              onClick: () => navigate('/candidate'),
            }),
            h(
              'a',
              { class: 'btn btn-secondary', href: `#/candidate/attempt/${sid}` },
              'See my attempt in plain words',
            ),
            h('a', { href: '#/candidate/history' }, 'See all my attempts'),
          ),
        ),
      { signal: ctx.signal },
    );
    drawPulse();
    drawForm();
    return host;
  },
});

void endTimeText;
void workspace;
