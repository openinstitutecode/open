// Batch G2, preparation part C: second camera, Safe Exam Browser and the waiting room.
// FE-CAN-118 to 124. These pages replace the thinner G1 pages at the same addresses.
import { h, route, api, navigate, fmt, mount, poll, explainError, sleep } from './g1-core.js';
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
  countdown,
} from './g1-ui.js';
// The diagram arrives as SVG text. It is parsed as SVG (never as HTML) and stripped of anything that can run: scripts, foreignObject, event
// handler attributes and javascript: links.
function safeSvg(text) {
  const doc = new DOMParser().parseFromString(String(text), 'image/svg+xml');
  const root = doc.documentElement;
  if (!root || root.nodeName.toLowerCase() !== 'svg' || doc.getElementsByTagName('parsererror').length) return document.createTextNode('');
  for (const el of [...root.querySelectorAll('script, foreignObject, iframe, object, embed')]) el.remove();
  for (const el of [root, ...root.querySelectorAll('*')]) {
    for (const at of [...el.attributes]) {
      if (/^on/i.test(at.name) || (/^(xlink:)?href$/i.test(at.name) && /^\s*javascript:/i.test(at.value))) el.removeAttribute(at.name);
    }
  }
  return document.importNode(root, true);
}
import { qrNode } from '/client/qr.js';
import {
  sessionApi,
  pathTo,
  workspace,
  withLoading,
  browserInfo,
  meter,
  sectionCard,
  endTimeText,
  clockText,
  threadView,
} from './g2-kit.js';

const ME = (sid) => sessionApi(sid);
const B8 = (sid) => `/v1/b8/me/sessions/${sid}`;

/* ───────────── FE-CAN-118 to 120: second camera ───────────── */
const STAGES = {
  not_needed: ['neutral', 'Not used for this exam'],
  not_paired: ['warn', 'No phone connected'],
  waiting_for_phone: ['info', 'Waiting for your phone'],
  paired: ['ok', 'Phone connected'],
  lost: ['bad', 'Phone disconnected'],
  finished: ['neutral', 'Exam finished'],
};

/** A very small picture the phone sent, drawn as coloured cells, so the candidate can see roughly what the exam will see. */
function miniPicture(mini) {
  if (!mini?.values?.length) return null;
  const cols = mini.columns || 16;
  const rows = mini.rows || 9;
  const canvas = h('canvas', {
    class: 'mini-picture',
    width: cols * 12,
    height: rows * 12,
    role: 'img',
    'aria-label': 'A rough picture of what the phone sees',
  });
  const g = canvas.getContext('2d');
  mini.values.forEach((v, i) => {
    const x = (i % cols) * 12;
    const y = Math.floor(i / cols) * 12;
    const level = Math.max(0, Math.min(255, Math.round(v)));
    g.fillStyle = `rgb(${level},${level},${level})`;
    g.fillRect(x, y, 12, 12);
  });
  return canvas;
}

