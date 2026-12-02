// Decides which dedicated screen to show for the current state, mounts it, keeps focus sensible, and wires main-process events to the store.
(() => {
  const KS = window.KS;
  const { $, t } = KS;
  const K = window.kiosk;

  /** The one screen to show, or null while the exam runs with nothing to say (the strip may still show notices). */
  KS.pickScreen = function pickScreen(s) {
    if (s.phase === 'running') {
      if (s.blocks.length) return `blocked-${KS.blockKind(s.blocks[0].id)}`;
      if (s.locked) return 'locked';
      if (s.paused) return 'paused';
      return null;
    }
    if (s.blocks.length && s.phase !== 'ended') return `blocked-${KS.blockKind(s.blocks[0].id)}`;
    switch (s.phase) {
      case 'connecting': return s.update && s.update.version ? 'update' : s.relaunch && Date.now() - s.connectStartedAt < 6000 ? 'relaunch' : 'connecting';
      case 'preflight':
        if (s.update && s.update.version) return 'update';
        if (!s.rulesAccepted) return 'rules';
        return s.checkPassed && s.canStart ? 'ready' : 'check';
      case 'starting': return 'starting';
      case 'ended': return 'ended';
      case 'error': return /must be installed/i.test(s.error || '') ? 'update' : KS.errorScreenFor(s);
      default: return 'connecting';
    }
  };

  // Screens that must repaint on every state change or tick; all others repaint only when the screen changes or a state they use changes.
  const LIVE = new Set(['connecting', 'check', 'paused', 'blocked', 'update']);
  const isLive = (name) => LIVE.has(name) || name.startsWith('blocked-');
  const SIG = {
    ready: (s) => `${s.readyAccepted}|${s.busy}|${s.canStart}`,
    rules: () => '',
    ended: (s) => s.endedReason,
    locked: () => '',
    error: (s) => s.error,
    'error-link': (s) => s.error,
  };

  let shown = null; let shownSig = ''; let lastLayout = null;

  function mount(name) {
    const def = KS.getScreen(name);
    const panel = $('panel');
    const s = KS.state;
    const active = document.activeElement;
    const idx = shown === name ? [...panel.querySelectorAll('button,input')].indexOf(active) : -1;
    KS.clear(panel);
    panel.append(def.render(s));
    if (shown !== name) {
      KS.focusTitle(panel);
      const title = panel.querySelector('h1');
      if (title) KS.say(title.textContent, name.startsWith('blocked') || name === 'error');
      panel.scrollTop = 0;
    } else if (idx >= 0) {
      const el = [...panel.querySelectorAll('button,input')][idx];
      if (el && !el.disabled) el.focus({ preventScroll: true });
    }
    shown = name;
    shownSig = SIG[name] ? SIG[name](s) : '';
  }

  function render() {
    const s = KS.state;
    const name = KS.pickScreen(s);
    const dialogOpen = !$('dialog-backdrop').hidden;
    const showStrip = !name && s.banners.length > 0;
    const layout = name ? 'full' : showStrip ? 'strip' : 'none';
    $('screen').hidden = !name;
    $('strip').hidden = !showStrip;
    if (layout !== lastLayout && !dialogOpen) { lastLayout = layout; KS.layout(layout); }

    if (name) {
      const def = KS.getScreen(name);
      const sig = SIG[name] ? SIG[name](s) : '';
      if (name !== shown || isLive(name) || sig !== shownSig) mount(name);
      $('screen').dataset.screen = name;
      $('screen').classList.toggle('plain', !def.full);
    } else {
      shown = null;
      if (showStrip) { const strip = $('strip'); KS.clear(strip); strip.append(KS.getScreen('strip').render(s)); const b = s.banners[s.banners.length - 1]; strip.dataset.level = b.level || 'info'; KS.say(b.text, b.level === 'bad'); }
    }
    chrome();
  }

  function chrome() {
    $('app-name').textContent = t('appName');
    $('lang').textContent = KS.lang === 'en' ? 'EN · Kiswahili' : 'Kiswahili · EN';
    $('lang').setAttribute('aria-label', t('language'));
    $('help-btn').textContent = t('helpButton');
    const canLeave = KS.state.phase === 'running' || KS.state.phase === 'preflight';
    $('exit-btn').hidden = !(KS.state.phase === 'running');
    $('exit-btn').textContent = t('exitButton');
    void canLeave;
  }

  KS.on(render);

  // ───── events from the main process ─────
  function merge(p) {
    const patch = {};
    for (const k of ['phase', 'checks', 'canStart', 'paused', 'locked', 'error', 'exam', 'rules', 'version', 'maxOfflineMinutes', 'relaunch', 'sessionRef', 'update', 'remainingMs']) if (p && k in p && p[k] !== undefined) patch[k] = p[k];
    if (p && typeof p.lang === 'string') { KS.lang = p.lang === 'sw' ? 'sw' : 'en'; document.documentElement.lang = KS.lang; }
    if (patch.phase === 'connecting' && KS.state.phase !== 'connecting') patch.connectStartedAt = Date.now();
    if (patch.phase === 'error') patch.errorKind = p.errorKind || null;
    KS.set(patch);
  }
  if (K) {
    K.on('kiosk:state', merge);
    K.on('kiosk:preflight:progress', (p) => {
      const checks = KS.state.checks.slice();
      const i = checks.findIndex((c) => c.id === p.id);
      const row = { id: p.id, title: p.title, status: p.state, detail: p.detail };
      if (i >= 0) checks[i] = { ...checks[i], ...row }; else checks.push(row);
      KS.set({ checks });
    });
    K.on('kiosk:blocks', (b) => { const blocks = b.reasons || []; KS.set({ blocks, blockedAt: blocks.length ? (KS.state.blockedAt || Date.now()) : null }); });
    K.on('kiosk:shield', (e) => { $('shield').hidden = !e.on; $('shield-text').textContent = e.on ? t('focusLost') : ''; if (e.on) KS.layout('full'); else { lastLayout = null; render(); } });
    K.on('kiosk:banner', (b) => {
      KS.set({ banners: KS.state.banners.filter((x) => x.id !== b.id).concat(b) });
      if (b.ttlMs) setTimeout(() => KS.set({ banners: KS.state.banners.filter((x) => x.id !== b.id) }), b.ttlMs);
    });
    K.on('kiosk:lock', (e) => KS.set({ locked: !!e.locked }));
    K.on('kiosk:paused', (e) => KS.set({ paused: !!e.paused }));
    K.on('kiosk:timer', (e) => KS.set({ remainingMs: e.remainingMs }));
    K.on('kiosk:sync', (e) => KS.set({ sync: e || KS.state.sync }));
    K.on('kiosk:exit:open', () => KS.openExit());
    K.on('kiosk:ended', (e) => { KS.closeDialog(); KS.set({ phase: 'ended', blocks: [], endedReason: e && e.reason }); });
    K.on('kiosk:error', (e) => KS.set({ phase: 'error', error: e.message }));
  }

  // ───── chrome controls ─────
  $('lang').addEventListener('click', () => {
    KS.lang = KS.lang === 'en' ? 'sw' : 'en';
    document.documentElement.lang = KS.lang;
    KS.invoke('ui:language', { lang: KS.lang });
    shown = null; render();
  });
  $('help-btn').addEventListener('click', () => KS.openHelp());
  $('exit-btn').addEventListener('click', () => KS.openExit());
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // One-second tick: clock, and live screens (elapsed times, offline counters).
  setInterval(() => {
    $('clock').textContent = KS.fmt.time();
    const s = KS.state;
    if (s.phase === 'running' && s.paused && s.remainingMs !== null) { /* held while paused: the main process stops sending ticks */ }
    if (shown && isLive(shown) && $('dialog-backdrop').hidden) mount(shown);
  }, 1000);

  // ───── boot ─────
  $('clock').textContent = KS.fmt.time();
  render();
  KS.invoke('ui:state').then((s) => { if (s && s.phase) merge(s); });
})();
