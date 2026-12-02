// Batch G2, preparation part A: instructions, consent, arrangements, identity and the room scan.
// FE-CAN-101 to 109. Every page talks to /v1/g2/me/... or to the existing candidate routes; nothing is made up in the browser.
import { h, route, api, navigate, fmt, mount, explainError, sleep } from './g1-core.js';
import { icon } from './g1-icons.js';
import {
  button,
  banner,
  card,
  chip,
  toast,
  toastError,
  modal,
  confirmDialog,
  announce,
  progress,
} from './g1-ui.js';
import {
  G2,
  sessionApi,
  pathTo,
  candidatePrefs,
  loadCandidatePrefs,
  saveCandidatePrefs,
  loadCatalogue,
  bilingual,
  bilingualBlock,
  reviewNote,
  speak,
  stopSpeaking,
  speechSupported,
  workspace,
  withLoading,
  mediaProblem,
  openStream,
  stopStream,
  frameMetrics,
  listDevices,
  mediaSupported,
  endTimeText,
  minutesWords,
  meter,
  threadView,
  sectionCard,
} from './g2-kit.js';

const ME = (sid) => sessionApi(sid);

/* ───────────── reading bar: language, large print, read aloud ───────────── */
/** Shown above the instructions and the consent summary. It changes how text is shown, never what it says. */
export function readingBar({ onChange, onReadAll, onStop } = {}) {
  const lang = candidatePrefs.get('lang');
  const seg = (value, label) =>
    h(
      'button',
      {
        type: 'button',
        class: `seg-btn ${candidatePrefs.get('lang') === value && !(value === 'sw' && false) ? 'is-on' : ''}`,
        'aria-pressed': String(candidatePrefs.get('lang') === value),
        lang: value,
        onClick: async () => {
          try {
            await saveCandidatePrefs({ lang: value });
          } catch (e) {
            toastError(e);
            return;
          }
          onChange?.();
          redraw();
        },
      },
      label,
    );
  const root = h('div', { class: 'reading-bar', role: 'group', 'aria-label': 'Reading options' });
  const redraw = () => {
    const sw = candidatePrefs.get('lang') === 'sw';
    mount(
      root,
      h(
        'div',
        { class: 'seg', role: 'group', 'aria-label': 'Language' },
        seg('en', 'English'),
        seg('sw', 'Kiswahili'),
      ),
      sw
        ? h(
            'label',
            { class: 'check-inline' },
            h('input', {
              type: 'checkbox',
              'aria-label': 'Show English beside it',
              checked: candidatePrefs.get('showBoth'),
              onChange: async (e) => {
                try {
                  await saveCandidatePrefs({ showBoth: e.target.checked });
                } catch (err) {
                  toastError(err);
                  return;
                }
                onChange?.();
              },
            }),
            h('span', {}, 'Show English beside it'),
          )
        : null,
      h(
        'label',
        { class: 'check-inline' },
        h('input', {
          type: 'checkbox',
          'aria-label': 'Large print',
          checked: candidatePrefs.get('largePrint'),
          onChange: async (e) => {
            try {
              await saveCandidatePrefs({ largePrint: e.target.checked });
            } catch (err) {
              toastError(err);
            }
          },
        }),
        h('span', {}, 'Large print'),
      ),
      speechSupported() && onReadAll
        ? button({ label: 'Read aloud', icon: 'volume', size: 'sm', onClick: onReadAll })
        : null,
      speechSupported() && onStop
        ? button({ label: 'Stop', icon: 'stop', size: 'sm', onClick: onStop })
        : null,
      !speechSupported() && onReadAll
        ? h('span', { class: 'small muted' }, 'Reading aloud is not available in this browser.')
        : null,
    );
  };
  redraw();
  void lang;
  return root;
}

const reviewBanner = () =>
  reviewNote() ? banner({ kind: 'info', title: 'Tafsiri', body: reviewNote() }) : null;