route('/candidate/session/:sid/pair', {
  title: 'Connect your phone',
  roles: ['candidate'],
  code: 'FE-CAN-118',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/pair' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'pair',
      title: 'Connect your phone',
      lede: 'Some exams use your phone as a second camera. It sees your desk and your hands, never your screen.',
      body: host,
    });
    const pairingBase = `${B8(sid)}/secondary/pairing`;
    let shown = null; // the code and link are held only on this page, only while they work
    let latest = null;

    const stageChip = (d) => {
      const [kind, text] = STAGES[d.stage] || ['neutral', fmt.words(d.stage)];
      return h(
        'div',
        { class: 'cluster' },
        chip(kind, text),
        d.required ? chip('warn', 'Required for this exam') : chip('info', 'Optional'),
      );
    };

    /* the code, big enough to read across a desk, with the manual code for phones that cannot scan */
    function codeCard(info, d) {
      const secondsLeft = d.code?.secondsLeft ?? 0;
      const box = h('div', {
        class: 'qr-box qr-large',
        role: 'img',
        'aria-label': 'QR code. Scan it with your phone camera to connect it.',
      });
      box.replaceChildren(qrNode(info.url, {
        scale: 9,
        margin: 3,
        label: 'QR code to connect your phone',
      }));
      const manual = info.manualCode || info.code || null;
      return card({
        title: 'Scan with your phone',
        subtitle: d.code?.active
          ? `Stops working in ${secondsLeft} seconds`
          : 'This code has expired. Show a new one.',
        body: h(
          'div',
          { class: 'pair-grid' },
          d.code?.active ? box : null,
          h(
            'div',
            { class: 'stack stack-3' },
            h(
              'ol',
              { class: 'steps steps-large' },
              (info.steps || []).map((s) => h('li', {}, s)),
            ),
            manual
              ? h(
                  'div',
                  { class: 'stack stack-1' },
                  h('p', { class: 'small muted' }, 'Cannot scan? Type this code on your phone.'),
                  h(
                    'p',
                    {
                      class: 'manual-code mono',
                      'aria-label': `Code ${String(manual).split('').join(' ')}`,
                    },
                    String(manual),
                  ),
                )
              : null,
            info.note ? h('p', { class: 'small muted' }, info.note) : null,
          ),
        ),
      });
    }

    /* FE-CAN-119 where to put the phone, drawn as a picture */
    function placementCard(pv) {
      if (!pv?.guide && !pv?.diagramSvg) return null;
      const picture = h('div', {
        class: 'placement-picture',
        role: 'img',
        'aria-label': 'Diagram showing where to put the phone',
      });
      if (pv.diagramSvg) picture.replaceChildren(safeSvg(pv.diagramSvg));
      const g = pv.guide || {};
      const lines = Array.isArray(g) ? g : g.steps || g.points || [];
      return card({
        title: 'Where to put the phone',
        subtitle: pv.approvedArea ? `The camera should see: ${pv.approvedArea}` : undefined,
        body: h(
          'div',
          { class: 'pair-grid' },
          picture,
          h(
            'ul',
            { class: 'bullets bullets-large' },
            lines.map((l) => h('li', {}, typeof l === 'string' ? l : l.text || l.label || '')),
          ),
        ),
      });
    }

    /* FE-CAN-120 what the phone sees, its battery and the confirmation */
    function previewCard(pv, health) {
      if (!pv || pv.mode === 'off' || !pv.device) return null;
      const m = pv.measurement;
      const battery = health?.known
        ? h(
            'div',
            { class: `battery battery-${health.state}` },
            icon('zap', { size: 16 }),
            h('span', {}, health.message),
            health.level !== null
              ? meter({
                  value: health.level,
                  max: 100,
                  label: `Phone battery ${health.level} percent`,
                  tone: health.state === 'low' ? 'bad' : health.state === 'watch' ? 'warn' : 'ok',
                })
              : null,
          )
        : h(
            'div',
            { class: 'battery battery-watch' },
            icon('zap', { size: 16 }),
            h(
              'span',
              {},
              health?.message ||
                'The phone has not told us its battery level. Plug it in to be safe.',
            ),
          );
      const confirmed = pv.confirmation?.you;
      const confirm = button({
        label: confirmed ? 'You confirmed this view' : 'My desk and hands are in view',
        variant: 'primary',
        icon: 'check',
        disabled: !pv.canConfirm || confirmed,
        onClick: async () => {
          try {
            await api.post(`${B8(sid)}/secondary/preview/confirm`, { areaVisible: true });
            announce('View confirmed');
            toast('Thank you.');
            refresh();
            page.refreshRail?.();
          } catch (e) {
            toastError(e);
          }
        },
      });
      return card({
        title: 'What the phone sees',
        subtitle: pv.device.label,
        body: h(
          'div',
          { class: 'pair-grid' },
          h(
            'div',
            { class: 'stack stack-2' },
            miniPicture(m?.miniPreview) ||
              h('p', { class: 'muted' }, 'Waiting for the first picture from your phone.'),
            m
              ? h(
                  'p',
                  { class: 'small muted' },
                  `${m.width}×${m.height}${m.fps ? `, ${Math.round(m.fps)} pictures a second` : ''}. Updated ${m.ageSec} seconds ago.`,
                )
              : null,
          ),
          h(
            'div',
            { class: 'stack stack-3' },
            m?.problems?.length
              ? banner({
                  kind: 'warn',
                  title: 'The phone’s view needs a change',
                  body: m.problems.join(' '),
                })
              : banner({
                  kind: pv.canConfirm ? 'ok' : 'info',
                  title: pv.canConfirm ? 'The view looks good' : 'Checking the view',
                  body: pv.message,
                }),
            battery,
            pv.confirmation?.rejectedByStaff
              ? banner({
                  kind: 'warn',
                  title: 'The invigilator asked you to adjust the phone',
                  body: 'Move it until the approved area is in view, then confirm again.',
                })
              : null,
            confirm,
          ),
        ),
      });
    }

    function draw(d, pv, health, { reload }) {
      latest = d;
      if (d.stage === 'not_needed')
        return banner({
          kind: 'info',
          title: 'This exam does not use a second camera',
          body: d.message,
        });
      if (d.stage !== 'waiting_for_phone') shown = null;
      const actions = h(
        'div',
        { class: 'cluster' },
        d.canCreateCode
          ? button({
              label: d.stage === 'waiting_for_phone' ? 'Show a new code' : 'Show pairing code',
              variant: 'primary',
              icon: 'phone',
              onClick: () => makeCode(d.stage !== 'not_paired'),
            })
          : null,
        d.device ? button({ label: 'Disconnect this phone', onClick: disconnect }) : null,
        d.stage === 'paired'
          ? h('a', { class: 'btn btn-secondary', href: `#${pathTo(sid, 'seb')}` }, 'Next')
          : null,
      );
      void reload;
      return h(
        'div',
        { class: 'stack stack-5' },
        stageChip(d),
        banner({
          kind: d.stage === 'lost' ? 'warn' : 'info',
          title: d.message,
          body: d.previousDevice ? `Last connected: ${d.previousDevice.label}` : '',
        }),
        d.device
          ? card({
              title: 'Connected phone',
              body: h(
                'dl',
                { class: 'kv' },
                h('dt', {}, 'Phone'),
                h('dd', {}, d.device.label),
                h('dt', {}, 'Connected since'),
                h('dd', {}, fmt.dateTime(d.device.since)),
              ),
            })
          : null,
        shown ? codeCard(shown, d) : null,
        actions,
        d.device ? previewCard(pv, health) : null,
        placementCard(pv),
      );
    }

    const history = h('div', {});
    async function makeCode(replace) {
      try {
        shown = await api.post(pairingBase, { replace });
        toast('Code ready. Scan it with your phone.');
        refresh();
      } catch (e) {
        toastError(e);
      }
    }
    async function disconnect() {
      const ok = await confirmDialog({
        title: 'Disconnect your phone?',
        consequence:
          'The second camera stops. If this exam needs it, you will have to connect it again to continue.',
        confirmLabel: 'Disconnect',
      });
      if (!ok) return;
      try {
        const r = await api.post(`${pairingBase}/remove`, {});
        toast(r.message || 'Disconnected.');
        refresh();
      } catch (e) {
        toastError(e);
      }
    }
    let reloadRef = null;
    async function load() {
      const [d, pv, health] = await Promise.all([
        api.get(pairingBase, { signal: ctx.signal, quiet: true }),
        api
          .get(`${B8(sid)}/secondary/preview`, { signal: ctx.signal, quiet: true })
          .catch(() => null),
        api.get(`${ME(sid)}/phone-health`, { signal: ctx.signal, quiet: true }).catch(() => null),
      ]);
      return { d, pv, health };
    }
    function refresh() {
      reloadRef?.();
    }
    reloadRef = withLoading(host, load, ({ d, pv, health }, opts) => draw(d, pv, health, opts), {
      signal: ctx.signal,
    });
    poll(
      async () => {
        try {
          const { d, pv, health } = await load();
          mount(host, draw(d, pv, health, { reload: refresh }));
        } catch {
          /* the page stays as it was */
        }
      },
      4000,
      { signal: ctx.signal, immediate: false },
    );
    withLoading(
      history,
      () => api.get(`${pairingBase}/history`, { signal: ctx.signal, quiet: true }),
      (d) =>
        d.items?.length
          ? sectionCard(
              'What happened with the phone',
              h(
                'ul',
                { class: 'plain-list' },
                d.items.map((i) =>
                  h(
                    'li',
                    { class: 'cluster between' },
                    h('span', {}, fmt.words(i.action)),
                    h('span', { class: 'small muted' }, fmt.time(i.at)),
                  ),
                ),
              ),
            )
          : h('span', {}),
      { signal: ctx.signal },
    );
    page.querySelector('.workspace-main').append(history);
    void latest;
    return page;
  },
});

