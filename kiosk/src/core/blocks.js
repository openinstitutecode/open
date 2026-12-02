// Tracks every reason the exam is currently blocked (an extra monitor, a prohibited program, a USB drive...) and tells the
// interface when the set changes. The exam stays hidden behind the block screen until the set is empty again.
export class BlockManager {
  constructor({ bus }) {
    this.bus = bus;
    this.map = new Map();
  }

  set(id, info) {
    const had = this.map.has(id);
    this.map.set(id, { id, since: had ? this.map.get(id).since : Date.now(), ...info });
    if (!had) this.#changed();
  }

  clear(id) {
    if (this.map.delete(id)) this.#changed();
  }

  has(id) {
    return this.map.has(id);
  }

  get list() {
    return [...this.map.values()];
  }

  get blocked() {
    return this.map.size > 0;
  }

  #changed() {
    this.bus.emit('blocks.changed', { blocked: this.blocked, reasons: this.list });
  }
}
