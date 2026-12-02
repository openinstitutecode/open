// Platform probes: they gather raw facts (BIOS strings, adapters, processes, USB devices, network state) with OS tools and, when the
// native addon is loaded, with direct API calls. Parsers are separate pure functions so they can be tested without an OS.
import fs from 'node:fs';
import os from 'node:os';
import { run, powershell, parseCsvLine, parseKeyValueBlocks } from './platform.js';

// ── parsers (pure)
export function parseTasklistCsv(text) {
  return String(text).split(/\r?\n/).filter(Boolean).map((l) => {
    const c = parseCsvLine(l);
    return { name: c[0], pid: Number(c[1]) || 0, session: c[2] };
  }).filter((p) => p.name);
}

export function parsePsOutput(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/.exec(line);
    if (m) out.push({ pid: Number(m[1]), ppid: Number(m[2]), user: m[3], path: m[4], name: m[4].split('/').pop().split(' -')[0].trim() });
  }
  return out;
}

export function parseJsonLoose(text, fallback = null) {
  const t = String(text).trim();
  if (!t) return fallback;
  try {
    const j = JSON.parse(t);
    return j;
  } catch {
    return fallback;
  }
}

export const asArray = (v) => (v === null || v === undefined ? [] : Array.isArray(v) ? v : [v]);

export function parseDmi(files) {
  const g = (k) => (files[k] || '').trim();
  return {
    manufacturer: g('sys_vendor'), product: g('product_name'), biosVendor: g('bios_vendor'), biosVersion: g('bios_version'),
    boardVendor: g('board_vendor'), boardProduct: g('board_name'), serial: g('product_serial'), family: g('product_family'),
  };
}

export function parseIoregUsb(text) {
  const out = [];
  let cur = null;
  for (const line of String(text).split(/\r?\n/)) {
    const m = /\+-o\s+(.+?)\s+<class (IOUSBHostDevice|IOUSBDevice)/.exec(line);
    if (m) { cur = { name: m[1], vendorId: null, productId: null, serial: null, classes: [] }; out.push(cur); continue; }
    if (!cur) continue;
    let v;
    if ((v = /"idVendor" = (\d+)/.exec(line))) cur.vendorId = Number(v[1]);
    else if ((v = /"idProduct" = (\d+)/.exec(line))) cur.productId = Number(v[1]);
    else if ((v = /"USB Serial Number" = "(.*)"/.exec(line))) cur.serial = v[1];
    else if ((v = /"bDeviceClass" = (\d+)/.exec(line))) cur.classes.push(Number(v[1]));
  }
  return out;
}

export function parseLsusb(text) {
  return String(text).split(/\r?\n/).map((l) => /^Bus (\d+) Device (\d+): ID ([0-9a-f]{4}):([0-9a-f]{4})\s*(.*)$/i.exec(l)).filter(Boolean)
    .map((m) => ({ bus: m[1], device: m[2], vendorId: parseInt(m[3], 16), productId: parseInt(m[4], 16), name: m[5] || 'USB device' }));
}

export function parseRoute(text, platformId) {
  const rows = [];
  for (const line of String(text).split(/\r?\n/)) {
    const c = line.trim().split(/\s+/);
    if (platformId === 'windows') {
      if (/^\d+\.\d+\.\d+\.\d+$/.test(c[0]) && /^\d+\.\d+\.\d+\.\d+$/.test(c[1])) rows.push({ dest: c[0], mask: c[1], gateway: c[2], iface: c[3], metric: Number(c[4]) });
    } else if (platformId === 'macos' || platformId === 'linux') {
      if (c.length >= 4 && /^[\da-f:.\/]+$|^default$/i.test(c[0])) rows.push({ dest: c[0], gateway: c[1], flags: c[2], iface: c[c.length - 1] });
    }
  }
  return rows;
}

// ── collectors
async function readSys(dir, names) {
  const out = {};
  for (const n of names) {
    try { out[n] = fs.readFileSync(`${dir}/${n}`, 'utf8'); } catch { out[n] = ''; }
  }
  return out;
}

export function macAddresses(osmod = os) {
  const out = [];
  for (const list of Object.values(osmod.networkInterfaces())) for (const i of list || []) if (i.mac && i.mac !== '00:00:00:00:00:00') out.push(i.mac.toLowerCase());
  return [...new Set(out)];
}

