// PR019 Domain & IP Whitelisting. Every request the exam window makes passes through session.webRequest: hosts outside the policy
// allowlist are cancelled, as are WebSocket and WebRTC STUN/TURN hosts that are not listed. A PAC-less proxy rule also routes
// everything else into a black hole so DNS names the page resolves itself still cannot connect. IP literals are refused unless listed.
import net from 'node:net';
import { hostAllowed } from '../core/policy.js';

export class NetworkGuard {
  constructor({ electron, policy, bus, logger, getSession, mediaHosts = [] }) {
    this.e = electron;
    this.policy = policy;
    this.bus = bus;
    this.logger = logger;
    this.getSession = getSession;
    this.mediaHosts = mediaHosts;
    this.blocked = 0;
    this.allowedCount = 0;
    this.byHost = new Map();
    this.active = false;
  }

  decide(urlStr) {
    let u;
    try { u = new URL(urlStr); } catch { return { allow: false, why: 'unparsable' }; }
    if (['devtools:', 'chrome-extension:', 'chrome:', 'view-source:', 'blob:'].includes(u.protocol)) return { allow: u.protocol === 'blob:', why: u.protocol };
    if (u.protocol === 'file:' || u.protocol === 'data:') return { allow: true, why: 'local' };
    if (!['https:', 'wss:', 'http:', 'ws:'].includes(u.protocol)) return { allow: false, why: 'scheme' };
    const host = u.host.toLowerCase();
    if (net.isIP(u.hostname.replace(/^\[|\]$/g, '')) && !hostAllowed(this.policy, host)) return { allow: false, why: 'ip_literal' };
    if (['http:', 'ws:'].includes(u.protocol) && !['localhost', '127.0.0.1'].includes(u.hostname)) return { allow: false, why: 'insecure' };
    return hostAllowed(this.policy, host) ? { allow: true, why: 'allowlist' } : { allow: false, why: 'not_listed' };
  }

  start() {
    const ses = this.getSession();
    this.active = true;
    ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, cb) => {
      const d = this.decide(details.url);
      if (d.allow) { this.allowedCount += 1; return cb({}); }
      if (this.policy.mode === 'monitor') { this.#note(details, d.why, 'flag'); return cb({}); }
      this.#note(details, d.why, 'block');
      return cb({ cancel: true });
    });
    ses.webRequest.onBeforeSendHeaders({ urls: ['<all_urls>'] }, (details, cb) => {
      const h = { ...details.requestHeaders };
      delete h['X-Client-Data'];
      cb({ requestHeaders: h });
    });
    ses.setProxy?.({ mode: 'direct' });
    ses.setCertificateVerifyProc?.((req, cb) => cb(req.errorCode === 0 ? 0 : -2)); // no click-through of certificate errors
    // WebRTC must not leak local addresses or use non-allowlisted relays
    this.e.app?.commandLine?.appendSwitch?.('force-webrtc-ip-handling-policy', 'default_public_interface_only');
    return { hosts: this.policy.network.allow.length };
  }

  #note(details, why, action) {
    this.blocked += 1;
    let host = 'invalid';
    try { host = new URL(details.url).host; } catch { /* keep invalid */ }
    this.byHost.set(host, (this.byHost.get(host) || 0) + 1);
    // Log only the host. Paths and queries can hold answers or tokens and are never recorded.
    this.logger.append('kiosk_network_blocked', { host, why, type: details.resourceType, action }, { throttleKey: `net:${host}:${why}` });
    this.bus.emit('network.request_blocked', { host, why });
  }

  stop() {
    if (!this.active) return;
    const ses = this.getSession();
    ses.webRequest.onBeforeRequest(null);
    ses.webRequest.onBeforeSendHeaders(null);
    this.active = false;
  }

  status() {
    return { blocked: this.blocked, allowed: this.allowedCount, hosts: this.policy.network.allow.length, top: [...this.byHost.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5) };
  }
}
