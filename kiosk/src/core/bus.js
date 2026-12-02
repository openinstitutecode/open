// Minimal typed event bus. Modules publish facts; the controller and logger subscribe. Handlers never throw into publishers.
export class Bus {
  constructor() {
    this.map = new Map();
  }
  on(type, fn) {
    if (!this.map.has(type)) this.map.set(type, new Set());
    this.map.get(type).add(fn);
    return () => this.off(type, fn);
  }
  once(type, fn) {
    const off = this.on(type, (...a) => {
      off();
      fn(...a);
    });
    return off;
  }
  off(type, fn) {
    this.map.get(type)?.delete(fn);
  }
  emit(type, payload) {
    for (const fn of [...(this.map.get(type) || []), ...(this.map.get('*') || [])]) {
      try {
        const r = fn(payload, type);
        if (r && typeof r.catch === 'function') r.catch((e) => this.fault(type, e));
      } catch (e) {
        this.fault(type, e);
      }
    }
  }
  fault(type, e) {
    if (type !== 'bus.fault') this.emit('bus.fault', { type, message: String(e?.message || e) });
  }
}