/* ───────────── FE-CAN-101 to 103: instructions ───────────── */
route('/candidate/session/:sid/instructions', {
  title: 'Instructions',
  roles: ['candidate'],
  code: 'FE-CAN-101',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/instructions' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const reading = new Map(); // section key -> { start, seen }
    let data = null;
    let bar = null;
    const passages = () =>
      (data?.sections || []).flatMap((sec) => [
        bilingual(sec.title),
        ...sec.items.map((i) => bilingual(i)),
      ]);
    const readSection = (sec) =>
      speak([bilingual(sec.title), ...sec.items.map((i) => bilingual(i))], {
        lang: candidatePrefs.get('lang'),
      });
    const page = workspace({
      sid,
      active: 'instructions',
      title: 'Read the instructions',
      lede: 'Read each part. When you reach the end of a part, say you have read it. There is a receipt at the end.',
      body: host,
    });

    const draw = () => {
      const d = data;
      const sw = candidatePrefs.get('lang') === 'sw';
      bar = readingBar({
        onChange: draw,
        onReadAll: () => {
          const s = speak(passages(), {
            lang: candidatePrefs.get('lang'),
            onEnd: () => announce('Finished reading'),
          });
          void s;
        },
        onStop: stopSpeaking,
      });
      const cards = d.sections.map((sec, i) => sectionNode(sec, i));
      const head = h(
        'div',
        { class: 'cluster between wrap' },
        h(
          'p',
          { class: 'strong', id: 'instr-progress', role: 'status' },
          `${d.progress.read} of ${d.progress.total} parts read`,
        ),
        h(
          'div',
          { class: 'grow' },
          progress({
            value: d.progress.read,
            max: d.progress.total,
            label: `${d.progress.read} of ${d.progress.total} parts read`,
            thin: true,
          }),
        ),
      );
      const finish = d.receipt
        ? receiptCard(d.receipt)
        : card({
            title: 'Your read receipt',
            class: 'card-soft',
            body: h(
              'div',
              { class: 'stack stack-3' },
              h(
                'p',
                {},
                d.progress.complete
                  ? 'You have read every part. Confirm to get your receipt.'
                  : 'The receipt unlocks when every part has been read.',
              ),
              button({
                label: 'I have read everything',
                variant: 'primary',
                icon: 'check',
                disabled: !d.progress.complete,
                onClick: confirmAll,
              }),
            ),
          });
      mount(
        host,
        d.exam
          ? h(
              'p',
              { class: 'muted' },
              `${d.exam}${d.durationMinutes ? ` · ${minutesWords(d.durationMinutes)}` : ''}`,
            )
          : null,
        bar,
        sw ? reviewBanner() : null,
        head,
        ...cards,
        finish,
      );
    };

    function receiptCard(r) {
      return card({
        title: 'You have read the instructions',
        tone: 'ok',
        body: h(
          'div',
          { class: 'stack stack-3' },
          h('p', {}, 'Receipt code'),
          h('p', { class: 'receipt-code mono', 'aria-label': `Receipt code ${r.code}` }, r.code),
          h('p', { class: 'small muted' }, `Recorded ${fmt.time(r.at)}`),
          h(
            'div',
            { class: 'cluster' },
            button({
              label: 'Continue',
              variant: 'primary',
              icon: 'arrow-right',
              onClick: () => navigate(pathTo(sid, 'consent')),
            }),
            button({
              label: 'Read them again',
              onClick: () => {
                stopSpeaking();
                window.scrollTo({ top: 0 });
              },
            }),
          ),
        ),
      });
    }

    function sectionNode(sec, index) {
      const read = sec.read;
      const sentinel = h('div', { class: 'sentinel', 'aria-hidden': 'true' });
      const doneBtn = button({
        label: read ? 'Read' : 'I have read this part',
        size: 'sm',
        icon: 'check',
        variant: read ? 'secondary' : 'primary',
        disabled: read || !reading.get(sec.key)?.seen,
        onClick: () => markRead(sec, doneBtn),
      });
      const node = h(
        'section',
        {
          class: `card card-pad instruction ${read ? 'is-read' : ''}`,
          id: `sec-${sec.key}`,
          'aria-labelledby': `sec-h-${sec.key}`,
        },
        h(
          'div',
          { class: 'cluster between' },
          h(
            'h2',
            { class: 'h3', id: `sec-h-${sec.key}` },
            h('span', { class: 'step-no' }, String(index + 1)),
            ' ',
            bilingual(sec.title),
          ),
          read ? chip('covered', 'Read') : chip('waiting', 'Not read yet'),
        ),
        h(
          'ul',
          { class: 'instr-list stack stack-2' },
          sec.items.map((it) => h('li', {}, bilingualBlock(it, { tag: 'span' }))),
        ),
        sentinel,
        h(
          'div',
          { class: 'cluster' },
          doneBtn,
          speechSupported()
            ? button({
                label: 'Read this part aloud',
                size: 'sm',
                icon: 'volume',
                onClick: () => readSection(sec),
              })
            : null,
        ),
      );
      if (!read && 'IntersectionObserver' in window) {
        const io = new IntersectionObserver(
          (entries) => {
            for (const en of entries) {
              const st = reading.get(sec.key) || { start: Date.now(), seen: false };
              if (en.isIntersecting) {
                st.start = st.start || Date.now();
                st.seen = true;
                reading.set(sec.key, st);
                doneBtn.setDisabled?.(false);
                doneBtn.disabled = false;
                doneBtn.removeAttribute('disabled');
                io.disconnect();
              }
            }
          },
          { threshold: 1 },
        );
        queueMicrotask(() => io.observe(sentinel));
        ctx.onCleanup?.(() => io.disconnect());
      } else if (!read) {
        reading.set(sec.key, { start: Date.now(), seen: true });
      }
      if (!reading.has(sec.key)) reading.set(sec.key, { start: Date.now(), seen: false });
      return node;
    }

    async function markRead(sec, btn) {
      const st = reading.get(sec.key) || { start: Date.now() };
      try {
        btn.setAttribute('aria-busy', 'true');
        await api.post(`${ME(sid)}/instructions/read`, {
          sectionKey: sec.key,
          dwellMs: Math.max(0, Date.now() - st.start),
          lang: candidatePrefs.get('lang'),
        });
        announce(`${bilingual(sec.title)} marked as read`);
        await reload();
      } catch (e) {
        toastError(e);
      } finally {
        btn.removeAttribute('aria-busy');
      }
    }
    async function confirmAll() {
      try {
        await api.post(`${ME(sid)}/instructions/receipt`, { lang: candidatePrefs.get('lang') });
        announce('Receipt recorded');
        await reload();
        page.refreshRail?.();
      } catch (e) {
        toastError(e);
      }
    }
    async function reload() {
      data = await api.get(`${ME(sid)}/instructions?lang=${candidatePrefs.get('lang')}`, {
        signal: ctx.signal,
      });
      draw();
    }

    (async () => {
      await loadCandidatePrefs({ signal: ctx.signal });
      if (candidatePrefs.get('lang') === 'sw') await loadCatalogue('sw').catch(() => {});
      withLoading(
        host,
        async () => {
          data = await api.get(`${ME(sid)}/instructions?lang=${candidatePrefs.get('lang')}`, {
            signal: ctx.signal,
          });
          return data;
        },
        () => {
          queueMicrotask(draw);
          return h('p', { class: 'muted' }, 'Loading…');
        },
        { signal: ctx.signal },
      );
    })();
    ctx.onCleanup?.(stopSpeaking);
    return page;
  },
});