export async function collectVmSignals(info, { native = null, osmod = os } = {}) {
  const s = { smbios: {}, macs: macAddresses(osmod), diskModels: [], gpuNames: [], cpuModel: info.cpuModel || '', processes: [], services: [], drivers: [], registryHits: [], files: [], hypervisorBit: null, hypervisorVendor: null, hypervisorRootPartition: null, remoteSession: false, cpuTimingJitter: null, thermalSensors: null };
  const nat = native?.vmSignals ? safe(() => native.vmSignals()) : null;
  if (nat) Object.assign(s, { hypervisorBit: nat.hypervisorBit ?? null, hypervisorVendor: nat.hypervisorVendor ?? null, hypervisorRootPartition: nat.rootPartition ?? null, remoteSession: !!nat.remoteSession, smbios: { ...s.smbios, ...(nat.smbios || {}) } });
  s.cpuTimingJitter = timingJitter();
  if (info.id === 'windows') {
    s.remoteSession ||= /^RDP-/i.test(process.env.SESSIONNAME || '') || !!process.env.CLIENTNAME && /^RDP-/i.test(process.env.SESSIONNAME || '');
    const ps = await powershell(`$o=@{};$cs=Get-CimInstance Win32_ComputerSystem;$b=Get-CimInstance Win32_BIOS;$bb=Get-CimInstance Win32_BaseBoard;
$o.cs=@{Manufacturer=$cs.Manufacturer;Model=$cs.Model;Hyp=$cs.HypervisorPresent};$o.bios=@{M=$b.Manufacturer;V=$b.SMBIOSBIOSVersion;S=$b.SerialNumber};
$o.bb=@{M=$bb.Manufacturer;P=$bb.Product};$o.disks=@(Get-CimInstance Win32_DiskDrive|%{$_.Model});$o.gpus=@(Get-CimInstance Win32_VideoController|%{$_.Name});
$o.svc=@(Get-Service|?{$_.Name -match 'vbox|vmtools|vmci|vmhgfs|prl_|qemu|xen|hv'}|%{$_.Name});
$o.reg=@('HKLM:\\SOFTWARE\\VMware, Inc.\\VMware Tools','HKLM:\\SOFTWARE\\Oracle\\VirtualBox Guest Additions','HKLM:\\SYSTEM\\CurrentControlSet\\Services\\VBoxGuest','HKLM:\\SOFTWARE\\Parallels\\Parallels Tools'|?{Test-Path $_});
$o|ConvertTo-Json -Depth 4 -Compress`);
    const j = parseJsonLoose(ps.stdout, {});
    s.smbios = { ...s.smbios, manufacturer: j.cs?.Manufacturer || s.smbios.manufacturer, product: j.cs?.Model || s.smbios.product, biosVendor: j.bios?.M || '', biosVersion: j.bios?.V || '', serial: j.bios?.S || '', boardVendor: j.bb?.M || '', boardProduct: j.bb?.P || '' };
    if (s.hypervisorBit === null && j.cs?.Hyp !== undefined) s.hypervisorBit = !!j.cs.Hyp;
    s.diskModels = asArray(j.disks); s.gpuNames = asArray(j.gpus); s.services = asArray(j.svc); s.registryHits = asArray(j.reg);
  } else if (info.id === 'macos') {
    const [vmm, model, feats, ioreg] = await Promise.all([
      run('sysctl', ['-n', 'kern.hv_vmm_present']).catch(() => ({ stdout: '' })), run('sysctl', ['-n', 'hw.model']).catch(() => ({ stdout: '' })),
      run('sysctl', ['-n', 'machdep.cpu.features']).catch(() => ({ stdout: '' })), run('ioreg', ['-l', '-w0', '-d1', '-c', 'IOPlatformExpertDevice']).catch(() => ({ stdout: '' })),
    ]);
    if (s.hypervisorBit === null) s.hypervisorBit = vmm.stdout.trim() === '1' || /\bVMM\b/.test(feats.stdout);
    const man = /"manufacturer" = <"(.*?)">/.exec(ioreg.stdout)?.[1] || '';
    s.smbios = { ...s.smbios, manufacturer: man === 'Apple Inc.' ? '' : man, product: model.stdout.trim(), family: /"product-name" = <"(.*?)">/.exec(ioreg.stdout)?.[1] || '' };
    const disk = await run('diskutil', ['info', '-all']).catch(() => ({ stdout: '' }));
    s.diskModels = [...disk.stdout.matchAll(/Device \/ Media Name:\s*(.+)/g)].map((m) => m[1].trim());
  } else {
    const dmi = await readSys('/sys/class/dmi/id', ['sys_vendor', 'product_name', 'bios_vendor', 'bios_version', 'board_vendor', 'board_name', 'product_serial', 'product_family']);
    s.smbios = { ...s.smbios, ...parseDmi(dmi) };
    const cpu = (() => { try { return fs.readFileSync('/proc/cpuinfo', 'utf8'); } catch { return ''; } })();
    if (s.hypervisorBit === null) s.hypervisorBit = /^flags\s*:.*\bhypervisor\b/m.test(cpu);
    const det = await run('systemd-detect-virt', ['--vm']).catch(() => ({ stdout: 'none' }));
    if (det.stdout.trim() && det.stdout.trim() !== 'none') s.hypervisorVendor = det.stdout.trim();
    const mods = (() => { try { return fs.readFileSync('/proc/modules', 'utf8'); } catch { return ''; } })();
    s.drivers = mods.split('\n').map((l) => l.split(' ')[0]).filter(Boolean);
    s.thermalSensors = fs.existsSync('/sys/class/thermal/thermal_zone0');
  }
  return s;
}

const safe = (fn) => { try { return fn(); } catch { return null; } };

