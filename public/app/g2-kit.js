// MEASUR Proctoring frontend, Batch G2: shared kit for the candidate workspace. Language, reading comfort, speech, the offline answer
// queue, device and camera helpers, the chat widget and the preparation rail. Nothing here draws a whole page.
import {
  h,
  api,
  local,
  sessionStore,
  bus,
  fmt,
  mount,
  createStore,
  debounce,
  explainError,
  store,
} from './g1-core.js';
import { icon } from './g1-icons.js';
import { chip, button, announce, progress, banner, toast } from './g1-ui.js';

/* ───────────── addresses ───────────── */
export const G2 = '/v1/g2/me';
export const sessionApi = (sid) => `${G2}/sessions/${sid}`;
export const pathTo = (sid, page) => `/candidate/session/${sid}/${page}`;

/* ───────────── language ───────────── */
const CATALOGUE_KEY = 'g2.catalogue.';
const memory = new Map();

/** The Kiswahili and English standard wording from the server, kept for offline use. */
export async function loadCatalogue(lang, { signal } = {}) {
  if (memory.has(lang)) return memory.get(lang);
  const kept = local.get(CATALOGUE_KEY + lang, null);
  if (kept) memory.set(lang, kept);
  try {
    const fresh = await api.get(`${G2}/translations/${lang}`, { signal, quiet: true });
    memory.set(lang, fresh);
    local.set(CATALOGUE_KEY + lang, fresh);
    return fresh;
  } catch (e) {
    if (kept) return kept;
    throw e;
  }
}
export const catalogueText = (lang, key, fallback = '') =>
  memory.get(lang)?.entries?.[key] ?? fallback;

/** Candidate preferences: kept on the server, mirrored here so pages can read them at once. */
export const candidatePrefs = createStore({
  lang: 'en',
  showBoth: false,
  largePrint: false,
  audio: false,
  contactMethod: 'portal',
  contactEmail: '',
  contactPhone: '',
  notifyDeadlines: true,
  notifyMessages: true,
  tourDone: false,
  tourStep: 0,
  loaded: false,
});
const PREF_MIRROR = 'g2.prefs';

export function applyReading() {
  const root = document.documentElement;
  root.classList.toggle('g2-large-print', !!candidatePrefs.get('largePrint'));
  root.setAttribute('data-g2-lang', candidatePrefs.get('lang'));
}

export async function loadCandidatePrefs({ signal, force = false } = {}) {
  if (candidatePrefs.get('loaded') && !force) return candidatePrefs.all?.() || null;
  const mirror = local.get(PREF_MIRROR, null);
  if (mirror) for (const [k, v] of Object.entries(mirror)) candidatePrefs.set(k, v);
  applyReading();
  try {
    const p = await api.get(`${G2}/prefs`, { signal, quiet: true });
    for (const [k, v] of Object.entries(p))
      if (k !== 'saved' && k !== 'updatedAt') candidatePrefs.set(k, v);
    candidatePrefs.set('loaded', true);
    local.set(PREF_MIRROR, snapshotPrefs());
    applyReading();
    if (candidatePrefs.get('lang') === 'sw') loadCatalogue('sw', { signal }).catch(() => {});
  } catch {
    /* the mirror is good enough for now */
  }
  return snapshotPrefs();
}
export function snapshotPrefs() {
  const keys = [
    'lang',
    'showBoth',
    'largePrint',
    'audio',
    'contactMethod',
    'contactEmail',
    'contactPhone',
    'notifyDeadlines',
    'notifyMessages',
    'tourDone',
    'tourStep',
  ];
  return Object.fromEntries(keys.map((k) => [k, candidatePrefs.get(k)]));
}
export async function saveCandidatePrefs(patch) {
  const saved = await api.put(`${G2}/prefs`, patch);
  for (const [k, v] of Object.entries(saved))
    if (k !== 'saved' && k !== 'updatedAt') candidatePrefs.set(k, v);
  local.set(PREF_MIRROR, snapshotPrefs());
  applyReading();
  bus.emit('g2-prefs', snapshotPrefs());
  if (saved.lang === 'sw') loadCatalogue('sw').catch(() => {});
  return saved;
}