/* ───────────── FE-CAN-104: what is recorded, in plain words ───────────── */
route('/candidate/session/:sid/consent', {
  title: 'What is recorded',
  roles: ['candidate'],
  code: 'FE-CAN-104',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/consent' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'consent',
      title: 'What is recorded, and why',
      lede: 'This is a short version. The full notice is below it. You choose whether to continue.',
      body: host,
    });
    let data = null;
    const ACK_LABEL = {
      webcam: 'I understand my camera is on',
      screen: 'I understand my screen is shared',
      microphone: 'I understand my microphone listens for other voices',
      secondary_camera: 'I understand a second camera shows my desk',
    };
    const draw = () => {
      const d = data;
      const checked = new Set();
      const bar = readingBar({
        onChange: reload,
        onReadAll: () =>
          speak(
            [
              d.headline,
              ...d.items.flatMap((i) => [i.headline, i.collected, i.why]),
              d.who,
              d.automated,
              ...d.rights,
            ],
            { lang: candidatePrefs.get('lang') },
          ),
        onStop: stopSpeaking,
      });
      const items = d.items.map((it) =>
        h(
          'details',
          { class: 'card card-pad consent-item', open: false },
          h(
            'summary',
            { class: 'consent-summary' },
            icon(
              it.id === 'audio'
                ? 'mic'
                : it.id === 'screen'
                  ? 'monitor'
                  : it.id === 'technical'
                    ? 'activity'
                    : it.id === 'second_camera'
                      ? 'phone'
                      : 'camera',
              { size: 20 },
            ),
            h('span', { class: 'strong' }, it.headline),
            h('span', { class: 'muted small' }, 'More'),
          ),
          h(
            'dl',
            { class: 'kv' },
            h('dt', {}, 'What is collected'),
            h('dd', {}, it.collected),
            h('dt', {}, 'Why'),
            h('dd', {}, it.why),
          ),
        ),
      );
      const acks = d.requiredAcknowledgements.map((a) => {
        const input = h('input', {
          type: 'checkbox',
          id: `ack-${a}`,
          onChange: () => {
            if (input.checked) checked.add(a);
            else checked.delete(a);
            confirm.setDisabled?.(checked.size !== d.requiredAcknowledgements.length);
            confirm.disabled = checked.size !== d.requiredAcknowledgements.length;
          },
        });
        return h(
          'label',
          { class: 'check-row', for: `ack-${a}` },
          input,
          h('span', {}, ACK_LABEL[a] || fmt.words(a)),
        );
      });
      const confirm = button({
        label: 'I understand and agree',
        variant: 'primary',
        icon: 'check',
        disabled: !!acks.length,
        onClick: async () => {
          try {
            await api.post(`${ME(sid)}/consent`, {
              noticeHash: d.fullNotice.hash,
              acknowledgements: [...checked],
              lang: candidatePrefs.get('lang'),
            });
            announce('Recorded');
            toast('Recorded. Thank you.');
            await reload();
            page.refreshRail?.();
          } catch (e) {
            toastError(e);
          }
        },
      });
      const given = d.consent?.current
        ? banner({
            kind: 'ok',
            title: 'You have already agreed',
            body: `Recorded ${fmt.time(d.consent.at)}. You can read it again below.`,
          })
        : null;
      mount(
        host,
        bar,
        candidatePrefs.get('lang') === 'sw' ? reviewBanner() : null,
        given,
        h('h2', { class: 'h3' }, d.headline),
        h('div', { class: 'stack stack-3' }, items),
        sectionCard('Who can look', h('p', {}, d.who)),
        sectionCard('Software and decisions', h('p', {}, d.automated)),
        sectionCard(
          'Your rights',
          h(
            'ul',
            { class: 'bullets' },
            d.rights.map((r) => h('li', {}, r)),
          ),
        ),
        h(
          'details',
          { class: 'card card-pad' },
          h('summary', { class: 'strong' }, `The full notice (version ${d.fullNotice.version})`),
          h(
            'div',
            { class: 'notice-text' },
            d.fullNotice.text.split('\n').map((line) => h('p', {}, line)),
          ),
        ),
        d.consent?.current
          ? h(
              'div',
              { class: 'cluster' },
              button({
                label: 'Continue',
                variant: 'primary',
                icon: 'arrow-right',
                onClick: () => navigate(pathTo(sid, 'arrangements')),
              }),
            )
          : card({
              title: 'Your choice',
              body: h(
                'div',
                { class: 'stack stack-3' },
                ...acks,
                h(
                  'div',
                  { class: 'cluster' },
                  confirm,
                  button({
                    label: 'I have a question first',
                    icon: 'message',
                    onClick: () => navigate(pathTo(sid, 'help')),
                  }),
                ),
              ),
            }),
      );
    };
    async function reload() {
      data = await api.get(`${ME(sid)}/consent?lang=${candidatePrefs.get('lang')}`, {
        signal: ctx.signal,
      });
      draw();
    }
    (async () => {
      await loadCandidatePrefs({ signal: ctx.signal });
      withLoading(
        host,
        async () => {
          data = await api.get(`${ME(sid)}/consent?lang=${candidatePrefs.get('lang')}`, {
            signal: ctx.signal,
          });
          return data;
        },
        () => {
          queueMicrotask(draw);
          return h('p', {}, 'Loading…');
        },
        { signal: ctx.signal },
      );
    })();
    ctx.onCleanup?.(stopSpeaking);
    return page;
  },
});

