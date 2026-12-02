// Batch G2, preparation part B: equipment hub, camera, microphone, screen sharing, network test and the preflight summary.
// FE-CAN-110 to 117. Measurements are taken in the browser; the server judges them and says what to change.
import { h, route, api, navigate, fmt, mount, explainError, sleep, local } from './g1-core.js';
import { icon } from './g1-icons.js';
import { button, banner, card, chip, toast, toastError, announce } from './g1-ui.js';
import {
  sessionApi,
  pathTo,
  workspace,
  withLoading,
  mediaProblem,
  openStream,
  stopStream,
  frameMetrics,
  listDevices,
  audioMeter,
  mediaSupported,
  browserInfo,
  meter,
  sectionCard,
  statusPill,
} from './g2-kit.js';

const ME = (sid) => sessionApi(sid);
const osName = () => {
  const o = browserInfo().os;
  return o === 'mac' ? 'macos' : o;
};
const deviceKey = (sid, kind) => `g2.device.${sid}.${kind}`;

/** A small list of "what each check does", reused on the hub and the preflight summary. */
const CHECKS = [
  {
    key: 'camera',
    title: 'Camera',
    icon: 'camera',
    text: 'Light, sharpness and where your face sits in the picture.',
  },
  {
    key: 'microphone',
    title: 'Microphone',
    icon: 'mic',
    text: 'Say a sentence and see that sound is arriving.',
  },
  {
    key: 'screen',
    title: 'Screen sharing',
    icon: 'monitor',
    text: 'Practise sharing your whole screen.',
  },
  {
    key: 'network',
    title: 'Connection',
    icon: 'wifi',
    text: 'Speed, delay and how steady your internet is.',
  },
  {
    key: 'preflight',
    title: 'Summary',
    icon: 'check-square',
    text: 'Everything in one list, with a link to fix each thing.',
  },
];

/* ───────────── equipment hub ───────────── */
route('/candidate/session/:sid/devices', {
  title: 'Check your equipment',
  roles: ['candidate'],
  code: 'FE-CAN-110',
  replaces: true,
  sample: { path: '/candidate/session/$SESSION_ID/devices' },
  render(ctx) {
    const sid = ctx.params.sid;
    const grid = h('div', { class: 'tile-grid' });
    const page = workspace({
      sid,
      active: 'devices',
      title: 'Check your equipment',
      lede: 'Work through these five. Each one is short. You can do them in any order.',
      body: grid,
    });
    const draw = (sum) => {
      const status = new Map((sum?.items || []).map((i) => [i.id, i]));
      const map = {
        camera: 'camera_preview',
        microphone: 'preflight',
        screen: 'preflight',
        network: 'preflight',
        preflight: null,
      };
      mount(
        grid,
        CHECKS.map((c) => {
          const ref = status.get(map[c.key]);
          const done = ref && ref.status === 'pass' && c.key === 'camera';
          return h(
            'a',
            { class: 'g2-tile', href: `#${pathTo(sid, c.key)}` },
            h('span', { class: 'tile-icon' }, icon(c.icon, { size: 22 })),
            h(
              'span',
              { class: 'tile-body' },
              h('strong', {}, c.title),
              h('span', { class: 'small muted' }, c.text),
            ),
            done
              ? chip('covered', 'Done')
              : h('span', { class: 'tile-go' }, icon('chevron-right', { size: 18 })),
          );
        }),
      );
    };
    draw(null);
    api
      .get(`${ME(sid)}/preflight`, { quiet: true, signal: ctx.signal })
      .then(draw)
      .catch(() => {});
    return page;
  },
});

/* ───────────── FE-CAN-110, 111: camera ───────────── */
const CAMERA_FAULTS = [
  [
    'The picture is black',
    [
      'Open the shutter or privacy cover on the lens.',
      'Close other programs that use the camera (video calls, other tabs).',
      'Unplug and plug in a USB camera, then press Try again.',
    ],
  ],
  [
    'The picture is frozen',
    ['Close the page and open it again.', 'Restart the browser.', 'Try another USB port.'],
  ],
  [
    'The picture is blurry',
    [
      'Wipe the lens with a soft cloth.',
      'Move back a little and let it focus.',
      'Add more light in front of you.',
    ],
  ],
  [
    'My face is dark',
    ['Turn on a light in front of you.', 'Face a window rather than having it behind you.'],
  ],
  [
    'I have two cameras',
    [
      'Choose the one on top of your screen from the list.',
      'Choose a different one if the picture is wrong.',
    ],
  ],
];