/** Picks the right language for a { en, sw } pair, and says if the Kiswahili is missing. */
export function bilingual(pair, lang = candidatePrefs.get('lang')) {
  if (!pair) return '';
  if (typeof pair === 'string') return pair;
  return lang === 'sw' && pair.sw ? pair.sw : pair.en;
}

/** A passage shown in the reader's language, with the English beside it when they ask for both. */
export function bilingualBlock(pair, { tag = 'p', className = '' } = {}) {
  const lang = candidatePrefs.get('lang');
  const both = candidatePrefs.get('showBoth') && lang === 'sw';
  if (!both || !pair?.sw)
    return h(
      tag,
      { class: className, lang: lang === 'sw' && pair?.sw ? 'sw' : 'en' },
      bilingual(pair, lang),
    );
  return h(
    'div',
    { class: `bilingual ${className}` },
    h(tag, { lang: 'sw', class: 'bilingual-sw' }, pair.sw),
    h(tag, { lang: 'en', class: 'bilingual-en muted' }, pair.en),
  );
}
export const reviewNote = () =>
  candidatePrefs.get('lang') === 'sw'
    ? 'Maandishi ya Kiswahili yanasubiri ukaguzi wa mfasiri wa Chuo. Maandishi ya Kiingereza ndiyo rasmi.'
    : null;

/* ───────────── speech (read aloud) ───────────── */
let speaking = null;
export const speechSupported = () =>
  typeof window !== 'undefined' &&
  'speechSynthesis' in window &&
  'SpeechSynthesisUtterance' in window;

/** Reads a list of passages aloud one after the other. Returns { stop }. Prefers a voice for the language when the device has one. */
export function speak(passages, { lang = 'en', rate = 0.95, onStart, onEnd, onProgress } = {}) {
  if (!speechSupported()) {
    onEnd?.({ unsupported: true });
    return { stop() {} };
  }
  stopSpeaking();
  const list = (Array.isArray(passages) ? passages : [passages]).filter(Boolean);
  const code = lang === 'sw' ? 'sw-KE' : 'en-GB';
  const voices = window.speechSynthesis.getVoices();
  const voice = voices.find((v) => v.lang === code) || voices.find((v) => v.lang.startsWith(lang));
  let index = 0;
  let cancelled = false;
  const next = () => {
    if (cancelled || index >= list.length) {
      speaking = null;
      onEnd?.({ finished: !cancelled });
      return;
    }
    const u = new SpeechSynthesisUtterance(list[index]);
    u.lang = voice?.lang || code;
    if (voice) u.voice = voice;
    u.rate = rate;
    u.onstart = () => {
      if (index === 0) onStart?.({ voice: voice?.name || null, exactVoice: !!voice });
      onProgress?.(index, list.length);
    };
    u.onend = () => {
      index += 1;
      next();
    };
    u.onerror = () => {
      index += 1;
      next();
    };
    window.speechSynthesis.speak(u);
  };
  speaking = {
    stop() {
      cancelled = true;
      window.speechSynthesis.cancel();
    },
  };
  next();
  return speaking;
}
export function stopSpeaking() {
  if (speaking) {
    speaking.stop();
    speaking = null;
  } else if (speechSupported()) window.speechSynthesis.cancel();
}

/* ───────────── time ───────────── */
export const clockText = (ms) => fmt.mmss(ms);
export function endTimeText(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? '—'
    : new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(d);
}
export const minutesWords = (min) => {
  const m = Math.round(Number(min) || 0);
  const hrs = Math.floor(m / 60);
  const rest = m % 60;
  return hrs ? `${hrs} h${rest ? ` ${rest} min` : ''}` : `${m} min`;
};

/* ───────────── the preparation rail ───────────── */
const RAIL_ORDER = [
  ['instructions', 'Instructions', 'book'],
  ['consent', 'What is recorded', 'shield'],
  ['identity', 'Identity', 'user'],
  ['devices', 'Equipment', 'camera'],
  ['network', 'Connection', 'wifi'],
  ['pair', 'Phone camera', 'phone'],
  ['seb', 'Exam browser', 'lock'],
  ['room', 'Room scan', 'home'],
  ['waiting', 'Ready', 'clock'],
];