/* ───────────── FE-CAN-121: Safe Exam Browser ───────────── */
const OS_CHOICES = [
  ['windows', 'Windows'],
  ['macos', 'Mac'],
  ['ios', 'iPad / iPhone'],
];

route('/candidate/session/:sid/seb', {
  title: 'Safe Exam Browser',
  roles: ['candidate'],
  code: 'FE-CAN-121',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/seb' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'seb',
      title: 'Safe Exam Browser',
      lede: 'This exam opens only inside Safe Exam Browser. Open this page from it and press Check now.',
      body: host,
    });
    const detected = browserInfo();
    let os = detected.os === 'mac' ? 'macos' : detected.os === 'ios' ? 'ios' : 'windows';
    const stepsHost = h('div', {});
    const launchHost = h('div', {});

    const loadSteps = () =>
      withLoading(
        stepsHost,
        () => api.get(`${B8(sid)}/seb/instructions?os=${os}`, { signal: ctx.signal }),
        (d) => {
          const steps = d.steps || d.install || [];
          const rules = d.rules || d.examRules || [];
          return h(
            'div',
            { class: 'stack stack-3' },
            h(
              'ol',
              { class: 'steps' },
              steps.map((s) => h('li', {}, typeof s === 'string' ? s : s.text || s.title)),
            ),
            rules.length
              ? h(
                  'div',
                  {},
                  h('h4', { class: 'h4' }, 'Rules for this exam'),
                  h(
                    'ul',
                    { class: 'bullets' },
                    rules.map((r) => h('li', {}, typeof r === 'string' ? r : r.text)),
                  ),
                )
              : null,
          );
        },
        { signal: ctx.signal },
      );

    const loadLaunch = () =>
      withLoading(
        launchHost,
        () => api.get(`${B8(sid)}/seb/launch`, { signal: ctx.signal }),
        (d) => {
          const links = Object.entries(d).filter(
            ([, v]) => typeof v === 'string' && /^(https?|sebs?):\/\//i.test(v),
          );
          return h(
            'div',
            { class: 'stack stack-3' },
            h(
              'p',
              { class: 'muted' },
              d.message || 'Open the first link on the computer you will sit the exam on.',
            ),
            h(
              'ul',
              { class: 'plain-list' },
              links.map(([k, v], i) =>
                h(
                  'li',
                  {},
                  h(
                    'a',
                    {
                      class: i === 0 ? 'btn btn-primary' : 'btn btn-secondary',
                      href: v,
                      rel: 'noopener',
                    },
                    fmt.words(k),
                  ),
                ),
              ),
            ),
          );
        },
        { signal: ctx.signal },
      );

    let extrasLoaded = false;
    const draw = (s, { reload }) => {
      extra.hidden = !s.required;
      if (s.required && !extrasLoaded) {
        extrasLoaded = true;
        loadSteps();
        loadLaunch();
      }
      if (!s.required)
        return banner({
          kind: 'ok',
          title: 'You do not need Safe Exam Browser',
          body: s.message,
          actions: [
            button({
              label: 'Continue',
              size: 'sm',
              variant: 'primary',
              onClick: () => navigate(pathTo(sid, 'room')),
            }),
          ],
        });
      const check = button({
        label: 'Check now',
        variant: 'primary',
        icon: 'shield',
        onClick: async () => {
          check.setLoading?.(true, 'Checking…');
          try {
            const r = await api.post(`${B8(sid)}/seb/verify`, {});
            announce(r.ok ? 'Safe Exam Browser verified' : 'Safe Exam Browser not detected');
            toast(r.message || (r.ok ? 'Verified.' : 'Not detected.'), {
              kind: r.ok ? 'ok' : 'bad',
            });
            reload();
            page.refreshRail?.();
          } catch (e) {
            toastError(e);
          } finally {
            check.setLoading?.(false);
          }
        },
      });
      const state = {
        verified: ['ok', 'Verified'],
        failed: ['bad', 'Not detected'],
        not_checked: ['waiting', 'Not checked yet'],
      }[s.state] || ['neutral', s.state];
      const fix = s.last?.guidance;
      const fixLines = !fix
        ? []
        : Array.isArray(fix)
          ? fix
          : fix.steps || [fix.message || fix.text || String(fix)];
      return h(
        'div',
        { class: 'stack stack-5' },
        h(
          'div',
          { class: 'cluster' },
          chip(state[0], state[1]),
          s.minimumVersion ? chip('info', `Version ${s.minimumVersion} or newer`) : null,
          s.supportedSystems?.length ? chip('neutral', s.supportedSystems.join(', ')) : null,
        ),
        banner({
          kind: state[0] === 'bad' ? 'warn' : state[0] === 'ok' ? 'ok' : 'info',
          title: s.message,
          body: s.note,
        }),
        s.state === 'failed' && fixLines.length
          ? sectionCard(
              'How to fix it',
              h(
                'ol',
                { class: 'steps' },
                fixLines.map((l) => h('li', {}, l)),
              ),
            )
          : null,
        h(
          'div',
          { class: 'cluster' },
          check,
          s.state === 'verified'
            ? h('a', { class: 'btn btn-secondary', href: `#${pathTo(sid, 'room')}` }, 'Next')
            : null,
          s.supportOffered
            ? button({
                label: 'I have a problem',
                icon: 'life-buoy',
                onClick: () => navigate(pathTo(sid, 'help')),
              })
            : null,
        ),
        s.attemptsLeft <= 2
          ? banner({
              kind: 'warn',
              title: `${s.attemptsLeft} checks left for now`,
              body: 'You can only check a few times in ten minutes. Make sure Safe Exam Browser is open before you press the button.',
            })
          : null,
      );
    };

    const osPicker = h(
      'div',
      { class: 'seg', role: 'group', 'aria-label': 'Your computer' },
      OS_CHOICES.map(([value, label]) =>
        h(
          'button',
          {
            type: 'button',
            class: `seg-btn ${value === os ? 'is-on' : ''}`,
            'aria-pressed': String(value === os),
            onClick: (e) => {
              os = value;
              osPicker.querySelectorAll('button').forEach((b) => {
                b.classList.toggle('is-on', b === e.currentTarget);
                b.setAttribute('aria-pressed', String(b === e.currentTarget));
              });
              loadSteps();
            },
          },
          label,
        ),
      ),
    );
    const statusHost = h('div', {});
    withLoading(statusHost, () => api.get(`${B8(sid)}/seb`, { signal: ctx.signal }), draw, {
      signal: ctx.signal,
    });
    const extra = h(
      'div',
      { class: 'stack stack-5' },
      sectionCard('Install and start it', osPicker, stepsHost),
      sectionCard('Start the exam in Safe Exam Browser', launchHost),
    );
    extra.hidden = true;
    mount(host, statusHost, extra);
    return page;
  },
});