/* ───────────── FE-CAN-105: arrangements card ───────────── */
route('/candidate/session/:sid/arrangements', {
  title: 'Your arrangements',
  roles: ['candidate'],
  code: 'FE-CAN-105',
  sample: { path: '/candidate/session/$SESSION_ID/arrangements' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'consent',
      title: 'Your arrangements',
      lede: 'Check that what was agreed for you is what you see here. You do not have to share a diagnosis.',
      body: host,
    });
    const draw = (d) => {
      const t = d.time;
      const total = t.totalMinutes || 1;
      const bar = h(
        'div',
        {
          class: 'timebar',
          role: 'img',
          'aria-label': `${minutesWords(t.standardMinutes)} standard time${t.extraMinutes ? ` plus ${minutesWords(t.extraMinutes)} extra` : ''}`,
        },
        h(
          'span',
          {
            class: 'timebar-base',
            style: { width: `${(100 * (t.standardMinutes || 0)) / total}%` },
          },
          minutesWords(t.standardMinutes),
        ),
        t.extraMinutes
          ? h(
              'span',
              { class: 'timebar-extra', style: { width: `${(100 * t.extraMinutes) / total}%` } },
              `+${t.extraMinutes}`,
            )
          : null,
      );
      const list = d.none
        ? h('p', {}, 'No special arrangements are recorded for you for this exam.')
        : h(
            'ul',
            { class: 'bullets' },
            d.arrangements.map((a) =>
              h('li', {}, typeof a === 'string' ? a : a.label || a.text || JSON.stringify(a)),
            ),
          );
      const answered = d.answered
        ? banner({
            kind: d.answered.outcome === 'correct' ? 'ok' : 'info',
            title:
              d.answered.outcome === 'correct'
                ? 'You said these are right'
                : 'You told us something is wrong',
            body: d.answered.note || `Recorded ${fmt.time(d.answered.at)}.`,
          })
        : null;
      const wrong = async () => {
        const area = h('textarea', {
          class: 'textarea',
          rows: 4,
          maxlength: 600,
          'aria-label': 'What is wrong?',
        });
        const m = modal({
          title: 'What is wrong?',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h('p', {}, 'Tell us what you were expecting. The examinations office will reply here.'),
            area,
          ),
          actions: [
            button({ label: 'Cancel', onClick: () => m.close() }),
            button({
              label: 'Send',
              variant: 'primary',
              onClick: async () => {
                try {
                  await api.post(`${ME(sid)}/arrangements`, {
                    outcome: 'incorrect',
                    note: area.value,
                  });
                  m.close();
                  toast('Sent to the examinations office.');
                  load();
                } catch (e) {
                  toastError(e);
                }
              },
            }),
          ],
        });
      };
      mount(
        host,
        answered,
        card({
          title: d.exam || 'This exam',
          body: h(
            'div',
            { class: 'stack stack-3' },
            list,
            h('h3', { class: 'h4' }, 'Your time'),
            bar,
            h(
              'dl',
              { class: 'kv' },
              h('dt', {}, 'Standard time'),
              h('dd', {}, minutesWords(t.standardMinutes)),
              h('dt', {}, 'Extra time'),
              h('dd', {}, t.extraMinutes ? minutesWords(t.extraMinutes) : 'None'),
              h('dt', {}, 'Your total'),
              h('dd', {}, minutesWords(t.totalMinutes)),
              h('dt', {}, 'If you started now, you would finish at'),
              h('dd', {}, h('strong', {}, endTimeText(t.ifStartedNowEndsAt))),
            ),
            t.fitsInWindow === false
              ? banner({
                  kind: 'warn',
                  title: 'Your time may not fit the exam window',
                  body: 'Starting now, your end time would be after the exam window closes. Tell the examinations office.',
                })
              : null,
          ),
        }),
        d.answered?.outcome === 'correct'
          ? h(
              'div',
              { class: 'cluster' },
              button({
                label: 'Continue',
                variant: 'primary',
                icon: 'arrow-right',
                onClick: () => navigate(pathTo(sid, 'identity')),
              }),
            )
          : h(
              'div',
              { class: 'cluster' },
              button({
                label: 'This is right',
                variant: 'primary',
                icon: 'check',
                onClick: async () => {
                  try {
                    await api.post(`${ME(sid)}/arrangements`, { outcome: 'correct' });
                    announce('Noted');
                    navigate(pathTo(sid, 'identity'));
                  } catch (e) {
                    toastError(e);
                  }
                },
              }),
              button({ label: 'Something is wrong', icon: 'alert-circle', onClick: wrong }),
            ),
      );
    };
    const load = () =>
      withLoading(
        host,
        () => api.get(`${ME(sid)}/arrangements`, { signal: ctx.signal }),
        (d) => {
          queueMicrotask(() => draw(d));
          return h('p', {}, 'Loading…');
        },
        { signal: ctx.signal },
      );
    load();
    return page;
  },
});

