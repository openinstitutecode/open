// PR020 VPN & Proxy Detection. Inspects network interfaces, the routing table, system proxy settings and running tunnel or
// intercepting-proxy tools. Findings are evidence for review: a university VPN is not misconduct, so policy decides per kind whether
// to block the exam or only record the finding.
import { norm } from './blocklist.js';

const IFACE_PATTERNS = [
  [/^(?:tun|tap|utun|ppp|ipsec|gpd|wg|wt|nordlynx|proton|mullvad|tailscale|zt)\d*/i, 'tunnel interface'],
  [/wintun|wireguard|openvpn|tap-windows|anyconnect|cisco|globalprotect|forticlient|pangp|nordlynx|expressvpn|surfshark|windscribe|tunnelbear|hotspot ?shield|cyberghost|protonvpn|mullvad|warp|tailscale|zerotier|hamachi/i, 'vpn adapter'],
  [/vethernet|hyper-v|virtualbox host-only|vmware network|vboxnet|vmnet|docker|br-[0-9a-f]{6}|virbr|wsl/i, 'virtual switch'],
];

const MITM_PROCESSES = ['fiddler', 'fiddler everywhere', 'fiddlerproxy', 'charles', 'mitmproxy', 'mitmweb', 'mitmdump', 'burp', 'burpsuite', 'proxyman', 'httptoolkit', 'zap', 'owasp zap', 'proxifier', 'sstap', 'wireshark'];
const TOR_PROCESSES = ['tor', 'tor browser', 'obfs4proxy', 'snowflake-client', 'i2pd', 'lyrebird'];
const TUNNEL_PROCESSES = ['openvpn', 'openvpn-gui', 'wireguard', 'wg-quick', 'nordvpn', 'nordvpnd', 'expressvpn', 'expressvpnd', 'protonvpn', 'surfshark', 'windscribe', 'mullvad-daemon', 'tailscaled', 'zerotier-one', 'cloudflare warp', 'warp-svc', 'vpnagent', 'vpnui', 'pangpa', 'forticlient', 'hamachi-2', 'ssh', 'sshuttle', 'ngrok', 'frpc', 'cloudflared', 'v2ray', 'xray', 'clash', 'shadowsocks', 'ss-local', 'trojan', 'sing-box'];
const LOCAL_PROXY = /^(?:https?:\/\/)?(?:127\.0\.0\.1|localhost|\[::1\]|0\.0\.0\.0):\d+/i;

export const isDefaultDest = (d) => d === '0.0.0.0' || d === 'default' || d === '0.0.0.0/0';