route('/candidate/session/:sid/camera', {
  title: 'Camera check',
  roles: ['candidate'],
  code: 'FE-CAN-110',
  sample: { path: '/candidate/session/$SESSION_ID/camera' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'devices',
      title: 'Camera check',
      lede: 'Choose your camera and see how you look. This preview stays on your computer.',
      body: host,
    });
    let stream = null;
    let timer = null;

    const video = h('video', {
      class: 'g2-cam-video',
      autoplay: true,
      muted: true,
      playsinline: true,
      'aria-label': 'Your camera preview. It stays on your device.',
    });
    const frame = h('div', { class: 'g2-cam-frame' }, video);
    const select = h('select', {
      class: 'select',
      'aria-label': 'Which camera',
      onChange: () => start(select.value),
    });
    const quality = h('div', { class: 'stack stack-2', role: 'status', 'aria-live': 'polite' });
    const trouble = h('div', { class: 'stack stack-3' });
    const confirmBtn = button({
      label: 'My camera looks fine',
      variant: 'primary',
      icon: 'check',
      disabled: true,
      onClick: saveOk,
    });

    function judge(m) {
      const rows = [];
      const add = (ok, good, bad) =>
        rows.push(
          h(
            'li',
            { class: ok ? 'ok-text' : 'warn-text' },
            icon(ok ? 'check-circle' : 'alert-triangle', { size: 16 }),
            ' ',
            ok ? good : bad,
          ),
        );
      add(
        m.brightness >= 60 && m.brightness <= 215,
        'The light is good.',
        m.brightness < 60
          ? 'It is too dark. Turn on a light in front of you.'
          : 'It is too bright. Move away from strong light behind or beside you.',
      );
      add(
        m.sharpness >= 60,
        'The picture is sharp.',
        'The picture is blurry. Wipe the lens and hold still.',
      );
      add(
        m.width >= 640,
        'The picture size is fine.',
        'The picture is very small. Try another camera.',
      );
      return {
        rows,
        ok: m.brightness >= 60 && m.brightness <= 215 && m.sharpness >= 60 && m.width >= 640,
      };
    }

    async function start(deviceId) {
      clearInterval(timer);
      stopStream(stream);
      try {
        stream = await openStream({
          video: deviceId
            ? { deviceId: { exact: deviceId }, width: { ideal: 1280 } }
            : { width: { ideal: 1280 } },
          audio: false,
        });
        video.srcObject = stream;
        await video.play().catch(() => {});
        const cams = await listDevices('videoinput');
        const current = stream.getVideoTracks()[0]?.getSettings().deviceId;
        mount(
          select,
          cams.map((c) => h('option', { value: c.id, selected: c.id === current }, c.label)),
        );
        mount(
          trouble,
          h('p', { class: 'muted small' }, 'If the picture is wrong, use the list below.'),
        );
        timer = setInterval(() => {
          const m = frameMetrics(video);
          if (!m) return;
          const j = judge(m);
          mount(quality, h('ul', { class: 'check-list' }, j.rows));
          confirmBtn.setDisabled(!j.ok);
        }, 900);
      } catch (e) {
        fail(e);
      }
    }

    async function fail(e) {
      const p = mediaProblem(e);
      mount(quality, banner({ kind: 'warn', title: p.title, body: p.advice }));
      try {
        const help = await api.post(`/v1/b8/me/sessions/${sid}/help/camera`, {
          error: e?.name || 'unknown',
          os: osName(),
          browser: browserInfo().key,
        });
        mount(
          trouble,
          h(
            'div',
            { class: 'stack stack-3' },
            h('p', {}, help.cause),
            h(
              'ol',
              { class: 'steps' },
              help.steps.map((s) => h('li', {}, s)),
            ),
            h('p', { class: 'small muted' }, help.escalate),
            button({
              label: 'Try again',
              icon: 'refresh',
              onClick: () => start(select.value || undefined),
            }),
          ),
        );
      } catch {
        mount(trouble, button({ label: 'Try again', icon: 'refresh', onClick: () => start() }));
      }
    }

    async function saveOk() {
      const id = stream?.getVideoTracks()[0]?.getSettings().deviceId;
      if (id) local.set(deviceKey(sid, 'camera'), id);
      try {
        const probe = await import('/client/proctor-probe.js');
        const caps = await probe.probeCapabilities();
        await api.post(`/v1/b8/me/sessions/${sid}/equipment`, {
          ...caps,
          hasCamera: true,
          hasMicrophone: stream.getAudioTracks().length > 0,
          screenWidth: screen.width,
          screenHeight: screen.height,
          deviceMemory: navigator.deviceMemory || null,
          userAgent: navigator.userAgent,
        });
      } catch {
        /* the check is a help, not a gate */
      }
      announce('Camera noted');
      toast('Camera noted.');
      page.refreshRail?.();
      navigate(pathTo(sid, 'microphone'));
    }

    if (!mediaSupported())
      mount(
        host,
        banner({
          kind: 'bad',
          title: 'This browser cannot use a camera',
          body: 'Use an up-to-date Chrome, Edge or Firefox on a computer.',
        }),
      );
    else {
      mount(
        host,
        h(
          'div',
          { class: 'scan-layout' },
          h(
            'div',
            { class: 'stack stack-3' },
            frame,
            h('label', { class: 'field-label' }, 'Camera', select),
          ),
          h('div', { class: 'stack stack-4' }, sectionCard('How it looks', quality), confirmBtn),
        ),
        sectionCard(
          'Something is wrong with the picture?',
          trouble,
          h(
            'details',
            { class: 'faults' },
            h('summary', {}, 'Common problems'),
            CAMERA_FAULTS.map(([q, steps]) =>
              h(
                'div',
                { class: 'stack stack-2' },
                h('h4', { class: 'h4' }, q),
                h(
                  'ul',
                  { class: 'bullets' },
                  steps.map((s) => h('li', {}, s)),
                ),
              ),
            ),
          ),
        ),
      );
      start();
    }
    ctx.onCleanup?.(() => {
      clearInterval(timer);
      stopStream(stream);
    });
    return page;
  },
});