/** The list of steps beside every preparation page, showing what is done and what is next. */
export function prepRail(sid, active, progressData) {
  const byKey = new Map((progressData?.steps || []).map((s) => [s.key, s]));
  const items = RAIL_ORDER.filter(([key]) => (byKey.get(key)?.applies ?? true) !== false).map(
    ([key, label, ic]) => {
      const step = byKey.get(key);
      const done = !!step?.done;
      const link = h(
        'a',
        {
          class: `rail-link ${active === key ? 'is-active' : ''} ${done ? 'is-done' : ''}`,
          href: `#${pathTo(sid, key)}`,
          'aria-current': active === key ? 'step' : null,
        },
        h(
          'span',
          { class: 'rail-mark', 'aria-hidden': 'true' },
          done ? icon('check', { size: 14 }) : icon(ic, { size: 14 }),
        ),
        h('span', { class: 'rail-label' }, label),
        h('span', { class: 'visually-hidden' }, done ? ' (done)' : ' (to do)'),
      );
      return h('li', {}, link);
    },
  );
  const pct = progressData?.percent ?? 0;
  return h(
    'nav',
    { class: 'prep-rail', 'aria-label': 'Getting ready' },
    h(
      'div',
      { class: 'rail-head' },
      h('p', { class: 'eyebrow' }, 'Getting ready'),
      h('p', { class: 'rail-pct' }, `${pct}%`),
    ),
    progress({ value: pct, max: 100, label: `${pct} percent ready`, thin: true }),
    h('ol', { class: 'rail-list' }, items),
    progressData?.next
      ? h(
          'a',
          { class: 'btn btn-primary btn-sm rail-next', href: `#${progressData.next.path}` },
          `Next: ${progressData.next.label}`,
        )
      : h('p', { class: 'small muted' }, 'Everything is ready.'),
  );
}

/** A preparation page: the rail on the side, the page heading, and the content. Progress loads quietly so the page is never held up by it. */
export function workspace({ sid, active, title, lede, eyebrow = 'Getting ready', body, actions }) {
  const railHost = h('div', { class: 'rail-host' });
  const head = h(
    'header',
    { class: 'page-head' },
    h(
      'div',
      {},
      h('p', { class: 'eyebrow' }, eyebrow),
      h('h1', { id: 'g1-page-title', class: 'focus-target', tabindex: '-1' }, title),
      lede ? h('p', { class: 'lede' }, lede) : null,
    ),
    actions ? h('div', { class: 'cluster' }, actions) : null,
  );
  const root = h(
    'div',
    { class: 'workspace' },
    railHost,
    h('div', { class: 'workspace-main stack stack-5' }, head, body),
  );
  const refreshRail = async () => {
    try {
      const data = await api.get(`${sessionApi(sid)}/prep`, { quiet: true });
      mount(railHost, prepRail(sid, active, data));
      return data;
    } catch {
      mount(railHost, prepRail(sid, active, null));
      return null;
    }
  };
  refreshRail();
  root.refreshRail = refreshRail;
  return root;
}