/** findings = [{ kind, severity, detail, vpn: bool }]. A finding of kind "virtual_switch" alone never blocks. */
export function analyseNetwork({ network, processes = [], listeners = [] }) {
  const findings = [];
  const add = (kind, severity, detail, extra = {}) => findings.push({ kind, severity, detail, ...extra });

  for (const i of network.interfaces || []) {
    if (i.internal) continue;
    for (const [re, label] of IFACE_PATTERNS) {
      if (re.test(i.name)) {
        add(label === 'virtual switch' ? 'virtual_switch' : 'tunnel_interface', label === 'virtual switch' ? 'low' : 'high', `${label}: ${i.name}`, { iface: i.name, vpn: label !== 'virtual switch' });
        break;
      }
    }
  }

  const defaults = (network.routes || []).filter((r) => isDefaultDest(r.dest));
  const vpnIfaces = new Set(findings.filter((f) => f.kind === 'tunnel_interface').map((f) => f.iface));
  for (const r of defaults) {
    const viaIface = r.iface && vpnIfaces.has(r.iface);
    const viaName = r.iface && IFACE_PATTERNS[0][0].test(r.iface);
    if (viaIface || viaName) add('default_route_via_tunnel', 'critical', `all traffic leaves through ${r.iface}`, { iface: r.iface, vpn: true });
  }
  const distinct = new Set(defaults.map((r) => r.iface));
  if (distinct.size > 1) add('multiple_default_routes', 'medium', `default routes on ${[...distinct].join(', ')}`);
  const splitHalves = (network.routes || []).filter((r) => ['0.0.0.0/1', '128.0.0.0/1'].includes(r.dest) || (r.mask === '128.0.0.0' && ['0.0.0.0', '128.0.0.0'].includes(r.dest)));
  if (splitHalves.length >= 2) add('split_default_route', 'high', 'two /1 routes cover the whole internet (typical of full-tunnel VPN clients)', { vpn: true });

  const px = network.proxy || {};
  for (const [k, v] of [['http', px.http], ['https', px.https]]) if (v) add(LOCAL_PROXY.test(v) ? 'local_proxy' : 'system_proxy', LOCAL_PROXY.test(v) ? 'high' : 'medium', `${k} proxy ${v}`, { proxy: true, local: LOCAL_PROXY.test(v) });
  if (px.pac) add('proxy_autoconfig', 'medium', `proxy auto-config ${px.pac}`, { proxy: true });

  const names = new Set(processes.map((p) => norm(p.name)));
  const hits = (list) => list.filter((n) => names.has(n));
  if (hits(MITM_PROCESSES).length) add('intercepting_proxy_tool', 'critical', `running: ${hits(MITM_PROCESSES).join(', ')}`, { proxy: true });
  if (hits(TOR_PROCESSES).length) add('tor', 'critical', `running: ${hits(TOR_PROCESSES).join(', ')}`, { vpn: true });
  if (hits(TUNNEL_PROCESSES).length) add('tunnel_tool', 'high', `running: ${hits(TUNNEL_PROCESSES).join(', ')}`, { vpn: true });
  for (const l of listeners) {
    if ([9050, 9150, 8888, 8080, 8118, 1080, 7890, 9090].includes(l.port) && /^(127\.|::1|localhost)/.test(l.address || '127.0.0.1')) add('local_listener', 'medium', `local proxy-like listener on port ${l.port}`, { proxy: true });
  }
  return findings;
}

/** Decides what the policy does with a finding list. Returns { block: bool, flag: bool, reasons: string[] }. */
export function decideNetwork(findings, { vpn = 'flag', proxy = 'flag' } = {}) {
  const reasons = [];
  let block = false;
  let flag = false;
  for (const f of findings) {
    if (f.kind === 'virtual_switch') continue;
    const mode = f.proxy ? proxy : f.vpn ? vpn : 'flag';
    if (mode === 'allow') continue;
    flag = true;
    reasons.push(f.detail);
    if (mode === 'block' && ['high', 'critical'].includes(f.severity)) block = true;
  }
  return { block, flag, reasons };
}

export class NetworkWatcher {
  constructor({ policy, info, bus, logger, probeNetwork, lister, native = null, clock = { now: () => Date.now() } }) {
    this.policy = policy;
    this.info = info;
    this.bus = bus;
    this.logger = logger;
    this.probeNetwork = probeNetwork;
    this.lister = lister;
    this.native = native;
    this.clock = clock;
    this.timer = null;
    this.prevSig = '';
    this.last = null;
  }

  async start() {
    this.stop();
    this.timer = setInterval(() => this.check().catch(() => {}), this.policy.network.checkMs);
    this.timer.unref?.();
    return this.check();
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
  }

  async check() {
    const [network, processes] = await Promise.all([this.probeNetwork(this.info), this.lister(this.info, { native: this.native })]);
    const listeners = this.native?.listListeners ? this.native.listListeners() : [];
    const findings = analyseNetwork({ network, processes, listeners });
    const verdict = decideNetwork(findings, this.policy.network);
    this.last = { at: this.clock.now(), findings, ...verdict, interfaces: network.interfaces.map((i) => i.name) };
    const sig = findings.map((f) => `${f.kind}:${f.detail}`).sort().join('|');
    const names = network.interfaces.map((i) => i.name).sort().join(',');
    if (sig !== this.prevSig && findings.some((f) => f.kind !== 'virtual_switch')) {
      this.logger.append('kiosk_vpn_detected', { findings: findings.filter((f) => f.kind !== 'virtual_switch').map((f) => ({ kind: f.kind, detail: f.detail })), decision: verdict.block ? 'block' : 'flag' });
    }
    if (names !== this.names && this.names !== undefined) this.bus.emit('network.interfaces_changed', { from: this.names, to: names });
    this.names = names;
    this.prevSig = sig;
    this.bus.emit(verdict.block ? 'network.blocked' : 'network.clear', this.last);
    return this.last;
  }
}