/* ───────────── FE-CAN-112, 113: microphone ───────────── */
const MIC_FAULTS = [
  [
    'No sound at all',
    [
      'Check the microphone is not muted in your system sound settings.',
      'Choose a different microphone from the list.',
      'Unplug and plug in a headset.',
    ],
  ],
  [
    'Very quiet',
    ['Move closer to the microphone.', 'Raise the input volume in your system sound settings.'],
  ],
  [
    'Crackling or distorted',
    ['Move the microphone away from your mouth.', 'Lower the input volume a little.'],
  ],
];

route('/candidate/session/:sid/microphone', {
  title: 'Microphone check',
  roles: ['candidate'],
  code: 'FE-CAN-112',
  sample: { path: '/candidate/session/$SESSION_ID/microphone' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'devices',
      title: 'Microphone check',
      lede: 'Say the sentence below in your normal voice. The bar should move.',
      body: host,
    });
    let stream = null;
    let meterHandle = null;
    const levels = [];
    const bar = meter({ value: 0, label: 'Sound level' });
    const barHost = h('div', {}, bar);
    const verdict = h('div', { class: 'stack stack-2', role: 'status', 'aria-live': 'polite' });
    const trouble = h('div', { class: 'stack stack-3' });
    const select = h('select', {
      class: 'select',
      'aria-label': 'Which microphone',
      onChange: () => start(select.value),
    });
    const phrase = 'The quick brown fox jumps over the lazy dog.';
    const record = button({
      label: 'Start the test',
      variant: 'primary',
      icon: 'mic',
      disabled: true,
      onClick: runTest,
    });

    async function start(deviceId) {
      meterHandle?.stop();
      stopStream(stream);
      try {
        stream = await openStream({
          audio: deviceId ? { deviceId: { exact: deviceId } } : true,
          video: false,
        });
        const mics = await listDevices('audioinput');
        const current = stream.getAudioTracks()[0]?.getSettings().deviceId;
        mount(
          select,
          mics.map((m) => h('option', { value: m.id, selected: m.id === current }, m.label)),
        );
        meterHandle = audioMeter(stream, (level) => {
          mount(
            barHost,
            meter({ value: level, label: 'Sound level', tone: level > 0.85 ? 'warn' : 'ok' }),
          );
          if (collecting) levels.push(level);
        });
        record.setDisabled(false);
        mount(
          trouble,
          h(
            'p',
            { class: 'small muted' },
            'If the bar does not move when you speak, use the list below.',
          ),
        );
      } catch (e) {
        const p = mediaProblem(e);
        mount(verdict, banner({ kind: 'warn', title: p.title, body: p.advice }));
        try {
          const help = await api.post(`/v1/b8/me/sessions/${sid}/help/microphone`, {
            error: e?.name || 'unknown',
            os: osName(),
            browser: browserInfo().key,
          });
          mount(
            trouble,
            h(
              'div',
              { class: 'stack stack-3' },
              h('p', {}, help.cause),
              h(
                'ol',
                { class: 'steps' },
                help.steps.map((s) => h('li', {}, s)),
              ),
              button({ label: 'Try again', icon: 'refresh', onClick: () => start() }),
            ),
          );
        } catch {
          /* the plain message above stays */
        }
      }
    }
    let collecting = false;
    async function runTest() {
      levels.length = 0;
      collecting = true;
      record.setDisabled(true);
      mount(verdict, h('p', { class: 'strong' }, `Say now: “${phrase}”`));
      for (let s = 4; s > 0; s -= 1) {
        announce(`${s}`);
        await sleep(1000);
      }
      collecting = false;
      try {
        const r = await api.post(`/v1/b8/me/sessions/${sid}/help/microphone-level`, {
          samples: levels.slice(-60).map((v) => Math.round(v * 100) / 100),
        });
        mount(
          verdict,
          banner({
            kind: r.ok ? 'ok' : 'warn',
            title: r.ok ? 'We can hear you' : 'There is a problem with the sound',
            body:
              r.message ||
              r.advice ||
              (r.ok ? 'Your microphone works.' : 'Try again closer to the microphone.'),
          }),
          r.ok
            ? button({
                label: 'Continue',
                variant: 'primary',
                icon: 'arrow-right',
                onClick: () => {
                  local.set(
                    deviceKey(sid, 'microphone'),
                    stream.getAudioTracks()[0]?.getSettings().deviceId || '',
                  );
                  page.refreshRail?.();
                  navigate(pathTo(sid, 'screen'));
                },
              })
            : button({ label: 'Test again', icon: 'refresh', onClick: runTest }),
        );
      } catch (e) {
        toastError(e);
      }
      record.setDisabled(false);
    }

    if (!mediaSupported())
      mount(
        host,
        banner({
          kind: 'bad',
          title: 'This browser cannot use a microphone',
          body: 'Use an up-to-date Chrome, Edge or Firefox on a computer.',
        }),
      );
    else {
      mount(
        host,
        h(
          'div',
          { class: 'scan-layout' },
          h(
            'div',
            { class: 'stack stack-4' },
            card({
              title: 'Sound level',
              body: h(
                'div',
                { class: 'stack stack-3' },
                h('label', { class: 'field-label' }, 'Microphone', select),
                barHost,
                h('p', { class: 'phrase' }, `“${phrase}”`),
                record,
              ),
            }),
          ),
          h('div', { class: 'stack stack-4' }, sectionCard('Result', verdict)),
        ),
        sectionCard(
          'The sound is not working?',
          trouble,
          h(
            'details',
            {},
            h('summary', {}, 'Common problems'),
            MIC_FAULTS.map(([q, steps]) =>
              h(
                'div',
                { class: 'stack stack-2' },
                h('h4', { class: 'h4' }, q),
                h(
                  'ul',
                  { class: 'bullets' },
                  steps.map((s) => h('li', {}, s)),
                ),
              ),
            ),
          ),
        ),
      );
      start();
    }
    ctx.onCleanup?.(() => {
      meterHandle?.stop();
      stopStream(stream);
    });
    return page;
  },
});

