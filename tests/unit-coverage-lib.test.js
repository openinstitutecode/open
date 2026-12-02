// Unit tests for the coverage library and the media and recovery libraries' remaining branches (PRO-B9-QA-003). No server, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLcov, totals, areaOf, relPath, byArea, weakest, makeBaseline, gate, DEFAULT_FLOORS } from '../src/lib/coverage.js';
import { buildFilterArgs, pixelRect, isImage, isVideo, isAudio, MediaRedactError, decodePng, encodePng, redactPng } from '../src/lib/media-redact.js';
import { classify, isTransient, createResilientDb } from '../src/lib/resilient-db.js';
import { judgeFrame } from '../src/services/b9/PRO-B9-CAN-013.secondary-camera-preview.js';

const rec = (file, { lf, lh, brf = 0, brh = 0, fnf = 0, fnh = 0, miss = [] }) => [`SF:${file}`, ...miss.map((n) => `DA:${n},0`), `FNF:${fnf}`, `FNH:${fnh}`, `BRF:${brf}`, `BRH:${brh}`, `LF:${lf}`, `LH:${lh}`, 'end_of_record'].join('\n');
const LCOV = [rec('/w/src/kernel/a.js', { lf: 100, lh: 100, brf: 20, brh: 20, fnf: 10, fnh: 10 }), rec('/w/src/services/b9/b.js', { lf: 50, lh: 40, brf: 20, brh: 10, fnf: 5, fnh: 4, miss: [3, 9] }), rec('/w/src/api/c.js', { lf: 5, lh: 0, brf: 2, brh: 0 }), rec('/w/src/index.js', { lf: 20, lh: 20 })].join('\n');

test('unit: lcov parsing reads counts, uncovered lines and tolerates junk (PRO-B9-QA-003)', () => {
  const f = parseLcov(LCOV); assert.equal(f.length, 4); assert.deepEqual(f[1].lines, { found: 50, hit: 40 }); assert.deepEqual(f[1].uncovered, [3, 9]); assert.deepEqual(f[1].branches, { found: 20, hit: 10 });
  assert.deepEqual(parseLcov(''), []); assert.deepEqual(parseLcov(null), []); assert.deepEqual(parseLcov('LF:3\nLH:2\nend_of_record'), [], 'counts without a file are ignored');
  const unfinished = parseLcov('SF:/w/src/x.js\nLF:4\nLH:4\nTN:\nnonsense\nBRF:abc'); assert.equal(unfinished.length, 1); assert.equal(unfinished[0].branches.found, 0); assert.equal(parseLcov('SF:/a\r\nLF:2\r\nLH:1\r\nend_of_record\r\n')[0].lines.hit, 1);
});

test('unit: totals, areas and the weakest-file list (PRO-B9-QA-003)', () => {
  const f = parseLcov(LCOV); const t = totals(f); assert.equal(t.files, 4); assert.equal(t.linesPct, Math.round((160 / 175) * 10000) / 100); assert.equal(totals([]).linesPct, 100, 'nothing to cover counts as covered');
  assert.equal(areaOf('/home/x/src/services/b9/b.js'), 'services/b9'); assert.equal(areaOf('src/kernel/a.js'), 'kernel'); assert.equal(areaOf('/w/src/index.js'), 'src'); assert.equal(areaOf('tests/x.js'), 'tests'); assert.equal(areaOf('src/services/top.js'), 'services'); assert.equal(areaOf(''), 'other'); assert.equal(relPath('C:\\proj\\src\\lib\\a.js'), 'src/lib/a.js');
  const areas = byArea(f); assert.equal(areas[0].area, 'api', 'the least covered area comes first'); assert.ok(areas.some((a) => a.area === 'services/b9'));
  const w = weakest(f, 5, { minLines: 10 }); assert.equal(w[0].file, 'src/services/b9/b.js'); assert.equal(w.length, 3, 'the 5-line file is under the minimum'); assert.equal(w[0].missedBranches, 10); assert.equal(weakest(f, 1, { minLines: 1 })[0].file, 'src/services/b9/b.js'); assert.equal(weakest(f, 10, { minLines: 1000 }).length, 0);
});

