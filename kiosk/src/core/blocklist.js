// PR014 data: the prohibited-application blocklist. A built-in list ships with the kiosk; the server can extend it with a signed
// document (typ "blocklist") so new tools are covered without a new release. An entry matches a running process by executable name,
// by full path glob, or by the application bundle name. Entries never match the kiosk itself, the operating system or approved
// assistive technology (those are removed by the scanner before matching).
import { globToRegExp } from './util.js';

export const CATEGORIES = ['remote_desktop', 'screen_share', 'recorder', 'messaging', 'ai_overlay', 'debugger', 'automation', 'vm', 'vpn_proxy', 'browser_helper'];

const E = (id, category, names, extra = {}) => ({ id, category, names, severity: 'high', ...extra });

export const BUILTIN_ENTRIES = [
  E('teamviewer', 'remote_desktop', ['teamviewer', 'teamviewer_service', 'teamviewer_desktop', 'tv_w32', 'tv_x64'], { severity: 'critical' }),
  E('anydesk', 'remote_desktop', ['anydesk'], { severity: 'critical' }),
  E('rustdesk', 'remote_desktop', ['rustdesk'], { severity: 'critical' }),
  E('chrome-remote', 'remote_desktop', ['remoting_host', 'chrome remote desktop host'], { severity: 'critical' }),
  E('vnc', 'remote_desktop', ['vncviewer', 'vncserver', 'winvnc', 'tvnserver', 'tightvnc', 'realvnc', 'vnc server', 'screensharingd'], { severity: 'critical' }),
  E('ultraviewer', 'remote_desktop', ['ultraviewer', 'ultraviewer_desktop'], { severity: 'critical' }),
  E('splashtop', 'remote_desktop', ['splashtop', 'srserver', 'strwinclt'], { severity: 'critical' }),
  E('rdp-client', 'remote_desktop', ['mstsc', 'msrdc', 'microsoft remote desktop'], { severity: 'critical' }),
  E('parsec', 'remote_desktop', ['parsecd', 'parsec'], { severity: 'critical' }),
  E('zoom', 'screen_share', ['zoom', 'zoom.us', 'cpthost', 'zoomit']),
  E('teams', 'screen_share', ['teams', 'ms-teams', 'msteams', 'microsoft teams']),
  E('skype', 'screen_share', ['skype', 'skypeapp', 'skypehost']),
  E('webex', 'screen_share', ['webex', 'webexmta', 'ciscowebexstart', 'atmgr']),
  E('meet-helper', 'screen_share', ['google meet', 'gotomeeting', 'g2mcomm', 'g2mlauncher', 'bluejeans']),
  E('discord', 'messaging', ['discord', 'discordptb', 'discordcanary', 'update.exe --processstart discord']),
  E('slack', 'messaging', ['slack']),
  E('whatsapp', 'messaging', ['whatsapp', 'whatsapp.root']),
  E('telegram', 'messaging', ['telegram', 'telegramdesktop']),
  E('signal', 'messaging', ['signal']),
  E('wechat', 'messaging', ['wechat', 'weixin']),
  E('messenger', 'messaging', ['messenger', 'facebook messenger']),
  E('imessage', 'messaging', ['messages', 'imagent'], { severity: 'medium', macOnly: true }),
  E('obs', 'recorder', ['obs', 'obs64', 'obs32', 'obs-studio', 'obs-ffmpeg-mux'], { severity: 'critical' }),
  E('streamlabs', 'recorder', ['streamlabs', 'streamlabs obs', 'slobs']),
  E('xsplit', 'recorder', ['xsplit', 'xsplit.core', 'xsplit.broadcaster']),
  E('bandicam', 'recorder', ['bandicam', 'bdcam', 'bdcam64']),
  E('camtasia', 'recorder', ['camtasia', 'camrecorder', 'camtasiastudio']),
  E('screenflow', 'recorder', ['screenflow']),
  E('quicktime', 'recorder', ['quicktime player', 'quicktimeplayerx'], { macOnly: true }),
  E('sharex', 'recorder', ['sharex']),
  E('snipping', 'recorder', ['snippingtool', 'screenclippinghost', 'screencapture', 'screenshot', 'greenshot', 'lightshot', 'snagit', 'snagit32', 'snagiteditor'], { severity: 'medium' }),
  E('nvidia-share', 'recorder', ['nvidia share', 'nvsphelper64', 'nvcontainer'], { severity: 'medium', defaultAction: 'flag' }),
  E('xbox-gamebar', 'recorder', ['gamebar', 'gamebarftserver', 'gamebarpresencewriter'], { severity: 'medium' }),
  E('chatgpt', 'ai_overlay', ['chatgpt', 'chatgptdesktop']),
  E('claude', 'ai_overlay', ['claude', 'claude desktop']),
  E('copilot', 'ai_overlay', ['copilot', 'microsoft copilot', 'windowscopilot', 'copilotnative', 'm365copilot']),
  E('gemini', 'ai_overlay', ['gemini']),
  E('perplexity', 'ai_overlay', ['perplexity']),
  E('cluely', 'ai_overlay', ['cluely', 'interviewcoder', 'interview coder', 'finalround', 'parakeet']),
  E('ocr-overlays', 'ai_overlay', ['textsniper', 'capture2text', 'powertoys.textextractor', 'powertoys.powerocr', 'quickocr']),
  E('wox-launchers', 'automation', ['alfred', 'raycast', 'launchbar', 'quicksilver', 'ueli', 'flow.launcher', 'wox', 'keypirinha'], { severity: 'medium' }),
  E('autohotkey', 'automation', ['autohotkey', 'autohotkey64', 'autohotkeyu64', 'autohotkeyu32'], { severity: 'critical' }),
  E('macro-tools', 'automation', ['keyboard maestro', 'keyboardmaestro', 'bettertouchtool', 'hammerspoon', 'karabiner_grabber', 'karabiner-elements', 'autoit3', 'sikulix', 'pulover', 'macro recorder'], { severity: 'critical' }),
  E('debugger-win', 'debugger', ['x64dbg', 'x32dbg', 'ollydbg', 'windbg', 'windbgx', 'ida', 'ida64', 'idaq', 'idaq64', 'cheatengine', 'cheatengine-x86_64', 'processhacker', 'procexp', 'procexp64', 'procmon', 'procmon64', 'dnspy', 'ilspy', 'ghidrarun', 'immunitydebugger', 'scylla', 'apimonitor'], { severity: 'critical' }),
  E('debugger-unix', 'debugger', ['lldb', 'gdb', 'frida', 'frida-server', 'strace', 'ltrace', 'dtrace', 'dtruss', 'fs_usage', 'instruments', 'hopper disassembler'], { severity: 'critical' }),
  E('devtools-helpers', 'debugger', ['wireshark', 'dumpcap', 'tshark', 'tcpdump', 'networkminer', 'burpsuite', 'burp', 'zap', 'owasp zap'], { severity: 'critical' }),
  E('proxy-tools', 'vpn_proxy', ['fiddler', 'fiddler everywhere', 'charles', 'mitmproxy', 'mitmweb', 'proxyman', 'httptoolkit', 'proxifier', 'sstap'], { severity: 'critical' }),
  E('tor', 'vpn_proxy', ['tor', 'tor browser', 'obfs4proxy', 'i2pd'], { severity: 'critical' }),
  E('vpn-clients', 'vpn_proxy', ['openvpn', 'openvpn-gui', 'wireguard', 'nordvpn', 'expressvpn', 'protonvpn', 'surfshark', 'cyberghost', 'windscribe', 'mullvad vpn', 'hotspotshield', 'tunnelbear', 'psiphon3', 'lantern', 'cloudflare warp', 'warp-svc', 'tailscale', 'tailscaled', 'zerotier', 'zerotier-one', 'hamachi', 'logmein hamachi'], { severity: 'high' }),
  E('virtual-machines', 'vm', ['vmware', 'vmware-vmx', 'vmplayer', 'vmware-hostd', 'virtualbox', 'virtualboxvm', 'vboxsvc', 'vboxheadless', 'parallels desktop', 'prl_client_app', 'prl_vm_app', 'qemu-system-x86_64', 'qemu-system-aarch64', 'utm', 'vmmem', 'vmmemwsl', 'bluestacks', 'hv-vmms', 'vmcompute', 'multipass', 'docker', 'docker desktop', 'wsl', 'wslhost'], { severity: 'critical' }),
  E('virtual-camera', 'browser_helper', ['obs-virtualcam', 'manycam', 'manycamservice', 'snap camera', 'camtwist', 'splitcam', 'webcammax', 'chromacam', 'vcam', 'droidcam', 'droidcamx', 'iriunwebcam', 'epoccam', 'camo', 'mmhmm', 'ndi-virtual-input'], { severity: 'critical' }),
  E('notes-sync', 'browser_helper', ['notion', 'evernote', 'onenote', 'obsidian', 'onenote.exe', 'stickynot', 'stickies'], { severity: 'medium' }),
  E('cloud-storage', 'browser_helper', ['dropbox', 'onedrive', 'googledrivefs', 'google drive', 'box sync', 'megasync'], { severity: 'low', defaultAction: 'flag' }),
];