/* ───────────── FE-CAN-114: screen sharing ───────────── */
route('/candidate/session/:sid/screen', {
  title: 'Screen sharing',
  roles: ['candidate'],
  code: 'FE-CAN-114',
  sample: { path: '/candidate/session/$SESSION_ID/screen' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'devices',
      title: 'Share your screen',
      lede: 'Practise now so it is easy in the exam. Nothing is recorded during this practice.',
      body: host,
    });
    const result = h('div', { class: 'stack stack-3', role: 'status', 'aria-live': 'polite' });
    let tracks = null;
    const supported = !!navigator.mediaDevices?.getDisplayMedia;

    async function test() {
      try {
        tracks = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: 'monitor' },
          audio: false,
        });
        const s = tracks.getVideoTracks()[0].getSettings();
        const surface = s.displaySurface || 'monitor';
        const verify = await api.post(`/v1/b8/me/sessions/${sid}/help/screen`, {
          displaySurface: surface,
          multipleMonitors: !!window.screen?.isExtended,
        });
        mount(
          result,
          banner({
            kind: verify.ok ? 'ok' : 'warn',
            title: verify.ok ? 'You shared your whole screen' : 'That was not your whole screen',
            body: verify.ok
              ? 'This is what the exam needs.'
              : verify.problem || 'Choose “Entire screen” next time.',
          }),
          verify.multipleMonitors
            ? banner({
                kind: 'warn',
                title: 'You seem to have more than one screen',
                body: 'Unplug the extra screen, or ask your invigilator what is allowed.',
              })
            : null,
          verify.ok
            ? button({
                label: 'Continue',
                variant: 'primary',
                icon: 'arrow-right',
                onClick: () => {
                  page.refreshRail?.();
                  navigate(pathTo(sid, 'network'));
                },
              })
            : button({ label: 'Try again', icon: 'refresh', onClick: test }),
        );
        tracks.getTracks().forEach((t) => t.stop());
      } catch (e) {
        mount(
          result,
          banner({
            kind: 'warn',
            title:
              e?.name === 'NotAllowedError' ? 'You did not allow sharing' : 'Sharing did not start',
            body: 'Press the button again and choose “Entire screen”. On a Mac, allow screen recording for your browser in System Settings first.',
          }),
          button({ label: 'Try again', icon: 'refresh', onClick: test }),
        );
      }
    }
    const guide = h('div', { class: 'stack stack-3' });
    api
      .get(`/v1/b8/me/sessions/${sid}/help/screen?browser=${browserInfo().key}`, {
        signal: ctx.signal,
        quiet: true,
      })
      .then((g) => {
        const steps = g.steps || g.common || [];
        mount(
          guide,
          h(
            'ol',
            { class: 'steps' },
            steps.map((s) => h('li', {}, s)),
          ),
        );
      })
      .catch(() =>
        mount(
          guide,
          h(
            'ol',
            { class: 'steps' },
            h('li', {}, 'Choose “Entire screen”, not a window or a tab.'),
            h('li', {}, 'Press Share.'),
            h('li', {}, 'Do not stop sharing until you submit.'),
          ),
        ),
      );
    mount(
      host,
      supported
        ? h(
            'div',
            { class: 'scan-layout' },
            sectionCard(
              'What to choose',
              guide,
              button({
                label: 'Try sharing my screen',
                variant: 'primary',
                icon: 'monitor',
                onClick: test,
              }),
            ),
            sectionCard('Result', result),
          )
        : banner({
            kind: 'bad',
            title: 'This browser cannot share the screen',
            body: 'Use Chrome, Edge or Firefox on a computer. Phones and tablets cannot be used for this exam.',
          }),
    );
    ctx.onCleanup?.(() => tracks?.getTracks().forEach((t) => t.stop()));
    return page;
  },
});