/* ───────────── FE-CAN-122 to 124: waiting room ───────────── */
const LAST_MINUTE = [
  ['Phone on silent and put away (a second-camera phone stays plugged in)', 'phone'],
  ['Notes, books and papers removed unless the exam allows them', 'file'],
  ['Water within reach, and you have been to the toilet', 'heart'],
  ['Charger plugged in', 'zap'],
  ['Door closed and everyone told not to come in', 'home'],
  ['Programs and notifications closed', 'monitor'],
];

route('/candidate/session/:sid/waiting', {
  title: 'Waiting room',
  roles: ['candidate'],
  code: 'FE-CAN-122',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/waiting' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'waiting',
      title: 'The waiting room',
      lede: 'Everything is in place. Stay on this page. You will be moved into the exam when it starts.',
      body: host,
    });
    let status = null;
    let serverOffset = 0;
    let tickTimer = null;
    let starting = false;
    const clockHost = h('div', { class: 'wait-clock' });
    const queueHost = h('div', {});
    const readyHost = h('div', {});
    const remindersHost = h('div', {});
    const msgHost = h('div', {});

    /* FE-CAN-123: countdown using the server's clock, so a wrong computer clock cannot make it lie */
    function drawClock() {
      if (!status?.exam) return;
      const opensAt = status.exam.opensAt ? new Date(status.exam.opensAt).getTime() : null;
      const now = Date.now() + serverOffset;
      const left = opensAt ? opensAt - now : 0;
      if (left > 0) {
        mount(
          clockHost,
          h('p', { class: 'eyebrow' }, 'The exam opens in'),
          h('p', { class: 'wait-time', role: 'timer', 'aria-live': 'off' }, clockText(left)),
          h(
            'p',
            { class: 'muted' },
            `at ${endTimeText(status.exam.opensAt)} · ${status.exam.title}`,
          ),
        );
      } else
        mount(
          clockHost,
          h('p', { class: 'eyebrow' }, 'The exam is open'),
          h('p', { class: 'wait-time' }, 'Ready when you are'),
          h('p', { class: 'muted' }, status.exam.title),
        );
    }

    function drawQueue() {
      const q = status.queue;
      mount(
        queueHost,
        card({
          body: h(
            'div',
            { class: 'stack stack-3' },
            q.position
              ? h(
                  'div',
                  { class: 'cluster between wrap' },
                  h(
                    'div',
                    {},
                    h('p', { class: 'eyebrow' }, 'Your place'),
                    h('p', { class: 'big-num' }, `${q.position} of ${q.total}`),
                  ),
                  h(
                    'p',
                    { class: 'muted' },
                    q.ahead === 0
                      ? 'You are next.'
                      : `${q.ahead} ${q.ahead === 1 ? 'person is' : 'people are'} ahead of you.`,
                  ),
                )
              : null,
            status.clockWarning
              ? banner({
                  kind: 'info',
                  title: 'Your computer clock is off',
                  body: status.clockWarning,
                })
              : null,
            h(
              'p',
              { class: 'calm' },
              'There is nothing you need to do. If you see this page, you are in the right place.',
            ),
          ),
        }),
      );
    }

    /* FE-CAN-124 the last-minute list and the Ready button */
    function drawReady(prep) {
      const ticks = new Set();
      const ready = prep?.next === null || prep?.percent === 100;
      const btn = button({
        label: 'I am ready',
        variant: 'primary',
        size: 'lg',
        icon: 'check',
        disabled: true,
        onClick: confirmReady,
      });
      const boxes = LAST_MINUTE.map(([text, ic], i) => {
        const input = h('input', {
          type: 'checkbox',
          id: `lm-${i}`,
          onChange: () => {
            if (input.checked) ticks.add(i);
            else ticks.delete(i);
            btn.setDisabled(ticks.size !== LAST_MINUTE.length || !ready);
          },
        });
        return h(
          'label',
          { class: 'check-row', for: `lm-${i}` },
          input,
          icon(ic, { size: 18 }),
          h('span', {}, text),
        );
      });
      mount(
        readyHost,
        sectionCard(
          'Before you start',
          h('div', { class: 'stack stack-2' }, boxes),
          !ready && prep?.next
            ? banner({
                kind: 'warn',
                title: 'Something is not finished',
                body: prep.next.label,
                actions: [
                  h(
                    'a',
                    { class: 'btn btn-primary btn-sm', href: `#${prep.next.path}` },
                    'Go there',
                  ),
                ],
              })
            : null,
          btn,
        ),
      );
    }
    async function confirmReady() {
      try {
        const r = await api.post(`${B8(sid)}/ready`, {});
        announce('You are marked ready');
        toast(r.message || 'You are marked ready.');
        refresh();
      } catch (e) {
        toastError(e);
      }
    }

    function drawReminders() {
      mount(
        remindersHost,
        sectionCard(
          'While you wait',
          h(
            'ul',
            { class: 'bullets' },
            (status.reminders || []).map((r) => h('li', {}, r)),
          ),
          h(
            'div',
            { class: 'cluster' },
            button({
              label: 'I have a problem',
              icon: 'life-buoy',
              onClick: () => navigate(pathTo(sid, 'help')),
            }),
            button({
              label: 'Ask the invigilator',
              icon: 'message',
              onClick: () => navigate(pathTo(sid, 'help')),
            }),
          ),
        ),
      );
    }

    async function startCountdown() {
      if (starting) return;
      starting = true;
      for (let n = 3; n > 0; n -= 1) {
        mount(
          clockHost,
          h('p', { class: 'eyebrow' }, 'Starting'),
          h('p', { class: 'wait-time' }, String(n)),
        );
        announce(String(n));
        await sleep(1000);
      }
      navigate(pathTo(sid, 'exam'));
    }

    async function refresh() {
      try {
        const t0 = Date.now();
        status = await api.get(`${ME(sid)}/waiting?clientNow=${t0}`, {
          signal: ctx.signal,
          quiet: true,
        });
        serverOffset = status.serverNowMs - Math.round((t0 + Date.now()) / 2);
        const prep = await api
          .get(`${ME(sid)}/prep`, { signal: ctx.signal, quiet: true })
          .catch(() => null);
        if (['active', 'paused'].includes(status.state)) {
          startCountdown();
          return;
        }
        drawClock();
        drawQueue();
        drawReady(prep);
        drawReminders();
        if (status.state === 'admitted')
          mount(
            msgHost,
            banner({
              kind: 'ok',
              title: 'You were let in',
              body: 'The exam starts at the time shown. Stay here.',
            }),
          );
        else mount(msgHost, h('span', {}));
      } catch (e) {
        mount(
          msgHost,
          banner({
            kind: 'warn',
            title: 'We could not reach the server just now',
            body: `${explainError(e).message} This page keeps trying.`,
          }),
        );
      }
    }
    mount(host, msgHost, card({ body: clockHost }), queueHost, readyHost, remindersHost);
    refresh();
    poll(refresh, 5000, { signal: ctx.signal, immediate: false });
    tickTimer = setInterval(drawClock, 1000);
    ctx.onCleanup?.(() => clearInterval(tickTimer));
    return page;
  },
});

void countdown;
void threadView;
