// PR013 VM & Hypervisor Detection: scoring engine.
// Detection is evidence-weighted, not a single switch. A strong vendor string (VMware, VirtualBox, Parallels, QEMU) on its own is
// enough to block; weak hints (a set hypervisor CPU bit) are not, because a physical Windows machine with Virtualization-Based
// Security runs as the root partition of Hyper-V and reports the same bit. The probes live in probes.js; this file only judges.

const VENDORS = [
  { id: 'vmware', name: 'VMware', patterns: [/vmware/i, /vmw(?:are)?\b/i, /vmxnet/i, /vmci/i] },
  { id: 'virtualbox', name: 'VirtualBox', patterns: [/virtualbox/i, /\bvbox/i, /innotek/i, /oracle vm/i] },
  { id: 'parallels', name: 'Parallels', patterns: [/parallels/i, /prl[_ ]/i] },
  { id: 'qemu', name: 'QEMU/KVM', patterns: [/qemu/i, /\bkvm\b/i, /bochs/i, /standard pc \((?:q35|i440fx)/i, /virtio/i, /red hat virtio/i] },
  { id: 'hyperv', name: 'Microsoft Hyper-V', patterns: [/microsoft corporation.*virtual machine/i, /^virtual machine$/i, /hyper-?v/i, /vmbus/i] },
  { id: 'xen', name: 'Xen', patterns: [/\bxen\b/i, /hvm domu/i] },
  { id: 'apple-vz', name: 'Apple Virtualization', patterns: [/virtualmac/i, /apple virtual/i] },
  { id: 'utm', name: 'UTM/QEMU', patterns: [/\butm\b/i] },
  { id: 'bluestacks', name: 'Android emulator', patterns: [/bluestacks/i, /nox ?player/i, /ldplayer/i] },
  { id: 'sandbox', name: 'Sandbox', patterns: [/sandboxie/i, /windows sandbox/i, /wdagutility/i] },
];

/** Known virtual-NIC vendor prefixes (OUI) lower-case, colon separated. */
export const VM_MAC_PREFIXES = {
  '00:05:69': 'vmware', '00:0c:29': 'vmware', '00:1c:14': 'vmware', '00:50:56': 'vmware',
  '08:00:27': 'virtualbox', '0a:00:27': 'virtualbox',
  '00:1c:42': 'parallels',
  '00:15:5d': 'hyperv',
  '52:54:00': 'qemu',
  '00:16:3e': 'xen',
  '00:03:ff': 'hyperv',
};

export const VM_PROCESS_NAMES = [
  'vmtoolsd', 'vmwaretray', 'vmwareuser', 'vboxservice', 'vboxtray', 'vboxclient', 'prl_tools', 'prl_cc', 'qemu-ga', 'spice-vdagent',
  'vmsrvc', 'vmusrvc', 'xenservice', 'utmd', 'wsl', 'sandboxiedcomsvc',
];

export const VM_DRIVER_HINTS = ['vboxguest', 'vboxsf', 'vmhgfs', 'vmmouse', 'vmware', 'vmci', 'vsock', 'virtio', 'hv_vmbus', 'hv_storvsc', 'xen_', 'prl_'];

const textOf = (...parts) => parts.filter(Boolean).join(' | ');

export function matchVendor(text) {
  const t = String(text || '');
  if (!t) return null;
  for (const v of VENDORS) if (v.patterns.some((p) => p.test(t))) return v;
  return null;
}

export function vendorFromMac(mac) {
  return VM_MAC_PREFIXES[String(mac).toLowerCase().slice(0, 8)] || null;
}

/**
 * signals = {
 *   hypervisorBit: bool|null, hypervisorVendor: string|null, hypervisorRootPartition: bool|null,
 *   smbios: { manufacturer, product, biosVendor, biosVersion, boardVendor, boardProduct, serial, family },
 *   macs: string[], diskModels: string[], gpuNames: string[], cpuModel: string,
 *   processes: string[], services: string[], drivers: string[], registryHits: string[], files: string[],
 *   remoteSession: bool, cpuTimingJitter: number|null, thermalSensors: bool|null,
 * }
 */
export function scoreVm(signals = {}) {
  const evidence = [];
  const vendors = new Map();
  let score = 0;
  const add = (points, source, detail, vendor = null) => {
    score += points;
    evidence.push({ source, detail, points, vendor });
    if (vendor) vendors.set(vendor, (vendors.get(vendor) || 0) + points);
  };

  const sm = signals.smbios || {};
  for (const [field, label, pts] of [
    ['manufacturer', 'system manufacturer', 55], ['product', 'system product', 55], ['biosVendor', 'BIOS vendor', 45],
    ['biosVersion', 'BIOS version', 30], ['boardVendor', 'baseboard vendor', 35], ['boardProduct', 'baseboard product', 35], ['family', 'system family', 25],
  ]) {
    const v = matchVendor(sm[field]);
    if (v) add(pts, 'smbios', `${label}: ${sm[field]}`, v.id);
  }
  if (sm.serial && /^(?:vmware-|0$|none$|system serial number$)/i.test(sm.serial)) add(15, 'smbios', `serial looks virtual: ${sm.serial}`);

  if (signals.hypervisorBit === true) {
    if (signals.hypervisorRootPartition === true) add(0, 'cpuid', 'Hypervisor present but this is the Hyper-V root partition (physical host with VBS/WSL2)');
    else if (signals.hypervisorVendor) {
      const v = matchVendor(signals.hypervisorVendor) || (/kvmkvmkvm/i.test(signals.hypervisorVendor) ? { id: 'qemu' } : /microsoft hv/i.test(signals.hypervisorVendor) ? { id: 'hyperv' } : null);
      add(v ? 55 : 35, 'cpuid', `hypervisor vendor ${signals.hypervisorVendor}`, v?.id || null);
    } else add(25, 'cpuid', 'CPUID hypervisor bit is set');
  }

  const macVendors = new Set();
  for (const m of signals.macs || []) {
    const id = vendorFromMac(m);
    if (id) macVendors.add(id);
  }
  for (const id of macVendors) add(id === 'hyperv' ? 20 : 30, 'network', `virtual network adapter prefix (${id})`, id);

  for (const d of signals.diskModels || []) {
    const v = matchVendor(d);
    if (v) { add(40, 'disk', `disk model ${d}`, v.id); break; }
  }
  for (const g of signals.gpuNames || []) {
    const v = matchVendor(g) || (/svga ii|basic render|llvmpipe|virgl|vmsvga/i.test(g) ? { id: 'unknown' } : null);
    if (v) { add(30, 'gpu', `display adapter ${g}`, v.id === 'unknown' ? null : v.id); break; }
  }
  const cm = matchVendor(signals.cpuModel);
  if (cm) add(35, 'cpu', `cpu model ${signals.cpuModel}`, cm.id);

  const procHits = (signals.processes || []).map((p) => String(p).toLowerCase().replace(/\.exe$/, '')).filter((p) => VM_PROCESS_NAMES.includes(p));
  if (procHits.length) add(40, 'process', `guest tools running: ${[...new Set(procHits)].join(', ')}`, matchVendor(procHits[0])?.id || null);
  const svcHits = (signals.services || []).filter((s) => matchVendor(s));
  if (svcHits.length) add(35, 'service', `guest services: ${svcHits.slice(0, 4).join(', ')}`, matchVendor(svcHits[0])?.id || null);
  const drvHits = (signals.drivers || []).filter((d) => VM_DRIVER_HINTS.some((h) => String(d).toLowerCase().includes(h)));
  if (drvHits.length) add(35, 'driver', `guest drivers loaded: ${drvHits.slice(0, 4).join(', ')}`, matchVendor(drvHits[0])?.id || null);
  if ((signals.registryHits || []).length) add(40, 'registry', `guest additions keys: ${signals.registryHits.slice(0, 3).join(', ')}`, matchVendor(signals.registryHits[0])?.id || null);
  if ((signals.files || []).length) add(30, 'files', `guest files present: ${signals.files.slice(0, 3).join(', ')}`);

  if (signals.thermalSensors === false && signals.cpuTimingJitter !== null && signals.cpuTimingJitter > 3) add(10, 'timing', 'high CPU timing jitter and no thermal sensors');
  if (signals.remoteSession === true) add(60, 'session', 'the exam is running inside a remote desktop session', 'remote');

  const top = [...vendors.entries()].sort((a, b) => b[1] - a[1])[0];
  return { score, vendor: top ? top[0] : null, evidence };
}

/** Final verdict from a score and the policy ({ action: block|flag|allow, minScoreToBlock }). */
export function judgeVm(result, policy = {}) {
  const min = policy.minScoreToBlock ?? 60;
  const isVm = result.score >= min;
  const remote = result.vendor === 'remote';
  const decision = !isVm ? 'pass' : policy.action === 'allow' && !remote ? 'pass' : policy.action === 'flag' && !remote ? 'flag' : 'block';
  return {
    ...result,
    isVm,
    remote,
    decision,
    confidence: result.score >= 100 ? 'high' : result.score >= min ? 'medium' : result.score >= 25 ? 'low' : 'none',
    name: VENDORS.find((v) => v.id === result.vendor)?.name || (remote ? 'Remote desktop' : null),
  };
}

export const summariseEvidence = (r) => textOf(...r.evidence.map((e) => `${e.source}: ${e.detail}`));