/* ───────────── FE-CAN-115: network ───────────── */
async function sampleNetwork(onProgress) {
  const samples = [];
  for (let i = 0; i < 20; i += 1) {
    const t0 = performance.now();
    try {
      const ctl = new AbortController();
      const to = setTimeout(() => ctl.abort(), 3000);
      const res = await fetch('/healthz', { cache: 'no-store', signal: ctl.signal });
      clearTimeout(to);
      samples.push({ ms: Math.round(performance.now() - t0), ok: res.ok });
    } catch {
      samples.push({ ok: false });
    }
    onProgress?.(i + 1, 20);
    await sleep(80);
  }
  let downKbps = null;
  let upKbps = null;
  try {
    const t0 = performance.now();
    const res = await fetch('/client/proctor-client.js', { cache: 'no-store' });
    const bytes = (await res.arrayBuffer()).byteLength;
    downKbps = Math.round((bytes * 8) / 1000 / Math.max(0.02, (performance.now() - t0) / 1000));
  } catch {
    downKbps = null;
  }
  try {
    const body = { message: 'x'.repeat(40000) };
    const size = JSON.stringify(body).length;
    const t0 = performance.now();
    await api.post('/v1/b8/ui/describe-error', body, { quiet: true, retry: 0 }).catch(() => {});
    upKbps = Math.round((size * 8) / 1000 / Math.max(0.02, (performance.now() - t0) / 1000));
  } catch {
    upKbps = null;
  }
  return { samples, downKbps, upKbps };
}