/** Measures how steady a tight loop is. Virtualised CPUs with trapped instructions show wider spread; used only as a weak hint. */
export function timingJitter(rounds = 20) {
  const t = [];
  for (let i = 0; i < rounds; i++) {
    const a = process.hrtime.bigint();
    let x = 0;
    for (let k = 0; k < 20000; k++) x += k % 7;
    t.push(Number(process.hrtime.bigint() - a));
    if (x < 0) return null;
  }
  const mean = t.reduce((p, c) => p + c, 0) / t.length;
  const sd = Math.sqrt(t.reduce((p, c) => p + (c - mean) ** 2, 0) / t.length);
  return mean ? sd / mean : null;
}

export async function listProcesses(info, { native = null } = {}) {
  if (native?.listProcesses) {
    const n = safe(() => native.listProcesses());
    if (Array.isArray(n)) return n.map((p) => ({ name: p.name, pid: p.pid, path: p.path || '', signer: p.signer ?? null, user: p.user || '' }));
  }
  if (info.id === 'windows') {
    const r = await run('tasklist', ['/FO', 'CSV', '/NH']);
    return parseTasklistCsv(r.stdout);
  }
  const r = await run('ps', ['-axo', 'pid=,ppid=,user=,comm=']);
  return parsePsOutput(r.stdout);
}

export async function listUsbDevices(info, { native = null } = {}) {
  if (native?.listUsb) {
    const n = safe(() => native.listUsb());
    if (Array.isArray(n)) return n;
  }
  if (info.id === 'windows') {
    const ps = await powershell("Get-PnpDevice -PresentOnly -Class USB,HIDClass,DiskDrive,Keyboard,Mouse,Camera,Image,MEDIA -ErrorAction SilentlyContinue | Select-Object InstanceId,FriendlyName,Class | ConvertTo-Json -Compress");
    return asArray(parseJsonLoose(ps.stdout, [])).map((d) => {
      const m = /VID_([0-9A-F]{4})&PID_([0-9A-F]{4})/i.exec(d.InstanceId || '');
      return { id: d.InstanceId, name: d.FriendlyName || 'USB device', class: d.Class, vendorId: m ? parseInt(m[1], 16) : null, productId: m ? parseInt(m[2], 16) : null };
    });
  }
  if (info.id === 'macos') {
    const r = await run('ioreg', ['-p', 'IOUSB', '-l', '-w0']);
    return parseIoregUsb(r.stdout).map((d) => ({ id: `${d.vendorId}:${d.productId}:${d.serial || d.name}`, ...d, class: d.classes.includes(8) ? 'storage' : d.classes.includes(3) ? 'hid' : 'other' }));
  }
  const r = await run('lsusb', []).catch(() => ({ stdout: '' }));
  return parseLsusb(r.stdout).map((d) => ({ id: `${d.bus}:${d.device}:${d.vendorId}:${d.productId}`, ...d, class: /keyboard|mouse|hid/i.test(d.name) ? 'hid' : /storage|flash|disk/i.test(d.name) ? 'storage' : 'other' }));
}

export async function listNetwork(info) {
  const ifaces = os.networkInterfaces();
  const names = Object.keys(ifaces);
  let routes = [];
  let proxy = { http: null, https: null, pac: null };
  if (info.id === 'windows') {
    routes = parseRoute((await run('route', ['print', '-4'])).stdout, 'windows');
    const ps = await powershell("$k=Get-ItemProperty 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings';@{enable=$k.ProxyEnable;server=$k.ProxyServer;pac=$k.AutoConfigURL}|ConvertTo-Json -Compress");
    const j = parseJsonLoose(ps.stdout, {});
    if (j.enable) proxy.http = j.server || null;
    proxy.pac = j.pac || null;
  } else if (info.id === 'macos') {
    routes = parseRoute((await run('netstat', ['-rn', '-f', 'inet'])).stdout, 'macos');
    const r = await run('scutil', ['--proxy']).catch(() => ({ stdout: '' }));
    const kv = Object.fromEntries([...r.stdout.matchAll(/(\w+)\s*:\s*(.+)/g)].map((m) => [m[1], m[2].trim()]));
    if (kv.HTTPEnable === '1') proxy.http = `${kv.HTTPProxy}:${kv.HTTPPort}`;
    if (kv.HTTPSEnable === '1') proxy.https = `${kv.HTTPSProxy}:${kv.HTTPSPort}`;
    if (kv.ProxyAutoConfigEnable === '1') proxy.pac = kv.ProxyAutoConfigURLString || 'pac';
  } else {
    routes = parseRoute((await run('ip', ['route'])).stdout.replace(/^(\S+) via (\S+) dev (\S+).*$/gm, '$1 $2 UG $3'), 'linux');
  }
  const env = process.env;
  proxy = { ...proxy, http: proxy.http || env.HTTP_PROXY || env.http_proxy || null, https: proxy.https || env.HTTPS_PROXY || env.https_proxy || null };
  return { interfaces: names.map((n) => ({ name: n, addresses: (ifaces[n] || []).map((a) => a.address), mac: ifaces[n]?.[0]?.mac || '', internal: !!ifaces[n]?.[0]?.internal })), routes, proxy };
}

export { parseKeyValueBlocks };