/* ───────────── chat widget ───────────── */
/** Messages as bubbles with who said it and when, a box to reply, and a polite announcement when staff answer. */
export function threadView({
  thread,
  onReply,
  onRead,
  disabled = false,
  placeholder = 'Write your message',
  label = 'Your message',
}) {
  const list = h('ol', { class: 'chat-list', 'aria-label': `Conversation: ${thread.subject}` });
  const draw = (t) => {
    mount(
      list,
      (t.messages || []).map((m) =>
        h(
          'li',
          { class: `chat-item chat-${m.from}` },
          h('div', { class: 'chat-bubble' }, h('p', {}, m.body)),
          h(
            'p',
            { class: 'chat-meta small muted' },
            `${m.from === 'candidate' ? 'You' : m.from === 'staff' ? 'Invigilator' : 'System'} · ${fmt.time(m.at)}`,
          ),
        ),
      ),
    );
    list.scrollTop = list.scrollHeight;
  };
  draw(thread);
  const box = h('textarea', {
    class: 'textarea',
    id: `chat-${thread.id}`,
    rows: 2,
    placeholder,
    maxlength: 1500,
    disabled,
  });
  const send = button({
    label: 'Send',
    icon: 'send',
    size: 'sm',
    disabled,
    onClick: async () => {
      const body = box.value.trim();
      if (!body) return;
      send.setAttribute('aria-busy', 'true');
      try {
        const updated = await onReply(body);
        box.value = '';
        if (updated) {
          draw(updated);
          Object.assign(thread, updated);
        }
      } catch (e) {
        toast(explainError(e).message, { kind: 'bad' });
      } finally {
        send.removeAttribute('aria-busy');
      }
    },
  });
  const root = h(
    'div',
    { class: 'chat stack stack-3' },
    list,
    disabled
      ? h('p', { class: 'small muted' }, 'This conversation is closed.')
      : h(
          'div',
          { class: 'stack stack-2' },
          h('label', { class: 'field-label', for: `chat-${thread.id}` }, label),
          box,
          h(
            'div',
            { class: 'cluster between' },
            h('span', { class: 'small muted' }, 'Staff answer when they can. Keep this page open.'),
            send,
          ),
        ),
  );
  root.update = (t) => {
    const before = (thread.messages || []).length;
    draw(t);
    Object.assign(thread, t);
    if (
      (t.messages || []).length > before &&
      t.messages[t.messages.length - 1].from !== 'candidate'
    )
      announce('You have a new reply.');
    onRead?.(t);
  };
  return root;
}

/* ───────────── offline answer queue ───────────── */
/**
 * Answers are written to this device first, then sent. If the connection drops they wait here and go when it returns,
 * oldest first, each with its own idempotency key, so a retry can never save an answer twice.
 */
export function createAnswerQueue(sid, send, { maxBackoffMs = 30000 } = {}) {
  const key = `g2.answerqueue.${sid}`;
  const state = {
    items: local.get(key, []) || [],
    sending: false,
    lastSavedAt: null,
    lastError: null,
    attempts: 0,
  };
  const listeners = new Set();
  let timer = null;
  let stopped = false;
  const persist = () => local.set(key, state.items);
  const emit = () => {
    for (const fn of [...listeners]) fn(view());
  };
  const view = () => ({
    pending: state.items.length,
    sending: state.sending,
    lastSavedAt: state.lastSavedAt,
    lastError: state.lastError,
    attempts: state.attempts,
    online: store.get('online') !== false,
  });
  const revisions = new Map(local.get(`${key}.rev`, []));
  const nextRevision = (ref) => {
    const n = (revisions.get(ref) || 0) + 1;
    revisions.set(ref, n);
    local.set(`${key}.rev`, [...revisions]);
    return n;
  };
  function schedule(delay) {
    clearTimeout(timer);
    if (!stopped) timer = setTimeout(flush, delay);
  }
  async function flush() {
    if (state.sending || stopped || !state.items.length) return;
    state.sending = true;
    emit();
    try {
      while (state.items.length) {
        const item = state.items[0];
        // only the newest answer for a question matters; older revisions of it are dropped without sending
        const newer = state.items.some((x, i) => i > 0 && x.ref === item.ref);
        if (newer) {
          state.items.shift();
          persist();
          continue;
        }
        await send(item);
        state.items.shift();
        persist();
        state.lastSavedAt = Date.now();
        state.lastError = null;
        state.attempts = 0;
        emit();
      }
    } catch (e) {
      state.lastError = e;
      state.attempts += 1;
      if (e?.code === 'deadline_passed' || e?.status === 409) {
        state.items = [];
        persist();
      } else schedule(Math.min(maxBackoffMs, 1000 * 2 ** Math.min(state.attempts, 5)));
    } finally {
      state.sending = false;
      emit();
    }
  }
  const onOnline = () => {
    state.attempts = 0;
    flush();
  };
  window.addEventListener('online', onOnline);
  return {
    add(ref, text) {
      const rev = nextRevision(ref);
      state.items.push({ ref, text, rev, key: `${ref}:${rev}`, at: Date.now() });
      persist();
      emit();
      flush();
      return rev;
    },
    retryNow() {
      state.attempts = 0;
      clearTimeout(timer);
      return flush();
    },
    on(fn) {
      listeners.add(fn);
      fn(view());
      return () => listeners.delete(fn);
    },
    view,
    pendingFor: (ref) => state.items.some((x) => x.ref === ref),
    stop() {
      stopped = true;
      clearTimeout(timer);
      window.removeEventListener('online', onOnline);
      listeners.clear();
    },
    clear() {
      state.items = [];
      persist();
      local.remove(`${key}.rev`);
      emit();
    },
    resume() {
      if (state.items.length) flush();
    },
  };
}