route('/candidate/session/:sid/network', {
  title: 'Connection test',
  roles: ['candidate'],
  code: 'FE-CAN-115',
  sample: { path: '/candidate/session/$SESSION_ID/network' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'network',
      title: 'Test your connection',
      lede: 'This takes about ten seconds. Stay where you will sit for the exam.',
      body: host,
    });
    const out = h('div', { class: 'stack stack-4', role: 'status', 'aria-live': 'polite' });
    const history = h('div', {});
    const run = button({
      label: 'Run the test',
      variant: 'primary',
      icon: 'play',
      onClick: async () => {
        run.setLoading?.(true, 'Testing…');
        try {
          const m = await sampleNetwork((i, n) =>
            mount(
              out,
              h(
                'div',
                { class: 'stack stack-2' },
                h('p', {}, `Testing… ${i} of ${n}`),
                meter({ value: i, max: n, label: 'Test progress' }),
              ),
            ),
          );
          const r = await api.post(`${ME(sid)}/network`, m);
          const tone = { good: 'ok', fair: 'info', poor: 'warn', unusable: 'bad' }[r.verdict];
          const words = {
            good: 'Your connection is good',
            fair: 'Your connection is fair',
            poor: 'Your connection is poor',
            unusable: 'This connection will not work',
          }[r.verdict];
          mount(
            out,
            banner({ kind: tone, title: words, body: r.advice.join(' ') }),
            h(
              'dl',
              { class: 'kv kv-4' },
              h('dt', {}, 'Delay'),
              h('dd', {}, r.medianMs === null ? '—' : `${Math.round(r.medianMs)} ms`),
              h('dt', {}, 'Steadiness'),
              h('dd', {}, r.jitterMs === null ? '—' : `${Math.round(r.jitterMs)} ms swing`),
              h('dt', {}, 'Lost'),
              h('dd', {}, `${r.lossPct}%`),
              h('dt', {}, 'Upload'),
              h(
                'dd',
                {},
                r.upKbps === null ? '—' : `${r.upKbps} kbps (need about ${r.needs.upKbps})`,
              ),
              h('dt', {}, 'Download'),
              h('dd', {}, r.downKbps === null ? '—' : `${r.downKbps} kbps`),
            ),
            h(
              'div',
              { class: 'cluster' },
              r.verdict === 'unusable'
                ? null
                : button({
                    label: 'Continue',
                    variant: 'primary',
                    icon: 'arrow-right',
                    onClick: () => {
                      page.refreshRail?.();
                      navigate(pathTo(sid, 'pair'));
                    },
                  }),
              button({ label: 'Test again', icon: 'refresh', onClick: () => run.click() }),
            ),
          );
          loadHistory();
          page.refreshRail?.();
        } catch (e) {
          toastError(e);
        } finally {
          run.setLoading?.(false);
        }
      },
    });
    function loadHistory() {
      withLoading(
        history,
        () => api.get(`${ME(sid)}/network`, { signal: ctx.signal }),
        (d) =>
          d.items.length < 2
            ? h('span', {})
            : sectionCard(
                'Earlier tests',
                h(
                  'ul',
                  { class: 'plain-list' },
                  d.items.map((t) =>
                    h(
                      'li',
                      { class: 'cluster between' },
                      h('span', {}, fmt.time(t.at)),
                      chip(
                        { good: 'covered', fair: 'waiting', poor: 'missing', unusable: 'missing' }[
                          t.verdict
                        ],
                        t.verdict,
                      ),
                    ),
                  ),
                ),
              ),
        { signal: ctx.signal },
      );
    }
    mount(
      host,
      card({
        title: 'Connection test',
        body: h(
          'div',
          { class: 'stack stack-3' },
          h(
            'p',
            { class: 'muted' },
            'We send 20 small messages and time them, then measure speed.',
          ),
          run,
          out,
        ),
      }),
      history,
    );
    loadHistory();
    return page;
  },
});