export class Blocklist {
  constructor({ entries = BUILTIN_ENTRIES, os = 'windows' } = {}) {
    this.os = os;
    this.version = 0;
    this.entries = [];
    this.index = new Map();
    this.globs = [];
    this.allow = new Set();
    this.setEntries(entries);
  }

  setEntries(entries) {
    this.entries = entries.filter((e) => !(e.macOnly && this.os !== 'macos') && !(e.winOnly && this.os !== 'windows'));
    this.index = new Map();
    this.globs = [];
    for (const e of this.entries) {
      for (const n of e.names || []) this.index.set(norm(n), e);
      for (const g of e.pathGlobs || []) this.globs.push({ re: globToRegExp(g), entry: e });
    }
  }

  /** Applies a verified blocklist document payload ({ version, entries, remove, allow }). Older versions are ignored. */
  applySigned(payload) {
    if (!payload || !Number.isInteger(payload.version) || payload.version <= this.version) return { applied: false, version: this.version };
    const removed = new Set(payload.remove || []);
    const byId = new Map(this.entries.filter((e) => !removed.has(e.id)).map((e) => [e.id, e]));
    for (const e of payload.entries || []) if (e?.id && (Array.isArray(e.names) || Array.isArray(e.pathGlobs))) byId.set(e.id, { severity: 'high', category: 'automation', ...e, remote: true });
    this.setEntries([...byId.values()]);
    this.allow = new Set((payload.allow || []).map(norm));
    this.version = payload.version;
    return { applied: true, version: this.version, entries: this.entries.length };
  }

  /** Returns the matching entry or null. `proc` is { name, path? }. */
  match(proc) {
    const n = norm(proc.name);
    if (this.allow.has(n)) return null;
    const hit = this.index.get(n) || this.index.get(n.replace(/\.(exe|app|bin)$/, ''));
    if (hit) return hit;
    if (proc.path) {
      const p = proc.path.replace(/\\/g, '/');
      for (const g of this.globs) if (g.re.test(p)) return g.entry;
      const bundle = /\/([^/]+)\.app(?:\/|$)/.exec(p)?.[1];
      if (bundle) return this.index.get(norm(bundle)) || null;
    }
    return null;
  }
}

export const norm = (s) => String(s || '').trim().toLowerCase().replace(/\.exe$/, '');