/* ───────────── devices and frames ───────────── */
export const mediaSupported = () =>
  !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

export async function listDevices(kind) {
  if (!navigator.mediaDevices?.enumerateDevices) return [];
  const all = await navigator.mediaDevices.enumerateDevices();
  return all
    .filter((d) => d.kind === kind)
    .map((d, i) => ({
      id: d.deviceId,
      label: d.label || `${kind === 'videoinput' ? 'Camera' : 'Microphone'} ${i + 1}`,
    }));
}
export async function openStream(constraints) {
  return navigator.mediaDevices.getUserMedia(constraints);
}
export function stopStream(stream) {
  stream?.getTracks().forEach((t) => {
    try {
      t.stop();
    } catch {
      /* already stopped */
    }
  });
}

/** Why a camera or microphone request failed, in words the candidate can act on. */
export function mediaProblem(err) {
  const name = err?.name || '';
  if (name === 'NotAllowedError' || name === 'SecurityError')
    return {
      code: 'blocked',
      title: 'The browser is blocking access',
      advice:
        'Click the padlock or camera icon beside the address, allow access, then press Try again.',
    };
  if (name === 'NotFoundError' || name === 'OverconstrainedError')
    return {
      code: 'missing',
      title: 'No device was found',
      advice: 'Check that it is plugged in and switched on, then press Try again.',
    };
  if (name === 'NotReadableError' || name === 'AbortError')
    return {
      code: 'busy',
      title: 'Another program is using it',
      advice:
        'Close video calls and other tabs that use the camera or microphone, then press Try again.',
    };
  return {
    code: 'unknown',
    title: 'It did not start',
    advice: 'Reload the page and try again. If it keeps happening, ask for help.',
  };
}

/** Brightness, glare, sharpness and edge contact from one video frame, measured on a small copy so it is quick on weak laptops. */
export function frameMetrics(video, { width = 160 } = {}) {
  const vw = video.videoWidth || 0;
  const vh = video.videoHeight || 0;
  if (!vw || !vh) return null;
  const w = width;
  const hgt = Math.max(1, Math.round((vh / vw) * w));
  const canvas = frameMetrics.canvas || (frameMetrics.canvas = document.createElement('canvas'));
  canvas.width = w;
  canvas.height = hgt;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.drawImage(video, 0, 0, w, hgt);
  const data = g.getImageData(0, 0, w, hgt).data;
  const grey = new Float32Array(w * hgt);
  let sum = 0;
  let bright = 0;
  for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
    const v = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    grey[p] = v;
    sum += v;
    if (v >= 250) bright += 1;
  }
  const mean = sum / grey.length;
  let lap = 0;
  let n = 0;
  let edgeBorder = 0;
  let edgeAll = 0;
  for (let y = 1; y < hgt - 1; y += 1)
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const l = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
      lap += l * l;
      n += 1;
      const gx = grey[i + 1] - grey[i - 1];
      const gy = grey[i + w] - grey[i - w];
      const e = Math.abs(gx) + Math.abs(gy);
      if (e > 40) {
        edgeAll += 1;
        if (x < 3 || x > w - 4 || y < 3 || y > hgt - 4) edgeBorder += 1;
      }
    }
  const sharpness = n ? lap / n / 40 : 0;
  return {
    width: vw,
    height: vh,
    brightness: Math.round(mean),
    glare: +(bright / grey.length).toFixed(4),
    sharpness: Math.round(sharpness),
    edgeTouch: edgeAll ? +(edgeBorder / edgeAll).toFixed(3) : 0,
  };
}