/* ───────────── FE-CAN-116, 117: preflight summary ───────────── */
route('/candidate/session/:sid/preflight', {
  title: 'Everything in one list',
  roles: ['candidate'],
  code: 'FE-CAN-116',
  sample: { path: '/candidate/session/$SESSION_ID/preflight' },
  render(ctx) {
    const sid = ctx.params.sid;
    const host = h('div', { class: 'stack stack-5' });
    const page = workspace({
      sid,
      active: 'devices',
      title: 'Are you ready?',
      lede: 'Each line is either done or has a button that takes you to fix it.',
      body: host,
    });
    const draw = (d, { reload }) => {
      const rows = d.items.map((i) =>
        h(
          'li',
          { class: `pf-row pf-${i.status}` },
          h(
            'span',
            { class: 'pf-icon' },
            icon(
              i.status === 'pass'
                ? 'check-circle'
                : i.status === 'skipped'
                  ? 'clock'
                  : 'alert-circle',
              { size: 20 },
            ),
          ),
          h(
            'div',
            { class: 'grow stack stack-1' },
            h('strong', {}, i.label),
            i.detail ? h('span', { class: 'small muted' }, i.detail) : null,
            i.skippedReason
              ? h('span', { class: 'small muted' }, `Left for the invigilator: ${i.skippedReason}`)
              : null,
          ),
          h(
            'div',
            { class: 'cluster' },
            i.status === 'pass'
              ? statusPill(true, 'Done')
              : i.status === 'skipped'
                ? chip('waiting', 'Skipped')
                : h('a', { class: 'btn btn-primary btn-sm', href: `#${i.fixPath}` }, 'Fix this'),
            i.canSkip
              ? button({ label: 'Skip', size: 'sm', onClick: () => skip(i, reload) })
              : null,
          ),
        ),
      );
      return h(
        'div',
        { class: 'stack stack-4' },
        d.ready
          ? banner({
              kind: 'ok',
              title: 'You are ready',
              body: 'Everything that is needed is done.',
              actions: [
                button({
                  label: 'Go to the waiting room',
                  variant: 'primary',
                  size: 'sm',
                  onClick: () => navigate(pathTo(sid, 'waiting')),
                }),
              ],
            })
          : banner({
              kind: 'info',
              title: `${d.percent}% ready`,
              body: d.fixFirst ? `Start with: ${d.fixFirst.label}.` : 'Almost there.',
              actions: d.fixFirst
                ? [
                    h(
                      'a',
                      { class: 'btn btn-primary btn-sm', href: `#${d.fixFirst.fixPath}` },
                      'Fix it now',
                    ),
                  ]
                : [],
            }),
        h('ul', { class: 'pf-list' }, rows),
      );
    };
    async function skip(item, reload) {
      const reason = h('textarea', {
        class: 'textarea',
        rows: 3,
        maxlength: 300,
        'aria-label': 'Why you are leaving this',
      });
      const { modal } = await import('./g1-ui.js');
      const m = modal({
        title: `Leave “${item.label}” for the invigilator?`,
        body: h(
          'div',
          { class: 'stack stack-3' },
          h('p', {}, 'The invigilator will see this and can still ask you to do it. Say why.'),
          reason,
        ),
        actions: [
          button({ label: 'Cancel', onClick: () => m.close() }),
          button({
            label: 'Leave it',
            variant: 'primary',
            onClick: async () => {
              try {
                await api.post(`${ME(sid)}/preflight/skip`, {
                  checkKey: item.id,
                  reason: reason.value,
                });
                m.close();
                reload();
              } catch (e) {
                toastError(e);
              }
            },
          }),
        ],
      });
    }
    withLoading(host, () => api.get(`${ME(sid)}/preflight`, { signal: ctx.signal }), draw, {
      signal: ctx.signal,
    });
    return page;
  },
});

void CHECKS;
void toast;
void explainError;
void sleep;
