import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describeRules, RULE_IDS } from '../src/core/rules-summary.js';
import { buildPolicy, DEFAULT_POLICY } from '../src/core/policy.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const loadWording = () => {
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(here, '../src/renderer/ks-i18n.js'), 'utf8'), { window: win });
  return win.KS.i18n;
};

test('strict default policy describes the main restrictions and always allows assistive tech', () => {
  const r = describeRules(buildPolicy({}).policy);
  const no = r.notAllowed.map((x) => x.id);
  for (const id of ['leave_window', 'switch_desktop', 'clipboard', 'second_screen', 'screen_capture', 'other_programs']) assert.ok(no.includes(id), id);
  assert.ok(r.allowed.some((x) => x.id === 'assistive_tech'));
  assert.ok(r.watched.some((x) => x.id === 'webcam'));
});

test('a loosened policy moves items from "may not" to "may"', () => {
  const p = buildPolicy({ lockdown: { clipboard: 'allow', kiosk: { displays: { max: 2 } } } }).policy;
  const r = describeRules(p);
  assert.ok(r.allowed.some((x) => x.id === 'clipboard_any'));
  assert.ok(r.allowed.some((x) => x.id === 'screens_up_to' && x.n === 2));
  assert.ok(!r.notAllowed.some((x) => x.id === 'clipboard' || x.id === 'second_screen'));
});

test('every rule id has wording in English and Kiswahili, and the two languages have the same keys', () => {
  const { en, sw } = loadWording();
  for (const id of RULE_IDS) { assert.ok(en[`r.${id}`], `en r.${id}`); assert.ok(sw[`r.${id}`], `sw r.${id}`); }
  assert.deepEqual(Object.keys(sw).filter((k) => !(k in en)), [], 'sw has keys en lacks');
  assert.deepEqual(Object.keys(en).filter((k) => !(k in sw)), [], 'sw is missing keys');
});

test('describeRules only returns ids it declares, for random policies too', () => {
  const known = new Set(RULE_IDS);
  for (let i = 0; i < 50; i += 1) {
    const p = structuredClone(DEFAULT_POLICY);
    p.clipboard.mode = ['block', 'within_exam', 'allow'][i % 3];
    p.displays.max = 1 + (i % 3);
    p.usb.action = ['flag', 'lock', 'block_launch'][i % 3];
    p.media.requireWebcam = i % 2 === 0;
    const r = describeRules(p);
    for (const x of [...r.allowed, ...r.notAllowed, ...r.watched, ...r.limits]) assert.ok(known.has(x.id), x.id);
  }
});