/** A live sound level (0 to 1) from a microphone stream, until stop() is called. */
export function audioMeter(stream, onLevel) {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return { stop() {}, supported: false };
  const ac = new Ctx();
  const src = ac.createMediaStreamSource(stream);
  const analyser = ac.createAnalyser();
  analyser.fftSize = 1024;
  src.connect(analyser);
  const buf = new Float32Array(analyser.fftSize);
  let raf = 0;
  let peak = 0;
  const tick = () => {
    analyser.getFloatTimeDomainData(buf);
    let s = 0;
    for (const v of buf) s += v * v;
    const rms = Math.sqrt(s / buf.length);
    const level = Math.min(1, rms * 6);
    peak = Math.max(peak, level);
    onLevel(level, peak);
    raf = requestAnimationFrame(tick);
  };
  tick();
  return {
    supported: true,
    stop() {
      cancelAnimationFrame(raf);
      try {
        src.disconnect();
        ac.close();
      } catch {
        /* closed */
      }
    },
  };
}

/* ───────────── the browser, for fix steps ───────────── */
export function browserInfo() {
  const ua = navigator.userAgent || '';
  const edge = /Edg\//.test(ua);
  const chrome = /Chrome\//.test(ua) && !edge && !/OPR\//.test(ua);
  const firefox = /Firefox\//.test(ua);
  const safari = /Safari\//.test(ua) && !chrome && !edge && !firefox;
  const os = /Windows/.test(ua)
    ? 'windows'
    : /Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua)
      ? 'mac'
      : /Android/.test(ua)
        ? 'android'
        : /iPhone|iPad/.test(ua)
          ? 'ios'
          : /Linux/.test(ua)
            ? 'linux'
            : 'other';
  const name = edge
    ? 'Edge'
    : chrome
      ? 'Chrome'
      : firefox
        ? 'Firefox'
        : safari
          ? 'Safari'
          : 'your browser';
  const version = Number((ua.match(/(?:Edg|Chrome|Firefox|Version)\/(\d+)/) || [])[1]) || null;
  return { name, key: name.toLowerCase(), os, version, mobile: /Android|iPhone|iPad/.test(ua) };
}

/* ───────────── small shared pieces ───────────── */
export function backLink(href, label) {
  return h(
    'a',
    { class: 'back-link', href: `#${href}` },
    icon('chevron-left', { size: 16 }),
    h('span', {}, label),
  );
}
export const statusPill = (ok, yes = 'Done', no = 'To do') =>
  ok ? chip('covered', yes) : chip('waiting', no);
export function meter({ value, max = 1, label, tone }) {
  const pct = Math.max(0, Math.min(100, Math.round((value / max) * 100)));
  return h(
    'div',
    {
      class: `g2-meter ${tone ? `g2-meter-${tone}` : ''}`,
      role: 'meter',
      'aria-label': label,
      'aria-valuemin': 0,
      'aria-valuemax': 100,
      'aria-valuenow': pct,
    },
    h('span', { class: 'g2-meter-fill', style: { width: `${pct}%` } }),
  );
}
export function note(kind, title, body, actions) {
  return banner({ kind, title, body, actions });
}
export function sectionCard(title, ...kids) {
  return h(
    'section',
    { class: 'card card-pad stack stack-3' },
    h('h2', { class: 'h3' }, title),
    ...kids,
  );
}
export function debouncedSaver(fn, ms = 700) {
  const d = debounce(fn, ms);
  return d;
}
/** Loads something, shows a quiet placeholder, and offers Try again when it fails. */
export function withLoading(host, loader, render, { signal } = {}) {
  let seq = 0;
  const run = async () => {
    const mine = ++seq;
    mount(host, h('p', { class: 'muted', role: 'status' }, 'Loading…'));
    try {
      const data = await loader();
      if (mine !== seq || signal?.aborted) return;
      mount(host, render(data, { reload: run }));
    } catch (e) {
      if (mine !== seq || signal?.aborted || e?.name === 'AbortError') return;
      const ex = explainError(e);
      mount(
        host,
        banner({
          kind: 'bad',
          title: ex.title || 'This did not load',
          body: ex.message,
          actions: [button({ label: 'Try again', size: 'sm', icon: 'refresh', onClick: run })],
        }),
      );
    }
  };
  run();
  return run;
}
/** The page-level loading wrapper: a quiet placeholder, then the content, with Try again on failure. */
export const loadInto = withLoading;
export { sessionStore };