test('unit: the gate fails on a floor breach, an overall drop, a file regression, a missing file, and passes an unchanged run (PRO-B9-QA-003)', () => {
  const files = parseLcov(LCOV); const base = makeBaseline(files, { minLines: 15 }); assert.equal(base.files['src/api/c.js'], undefined, 'files under the line minimum are not tracked'); assert.ok(base.files['src/kernel/a.js']);
  let g = gate(files, base, { floors: { linesPct: 80, branchesPct: 50, functionsPct: 50 } }); assert.equal(g.ok, true, JSON.stringify(g.problems));
  g = gate(files, null); assert.equal(g.ok, false); assert.ok(g.problems.some((p) => p.kind === 'floor' && p.metric === 'branchesPct'), 'default floors apply without a baseline'); assert.deepEqual(DEFAULT_FLOORS, { linesPct: 95, branchesPct: 80, functionsPct: 85 });
  const worse = parseLcov([rec('/w/src/kernel/a.js', { lf: 100, lh: 90, brf: 20, brh: 12, fnf: 10, fnh: 10 }), rec('/w/src/services/b9/b.js', { lf: 50, lh: 40, brf: 20, brh: 10, fnf: 5, fnh: 4 }), rec('/w/src/index.js', { lf: 20, lh: 20 })].join('\n'));
  g = gate(worse, base, { floors: { linesPct: 0, branchesPct: 0, functionsPct: 0 } }); assert.equal(g.ok, false); const kinds = g.problems.map((p) => `${p.kind}:${p.metric || p.file || ''}`); assert.ok(kinds.some((k) => k.startsWith('overall_regression')), kinds.join()); assert.ok(g.problems.some((p) => p.kind === 'file_regression' && p.reason === 'lines' && p.file === 'src/kernel/a.js' && p.was === 100));
  const dropped = parseLcov(rec('/w/src/kernel/a.js', { lf: 100, lh: 100, brf: 20, brh: 20, fnf: 10, fnh: 10 })); g = gate(dropped, base, { floors: { linesPct: 0, branchesPct: 0, functionsPct: 0 } }); assert.ok(g.problems.some((p) => p.kind === 'file_regression' && p.count === 2), 'files the baseline knows that vanished from the run');
  const fresh = parseLcov(LCOV + '\n' + rec('/w/src/lib/new.js', { lf: 40, lh: 4, brf: 8, brh: 0 })); g = gate(fresh, base, { floors: { linesPct: 80, branchesPct: 0, functionsPct: 0 } }); assert.ok(g.problems.some((p) => p.kind === 'file_regression' && p.file === 'src/lib/new.js'), 'a new, almost untested file is flagged');
});

test('unit: media helpers choose filters and rectangles exactly (PRO-EVD-019, PRO-B9-QA-003)', () => {
  assert.deepEqual(pixelRect({ x: 0, y: 0, w: 1, h: 1 }, 10, 10), { x0: 0, y0: 0, x1: 10, y1: 10 }); assert.deepEqual(pixelRect({ x: -0.5, y: 0.95, w: 2, h: 1 }, 20, 20), { x0: 0, y0: 19, x1: 20, y1: 20 });
  assert.ok(isImage('image/png') && !isImage('video/webm')); assert.ok(isVideo('video/mp4') && !isVideo('audio/ogg')); assert.ok(isAudio('audio/webm') && !isAudio('image/png'));
  assert.deepEqual(buildFilterArgs('image/png', { regions: [], mute: [] }), []); const v = buildFilterArgs('video/webm', { regions: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.4, fromMs: 1000, toMs: 2500 }, { x: 0, y: 0, w: 1, h: 0.1 }], mute: [{ fromMs: 0, toMs: 500 }] });
  assert.equal(v[0], '-vf'); assert.match(v[1], /drawbox=x=iw\*0\.100000:y=ih\*0\.200000:w=iw\*0\.300000:h=ih\*0\.400000:color=black:t=fill:enable='between\(t,1\.000,2\.500\)',drawbox/); assert.ok(!/enable.*enable/.test(v[1].split(',drawbox')[1]), 'an untimed region has no enable'); assert.equal(v[2], '-af'); assert.match(v[3], /volume=enable='between\(t,0\.000,0\.500\)':volume=0/);
  assert.deepEqual(buildFilterArgs('audio/ogg', { regions: [{ x: 0, y: 0, w: 1, h: 1 }], mute: [] }), [], 'audio has no picture filter'); assert.equal(buildFilterArgs('image/jpeg', { regions: [], mute: [{ fromMs: 0, toMs: 1 }] }).length, 0, 'images have no sound filter');
  const e = new MediaRedactError('x', 'y'); assert.equal(e.code, 'x'); assert.equal(e instanceof Error, true);
  const rgba = { width: 2, height: 2, channels: 4, pixels: Buffer.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]) }; const back = decodePng(encodePng(rgba)); assert.deepEqual([...back.pixels], [...rgba.pixels]); const ga = { width: 2, height: 1, channels: 2, pixels: Buffer.from([10, 20, 30, 40]) }; assert.deepEqual([...decodePng(encodePng(ga)).pixels], [10, 20, 30, 40]);
  const red = redactPng(encodePng(rgba), [{ x: 0, y: 0, w: 0.5, h: 0.5 }]); assert.deepEqual([...decodePng(red.bytes).pixels.subarray(0, 4)], [0, 0, 0, 255], 'alpha stays opaque under a black box'); assert.equal(red.pixelsChanged, 1);
  const g1 = redactPng(encodePng(ga), [{ x: 0, y: 0, w: 0.5, h: 1 }]); assert.deepEqual([...decodePng(g1.bytes).pixels], [0, 255, 30, 40]);
});

