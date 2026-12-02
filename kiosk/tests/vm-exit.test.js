import test from 'node:test';
import assert from 'node:assert/strict';
import { scoreVm, judgeVm, matchVendor, vendorFromMac } from '../src/core/vm-detect.js';
import { ExitPolicy } from '../src/core/exit-policy.js';
import { KeyRing, generateSigningKeyPair, signEd25519 } from '../src/core/crypto.js';
import { canonical } from '../src/core/util.js';
import { buildPolicy } from '../src/core/policy.js';

test('vendor strings and MAC prefixes resolve to vendors', () => {
  assert.equal(matchVendor('VMware, Inc.').id, 'vmware');
  assert.equal(matchVendor('innotek GmbH').id, 'virtualbox');
  assert.equal(matchVendor('Dell Inc.'), null);
  assert.equal(vendorFromMac('08:00:27:AA:BB:CC'), 'virtualbox');
  assert.equal(vendorFromMac('aa:bb:cc:dd:ee:ff'), null);
});

test('a physical Windows host running as Hyper-V root partition is not a VM', () => {
  const r = scoreVm({ hypervisorBit: true, hypervisorRootPartition: true, hypervisorVendor: 'Microsoft Hv', smbios: { manufacturer: 'LENOVO', product: '20XW' } });
  assert.equal(r.score, 0);
  assert.equal(judgeVm(r, {}).decision, 'pass');
});

test('VirtualBox guest with several signals is blocked with high confidence', () => {
  const r = scoreVm({ smbios: { manufacturer: 'innotek GmbH', product: 'VirtualBox' }, macs: ['08:00:27:11:22:33'], processes: ['VBoxService.exe'] });
  const j = judgeVm(r, { minScoreToBlock: 60 });
  assert.equal(j.vendor, 'virtualbox');
  assert.equal(j.decision, 'block');
  assert.equal(j.confidence, 'high');
  assert.equal(j.name, 'VirtualBox');
});

test('a lone weak hypervisor bit stays under the block threshold; flag/allow policies soften only local VMs', () => {
  const weak = scoreVm({ hypervisorBit: true });
  assert.equal(judgeVm(weak, {}).decision, 'pass');
  const strong = scoreVm({ smbios: { manufacturer: 'QEMU' }, hypervisorBit: true, hypervisorVendor: 'KVMKVMKVM' });
  assert.equal(judgeVm(strong, { action: 'flag' }).decision, 'flag');
  assert.equal(judgeVm(strong, { action: 'allow' }).decision, 'pass');
  const rdp = scoreVm({ remoteSession: true });
  assert.equal(judgeVm(rdp, { action: 'allow' }).decision, 'block', 'remote desktop is never allowed');
  assert.equal(judgeVm(rdp, {}).name, 'Remote desktop');
});

function exitFixture(over = {}) {
  const { publicKey, privateKey, publicRaw } = generateSigningKeyPair();
  const keyRing = new KeyRing([{ kid: 'k1', publicKey: publicRaw }]);
  const sign = (payload) => ({ payload: { typ: 'exit', ...payload }, kid: 'k1', sig: signEd25519(privateKey, canonical({ typ: 'exit', ...payload })) });
  const logs = [];
  const { policy } = buildPolicy({});
  const calls = { pin: 0 };
  const api = {
    exitRequest: async () => ({ allowed: false }),
    exitPin: async ({ pin }) => { calls.pin++; return pin === '123456' ? { ok: true, token: sign({ sid: 's1', jti: `j${calls.pin}`, reason: 'pin' }) } : { ok: false }; },
    ...over.api,
  };
  let t = 1000;
  const ep = new ExitPolicy({ keyRing, api, logger: { append: (type, p) => logs.push([type, p]) }, policy, sessionIdRef: () => 's1', instanceId: 'i1', clock: { now: () => t } });
  return { ep, sign, logs, calls, advance: (ms) => { t += ms; }, policy };
}

test('exit tokens: wrong session, wrong device, replay and forgery are all refused', () => {
  const { ep, sign } = exitFixture();
  assert.equal(ep.verifyToken(sign({ sid: 'other', jti: 'a' })).reason, 'wrong_session');
  assert.equal(ep.verifyToken(sign({ sid: 's1', jti: 'b', inst: 'zzz' })).reason, 'wrong_device');
  assert.equal(ep.verifyToken(sign({ sid: 's1', jti: 'c' })).ok, true);
  assert.equal(ep.verifyToken(sign({ sid: 's1', jti: 'c' })).reason, 'already_used');
  const forged = sign({ sid: 's1', jti: 'd' });
  forged.payload.sid = 's1'; forged.sig = forged.sig.slice(0, -4) + 'AAAA';
  assert.throws(() => ep.verifyToken(forged), /signature/);
});

test('requestExit: refused while the exam is live, released by a signed server token, offline gives guidance', async () => {
  let mode = 'deny';
  const f = exitFixture({ api: { exitRequest: async () => {
    if (mode === 'offline') { const e = new Error('x'); e.network = true; throw e; }
    return mode === 'deny' ? { allowed: false } : { allowed: true, token: f.sign({ sid: 's1', jti: 'z1', reason: 'submitted' }) };
  } } });
  assert.equal((await f.ep.requestExit()).reason, 'exam_in_progress');
  mode = 'offline';
  const off = await f.ep.requestExit();
  assert.equal(off.reason, 'offline');
  assert.match(off.guidance, /exit code/);
  mode = 'allow';
  assert.deepEqual(await f.ep.requestExit({ submitted: true }), { ok: true, via: 'token' });
  assert.ok(f.logs.some(([t]) => t === 'kiosk_exit_released'));
});

test('PIN: format check, lockout after N failures, correct PIN released only via a signed token', async () => {
  const f = exitFixture();
  assert.equal((await f.ep.enterPin('12ab')).reason, 'pin_format');
  assert.equal(f.calls.pin, 0, 'malformed PIN never reaches the server');
  const n = f.policy.exit.pinAttempts;
  let last;
  for (let i = 0; i < n; i++) last = await f.ep.enterPin('999999');
  assert.equal(last.reason, 'pin_locked');
  assert.equal((await f.ep.enterPin('123456')).reason, 'pin_locked', 'locked even for the right PIN');
  f.advance(f.policy.exit.pinLockMs + 1);
  assert.deepEqual(await f.ep.enterPin('123456'), { ok: true, via: 'pin' });
});

test('offline code: base64url signed document accepted once, garbage rejected', () => {
  const f = exitFixture();
  const doc = f.sign({ sid: 's1', jti: 'perm1', reason: 'invigilator_permit' });
  const code = Buffer.from(JSON.stringify(doc)).toString('base64url');
  assert.equal(f.ep.enterCode('!!!').reason, 'code_format');
  assert.deepEqual(f.ep.enterCode(code), { ok: true, via: 'code' });
  assert.equal(f.ep.enterCode(code).reason, 'already_used');
});