/* ───────────── FE-CAN-106 to 108: identity ───────────── */
route('/candidate/session/:sid/identity', {
  title: 'Check your identity',
  roles: ['candidate'],
  code: 'FE-CAN-106',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/identity' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'identity',
      title: 'Check your identity',
      lede: 'Take a clear photo with your student ID next to your face. A person checks it; no software decides.',
      body: host,
    });
    let stop = () => {};
    const load = async () => {
      stop();
      let status;
      let failure = { reasons: [], note: null };
      try {
        status = await api.get(`/v1/b8/me/sessions/${sid}/identity`, { signal: ctx.signal });
        failure = await api
          .get(`${ME(sid)}/identity/failure`, { quiet: true, signal: ctx.signal })
          .catch(() => failure);
      } catch (e) {
        mount(
          host,
          banner({ kind: 'bad', title: 'This did not load', body: explainError(e).message }),
        );
        return;
      }
      const state = status.state;
      const passed = state === 'passed';
      const reasons = failure.reasons?.length
        ? h(
            'div',
            { class: 'stack stack-2' },
            h('h3', { class: 'h4' }, 'What to change'),
            h(
              'ul',
              { class: 'bullets' },
              failure.reasons.map((r) => h('li', {}, h('strong', {}, r.title), ' ', r.advice)),
            ),
          )
        : null;
      const top = passed
        ? banner({
            kind: 'ok',
            title: 'Your identity is confirmed',
            body: 'Nothing more to do here.',
            actions: [
              button({
                label: 'Continue',
                variant: 'primary',
                size: 'sm',
                onClick: () => navigate(pathTo(sid, 'devices')),
              }),
            ],
          })
        : ['failed', 'rejected'].includes(state)
          ? banner({
              kind: 'warn',
              title: 'The photo could not be used',
              body: failure.note || 'You can take another photo. Here is what to change.',
            })
          : state === 'pending' || state === 'review'
            ? banner({
                kind: 'info',
                title: 'A person is checking your photo',
                body: 'Keep this page open. It updates by itself.',
              })
            : null;
      mount(host, top, reasons, passed ? null : captureCard(), passed ? null : helpCard(status));
      if (!passed) {
        const t = setInterval(async () => {
          try {
            const s = await api.get(`/v1/b8/me/sessions/${sid}/identity`, { quiet: true });
            if (s.state !== state) {
              clearInterval(t);
              load();
              page.refreshRail?.();
            }
          } catch {
            /* try next time */
          }
        }, 6000);
        stop = () => clearInterval(t);
      }
    };
    function captureCard() {
      const video = h('video', {
        class: 'g2-cam-video',
        autoplay: true,
        muted: true,
        playsinline: true,
        'aria-label': 'Your camera',
      });
      const outline = h('div', { class: 'cam-outline cam-oval', 'aria-hidden': 'true' });
      const frame = h('div', { class: 'g2-cam-frame cam-guided' }, video, outline);
      const live = h(
        'div',
        { class: 'stack stack-2', role: 'status', 'aria-live': 'polite' },
        h('p', { class: 'muted' }, 'Turn on the camera to begin.'),
      );
      let stream = null;
      let kind = 'face';
      let timer = null;
      let lastOk = false;
      let guide = null;
      const tips = h('ul', { class: 'bullets small' });
      const setKind = async (k) => {
        kind = k;
        outline.className = `cam-outline ${k === 'face' ? 'cam-oval' : 'cam-card'}`;
        try {
          guide = await api.get(`${ME(sid)}/identity/guide?kind=${k}`, { quiet: true });
          mount(
            tips,
            guide.tips.map((t) => h('li', {}, t)),
          );
        } catch {
          /* tips are optional */
        }
      };
      const take = button({
        label: 'Take photo',
        variant: 'primary',
        icon: 'camera',
        disabled: true,
        onClick: upload,
      });
      const start = button({
        label: 'Turn on camera',
        icon: 'video',
        onClick: async () => {
          try {
            const dev = await listDevices('videoinput');
            void dev;
            stream = await openStream({
              video: { width: { ideal: 1280 }, height: { ideal: 720 } },
              audio: false,
            });
            video.srcObject = stream;
            await video.play().catch(() => {});
            start.hidden = true;
            take.setDisabled?.(false);
            take.disabled = false;
            take.removeAttribute('disabled');
            timer = setInterval(assess, 1200);
          } catch (e) {
            const p = mediaProblem(e);
            mount(live, banner({ kind: 'warn', title: p.title, body: p.advice }));
          }
        },
      });
      let busy = false;
      async function assess() {
        if (busy || !stream) return;
        const m = frameMetrics(video);
        if (!m) return;
        busy = true;
        const areaPct = kind === 'face' ? 30 : 55; // the guide box covers this share of the frame; the page measures the frame, not the object
        try {
          const r = await api.post(
            `${ME(sid)}/identity/assess`,
            { kind, metrics: { ...m, areaPct, centreXPct: 50 } },
            { quiet: true },
          );
          lastOk = r.ok;
          outline.classList.toggle('is-good', r.ok);
          mount(
            live,
            r.ok
              ? h(
                  'p',
                  { class: 'ok-text' },
                  icon('check-circle', { size: 18 }),
                  ' This looks clear. Take the photo.',
                )
              : h(
                  'ul',
                  { class: 'bullets' },
                  r.reasons
                    .slice(0, 3)
                    .map((x) => h('li', {}, h('strong', {}, x.title), ' ', x.advice)),
                ),
          );
        } catch {
          /* keep the last message */
        } finally {
          busy = false;
        }
      }
      async function upload() {
        clearInterval(timer);
        take.setAttribute('aria-busy', 'true');
        try {
          mount(live, h('p', {}, 'Sending your photo…'));
          const canvas = document.createElement('canvas');
          canvas.width = Math.min(video.videoWidth || 640, 960);
          canvas.height = Math.round(
            (canvas.width * (video.videoHeight || 480)) / (video.videoWidth || 640),
          );
          canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
          const blob = await new Promise((r) => canvas.toBlob(r, 'image/jpeg', 0.85));
          const bytes = new Uint8Array(await blob.arrayBuffer());
          const ev = await api.post(`/v1/sessions/${sid}/evidence`, {
            kind: 'identity_image',
            source: 'browser_camera',
            mime: 'image/jpeg',
            expectedBytes: bytes.length,
            capturedAt: new Date().toISOString(),
          });
          await api.putRaw(`/v1/sessions/${sid}/evidence/${ev.id}?offset=0`, bytes);
          await api.post(`/v1/sessions/${sid}/evidence/${ev.id}/seal`, {});
          await api.post(`/v1/sessions/${sid}/identity/photo`, { evidenceId: ev.id });
          stopStream(stream);
          announce('Photo sent');
          mount(
            live,
            banner({
              kind: 'ok',
              title: 'Photo sent',
              body: 'A person will check it. This page updates by itself.',
            }),
          );
          setTimeout(load, 2500);
        } catch (e) {
          mount(
            live,
            banner({ kind: 'bad', title: 'The photo did not send', body: explainError(e).message }),
          );
          timer = setInterval(assess, 1200);
        } finally {
          take.removeAttribute('aria-busy');
        }
      }
      const toggle = h(
        'div',
        { class: 'seg', role: 'group', 'aria-label': 'What to show' },
        h(
          'button',
          {
            type: 'button',
            class: 'seg-btn is-on',
            'aria-pressed': 'true',
            onClick: (e) => {
              setKind('face');
              toggle.querySelectorAll('button').forEach((b) => {
                b.classList.toggle('is-on', b === e.currentTarget);
                b.setAttribute('aria-pressed', String(b === e.currentTarget));
              });
            },
          },
          'Face with ID',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'seg-btn',
            'aria-pressed': 'false',
            onClick: (e) => {
              setKind('id');
              toggle.querySelectorAll('button').forEach((b) => {
                b.classList.toggle('is-on', b === e.currentTarget);
                b.setAttribute('aria-pressed', String(b === e.currentTarget));
              });
            },
          },
          'ID card only',
        ),
      );
      setKind('face');
      ctx.onCleanup?.(() => {
        clearInterval(timer);
        stopStream(stream);
      });
      void lastOk;
      return card({
        title: 'Take your photo',
        body: h(
          'div',
          { class: 'stack stack-3' },
          toggle,
          frame,
          live,
          tips,
          h('div', { class: 'cluster' }, start, take),
        ),
      });
    }
    function helpCard(status) {
      const host2 = h('div', { class: 'stack stack-3' });
      const open = async () => {
        const subject = h('input', {
          class: 'input',
          type: 'text',
          maxlength: 120,
          value: 'I cannot get my photo accepted',
          'aria-label': 'Subject',
        });
        const body = h('textarea', {
          class: 'textarea',
          rows: 3,
          maxlength: 1500,
          placeholder: 'Tell the invigilator what is happening',
          'aria-label': 'Your message',
        });
        const m = modal({
          title: 'Ask for help with identity',
          body: h(
            'div',
            { class: 'stack stack-3' },
            h('label', { class: 'field-label' }, 'Subject', subject),
            h('label', { class: 'field-label' }, 'Message', body),
          ),
          actions: [
            button({ label: 'Cancel', onClick: () => m.close() }),
            button({
              label: 'Send',
              variant: 'primary',
              onClick: async () => {
                try {
                  await api.post(`${ME(sid)}/threads`, {
                    kind: 'identity_help',
                    subject: subject.value,
                    body: body.value,
                  });
                  m.close();
                  toast('Sent. A reply will appear here.');
                  loadThreads();
                } catch (e) {
                  toastError(e);
                }
              },
            }),
          ],
        });
      };
      const loadThreads = () =>
        withLoading(
          host2,
          () => api.get(`${ME(sid)}/threads?kind=identity_help`, { signal: ctx.signal }),
          (d) =>
            h(
              'div',
              { class: 'stack stack-4' },
              d.items.length
                ? d.items.map((t) =>
                    h(
                      'div',
                      { class: 'card card-pad stack stack-3' },
                      h(
                        'div',
                        { class: 'cluster between' },
                        h('strong', {}, t.subject),
                        chip(
                          t.status === 'open' ? 'waiting' : 'covered',
                          t.status === 'open'
                            ? 'Waiting for a reply'
                            : t.status === 'closed'
                              ? 'Closed'
                              : 'Answered',
                        ),
                      ),
                      threadView({
                        thread: t,
                        disabled: t.status === 'closed',
                        onRead: (x) => {
                          if (x.unread)
                            api.post(`${ME(sid)}/threads/${t.id}/read`, {}).catch(() => {});
                        },
                        onReply: (b) => api.post(`${ME(sid)}/threads/${t.id}/reply`, { body: b }),
                      }),
                    ),
                  )
                : h('p', { class: 'muted' }, 'No questions yet.'),
              h(
                'div',
                { class: 'cluster' },
                button({ label: 'Ask for help', icon: 'message', onClick: open }),
                button({
                  label: 'Show my identity another way',
                  icon: 'user-check',
                  onClick: () => alternate(),
                }),
              ),
            ),
          { signal: ctx.signal },
        );
      loadThreads();
      void status;
      return card({ title: 'I need help with identity', class: 'card-soft', body: host2 });
    }
    function alternate() {
      const detail = h('textarea', {
        class: 'textarea',
        rows: 4,
        maxlength: 600,
        'aria-label': 'Why another way is needed',
      });
      const m = modal({
        title: 'Another way to show identity',
        body: h(
          'div',
          { class: 'stack stack-3' },
          h(
            'p',
            {},
            'If a photo ID is hard to show, staff can offer a different route. Tell them why.',
          ),
          detail,
        ),
        actions: [
          button({ label: 'Cancel', onClick: () => m.close() }),
          button({
            label: 'Send request',
            variant: 'primary',
            onClick: async () => {
              try {
                await api.post(`/v1/sessions/${sid}/identity/manual`, { reason: detail.value });
                m.close();
                toast('Your request is with the invigilator.');
              } catch (e) {
                toastError(e);
              }
            },
          }),
        ],
      });
    }
    load();
    ctx.onCleanup?.(() => stop());
    return page;
  },
});