test('unit: resilient database helpers classify errors and report their state without a database (PRO-B9-DB-020, PRO-B9-QA-003)', async () => {
  assert.equal(classify({ message: 'the database system is starting up' }).kind, 'connect'); assert.equal(classify({ message: 'sorry, too many clients already' }).kind, 'connect'); assert.equal(classify({ code: '57P02' }).kind, 'midflight'); assert.equal(isTransient({ code: '08006' }), true); assert.equal(isTransient(null), false);
  let t = 0; const calls = []; const inner = { kind: 'x', query: async (s) => { calls.push(s); return { rows: [{ ok: 1 }] }; }, tx: async (fn) => fn() };
  const W = createResilientDb(inner, { now: () => t, sleep: async (ms) => { t += ms; } }); const st = W.recovery.stats(); assert.equal(st.state, 'closed'); assert.equal(st.settings.retries, 4); assert.deepEqual(W.recovery.recent(), []); assert.equal((await W.recovery.probe()).ok, true);
  assert.equal((await W.tx(async () => W.query('SELECT 1'))).rows[0].ok, 1, 'a nested query inside a transaction runs once'); const inner2 = { kind: 'x', query: async () => { throw new Error('syntax error at or near'); }, tx: async (fn) => fn() }; const W2 = createResilientDb(inner2); await assert.rejects(W2.query('SELEC'), /syntax error/); assert.equal(W2.recovery.stats().state, 'closed', 'a SQL error is not an outage');
  const W3 = createResilientDb({ kind: 'x', query: async () => { const e = new Error('x'); e.code = 'ECONNREFUSED'; throw e; }, tx: async (fn) => fn() }, { sleep: async () => {}, retries: 1, breakerThreshold: 99 }); const r = await W3.recovery.waitUntilReady({ timeoutMs: 30, intervalMs: 10, now: () => 0 }); assert.equal(r.ready, false); assert.match(r.error, /ECONNREFUSED|refused|x/);
  const nested = createResilientDb({ kind: 'x', query: async () => ({ rows: [] }), tx: async (fn) => fn() }); let depth = 0; await nested.tx(async () => { depth++; await nested.tx(async () => { depth++; }); }); assert.equal(depth, 2, 'a nested transaction joins the outer one');
});

test('unit: every frame judgement boundary is exact (PRO-B9-CAN-013, PRO-B9-QA-003)', () => {
  const base = { width: 1280, height: 720, fps: 24, brightness: 120, contrast: 40, sharpness: 120, gridDarkFraction: 0 };
  for (const [patch, ok] of [[{ width: 480, height: 480 }, true], [{ width: 479, height: 700 }, false], [{ fps: 10 }, true], [{ fps: 9.9 }, false], [{ brightness: 45 }, true], [{ brightness: 44.9 }, false], [{ brightness: 215 }, true], [{ brightness: 215.1 }, false], [{ contrast: 12 }, true], [{ contrast: 11.9 }, false], [{ sharpness: 40 }, true], [{ sharpness: 39.9 }, false], [{ gridDarkFraction: 0.6 }, true], [{ gridDarkFraction: 0.61 }, false]]) assert.equal(judgeFrame({ ...base, ...patch }).ok, ok, JSON.stringify(patch));
  assert.equal(judgeFrame({ ...base, brightness: 10, contrast: 2, sharpness: 1, fps: 1, width: 10, height: 10, gridDarkFraction: 1 }).problems.length, 6, 'every applicable problem is reported, not just the first');
});
