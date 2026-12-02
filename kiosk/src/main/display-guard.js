// PR003 Multi-Monitor Enforcement. Counts every display (including mirrored and virtual ones the OS reports), compares with the
// policy maximum and either blocks the exam until extras are unplugged, blacks the extra screens out with cover windows, or only
// flags it. Display changes are logged with a before/after description (never window contents).
export const describeDisplay = (d) => ({ id: d.id, bounds: d.bounds, scale: d.scaleFactor, internal: !!d.internal, primary: !!d.primary });

export class DisplayGuard {
  constructor({ electron, native, policy, bus, logger }) {
    this.e = electron;
    this.native = native;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.covers = new Map();
    this.timer = null;
    this.blocking = false;
    this.last = [];
    this.handlers = [];
  }

  list() {
    const { screen } = this.e;
    const primary = screen.getPrimaryDisplay().id;
    const all = screen.getAllDisplays().map((d) => describeDisplay({ ...d, primary: d.id === primary }));
    const nat = this.native.displays?.();
    // The native list can include a mirrored display Electron merges into one; the larger count wins.
    return Array.isArray(nat) && nat.length > all.length ? nat.map((n, i) => ({ id: n.id ?? `n${i}`, bounds: n.bounds || { x: 0, y: 0, width: 0, height: 0 }, scale: n.scale || 1, internal: !!n.internal, primary: !!n.primary, mirrored: !!n.mirrored })) : all;
  }

  start() {
    const { screen } = this.e;
    const on = (ev) => { const f = () => this.check(ev); screen.on(ev, f); this.handlers.push([ev, f]); };
    on('display-added');
    on('display-removed');
    on('display-metrics-changed');
    this.timer = setInterval(() => this.check('poll'), this.policy.displays.recheckMs);
    this.timer.unref?.();
    return this.check('start');
  }

  stop() {
    for (const [ev, f] of this.handlers) this.e.screen.removeListener(ev, f);
    this.handlers = [];
    clearInterval(this.timer);
    this.timer = null;
    for (const w of this.covers.values()) { try { w.destroy(); } catch { /* gone */ } }
    this.covers.clear();
  }

  check(trigger) {
    const now = this.list();
    const changed = JSON.stringify(now.map((d) => [d.id, d.bounds])) !== JSON.stringify(this.last.map((d) => [d.id, d.bounds]));
    const extras = now.filter((d) => !d.primary);
    const over = now.length > this.policy.displays.max || now.some((d) => d.mirrored);
    if (changed && trigger !== 'start') {
      this.logger.append('kiosk_display_changed', { trigger, before: this.last.length, after: now.length, displays: now.map((d) => ({ bounds: d.bounds, internal: d.internal, mirrored: !!d.mirrored })) });
      this.bus.emit('displays.changed', { count: now.length });
    }
    this.last = now;
    if (over) {
      this.logger.append('kiosk_extra_display', { count: now.length, allowed: this.policy.displays.max, mirrored: now.some((d) => d.mirrored), action: this.policy.mode === 'monitor' ? 'flag' : this.policy.displays.action }, { throttleKey: `extra:${now.length}` });
      if (this.policy.mode === 'enforce') {
        if (this.policy.displays.action === 'block') this.#setBlocking(true, now.length);
        else if (this.policy.displays.action === 'blackout') this.#blackout(extras);
      }
    } else {
      this.#setBlocking(false, now.length);
      this.#blackout([]);
    }
    return { count: now.length, over, blocking: this.blocking };
  }

  #setBlocking(on, count) {
    if (on === this.blocking) return;
    this.blocking = on;
    this.bus.emit(on ? 'displays.blocking' : 'displays.cleared', { count, allowed: this.policy.displays.max });
  }

  #blackout(extras) {
    const want = new Map(extras.map((d) => [d.id, d]));
    for (const [id, w] of this.covers) if (!want.has(id)) { try { w.destroy(); } catch { /* gone */ } this.covers.delete(id); }
    for (const [id, d] of want) {
      if (this.covers.has(id)) continue;
      const w = new this.e.BrowserWindow({ ...d.bounds, frame: false, show: true, focusable: false, skipTaskbar: true, alwaysOnTop: true, backgroundColor: '#000000', resizable: false, movable: false, hasShadow: false, fullscreenable: false });
      w.setAlwaysOnTop(true, 'screen-saver');
      w.setIgnoreMouseEvents(false);
      w.loadURL('data:text/html,<body style="margin:0;background:#000"></body>');
      this.covers.set(id, w);
    }
  }

  status() {
    return { count: this.last.length, blocking: this.blocking, covers: this.covers.size };
  }
}