/* ───────────── FE-CAN-109: guided room scan ───────────── */
route('/candidate/session/:sid/room', {
  title: 'Room scan',
  roles: ['candidate'],
  code: 'FE-CAN-109',
  sample: { path: '/candidate/session/$SESSION_ID/room' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'room',
      title: 'Show your room',
      lede: 'Follow each step with your camera. Take your time. Nothing is judged by software.',
      body: host,
    });
    let stream = null;
    let index = 0;
    let countdown = null;
    const video = h('video', {
      class: 'g2-cam-video',
      autoplay: true,
      muted: true,
      playsinline: true,
      'aria-label': 'Your camera',
    });
    const cam = h('div', { class: 'g2-cam-frame' }, video);
    const stage = h('div', { class: 'stack stack-3' });
    const stepsHost = h('ol', { class: 'scan-steps' });
    let data = null;
    const draw = () => {
      const cur = data.steps[index];
      mount(
        stepsHost,
        data.steps.map((s, i) =>
          h(
            'li',
            {
              class: `scan-step ${s.status === 'done' ? 'is-done' : ''} ${i === index ? 'is-current' : ''}`,
            },
            h(
              'span',
              { class: 'rail-mark' },
              s.status === 'done' ? icon('check', { size: 14 }) : String(i + 1),
            ),
            h('span', {}, s.title, s.required ? '' : ' (optional)'),
          ),
        ),
      );
      if (data.complete) {
        mount(
          stage,
          banner({
            kind: 'ok',
            title: 'Room scan complete',
            body: 'You can go on.',
            actions: [
              button({
                label: 'Continue',
                variant: 'primary',
                size: 'sm',
                onClick: () => navigate(pathTo(sid, 'waiting')),
              }),
              button({ label: 'Do it again', size: 'sm', onClick: reset }),
            ],
          }),
        );
        return;
      }
      if (!cur) return;
      const secs = h(
        'span',
        { class: 'big-num', role: 'timer', 'aria-live': 'off' },
        String(cur.seconds),
      );
      const doneBtn = button({
        label: 'Done with this step',
        variant: 'primary',
        icon: 'check',
        disabled: true,
        onClick: () => mark(cur, 'done'),
      });
      mount(
        stage,
        h('h2', { class: 'h3' }, `Step ${index + 1} of ${data.steps.length}: ${cur.title}`),
        h('p', {}, cur.instruction),
        h(
          'div',
          { class: 'cluster' },
          h('span', { class: 'muted' }, 'Keep going for'),
          secs,
          h('span', { class: 'muted' }, 'seconds'),
        ),
        h(
          'div',
          { class: 'cluster' },
          doneBtn,
          !cur.required
            ? button({
                label: 'Skip this step',
                icon: 'arrow-right',
                onClick: () => mark(cur, 'skipped'),
              })
            : null,
          index > 0
            ? button({
                label: 'Back',
                icon: 'arrow-left',
                onClick: () => {
                  index -= 1;
                  draw();
                },
              })
            : null,
        ),
      );
      let left = cur.seconds;
      clearInterval(countdown);
      countdown = setInterval(() => {
        left -= 1;
        secs.textContent = String(Math.max(0, left));
        if (left <= 0) {
          clearInterval(countdown);
          doneBtn.setDisabled?.(false);
          doneBtn.disabled = false;
          doneBtn.removeAttribute('disabled');
          announce('You can press Done');
        }
      }, 1000);
    };
    async function mark(step, status) {
      try {
        data = await api.post(`${ME(sid)}/room-scan`, { stepKey: step.key, status });
        index = Math.min(data.steps.length - 1, index + 1);
        const firstTodo = data.steps.findIndex((s) => s.status === 'todo');
        if (firstTodo >= 0) index = firstTodo;
        draw();
        page.refreshRail?.();
      } catch (e) {
        toastError(e);
      }
    }
    async function reset() {
      try {
        await api.del(`${ME(sid)}/room-scan`);
        await load();
        index = 0;
        draw();
        page.refreshRail?.();
      } catch (e) {
        toastError(e);
      }
    }
    async function load() {
      data = await api.get(`${ME(sid)}/room-scan`, { signal: ctx.signal });
      const t = data.steps.findIndex((s) => s.status === 'todo');
      index = t < 0 ? 0 : t;
    }
    const startCam = button({
      label: 'Turn on camera',
      icon: 'video',
      onClick: async () => {
        try {
          stream = await openStream({ video: true, audio: false });
          video.srcObject = stream;
          await video.play().catch(() => {});
          startCam.hidden = true;
        } catch (e) {
          const p = mediaProblem(e);
          toast(`${p.title}. ${p.advice}`, { kind: 'bad' });
        }
      },
    });
    if (!mediaSupported())
      mount(
        host,
        banner({
          kind: 'bad',
          title: 'This browser cannot use the camera',
          body: 'Open this page in an up-to-date Chrome, Edge or Firefox.',
        }),
      );
    else
      withLoading(
        host,
        async () => {
          await load();
          return data;
        },
        () => {
          queueMicrotask(draw);
          return h(
            'div',
            { class: 'scan-layout' },
            h('div', { class: 'stack stack-3' }, cam, startCam),
            h('div', { class: 'stack stack-4' }, stage, stepsHost),
          );
        },
        { signal: ctx.signal },
      );
    ctx.onCleanup?.(() => {
      clearInterval(countdown);
      stopStream(stream);
    });
    return page;
  },
});
void sleep;
void meter;
void confirmDialog;
void card;
void ME;
void G2;
void chip;
