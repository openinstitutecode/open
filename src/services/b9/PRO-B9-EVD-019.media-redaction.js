import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { badRequest, conflict, forbidden, notFound, need, rows, one, put, nowIso, audit, iso, pj } from './_b9.js';
import * as M from '../../lib/media-redact.js';

const MAX_REGIONS = 20; const MAX_RANGES = 50; const MAX_INPUT = 200 * 1024 * 1024; const MAX_CHUNK = 8 * 1024 * 1024;
const PURPOSE = 'appeal: redaction for authorised sharing';
const frac = (n) => Number.isFinite(n) && n >= 0 && n <= 1;

export default defineService(
  { code: 'PRO-B9-EVD-019', key: 'b9MediaRedaction', name: 'Evidence Media Redaction', status: 'built',
    limitations: 'Redacts fixed rectangles (optionally only between two times) in PNG, JPEG, WebP, WebM and MP4, and silences time ranges in video and audio, then DECODES the result to prove the rectangle is black, the silence is silent and nothing outside was blacked out. PNG is done natively; everything else needs ffmpeg and ffprobe on the server (checked at 6.1.1 here) and the service refuses cleanly when they are missing. Tested on synthetic media made with ffmpeg, not on footage recorded by real browsers or phones. It cannot find faces, documents or people by itself: a person has to choose the rectangles and times. Video is re-encoded, so the output is a new file of slightly different quality.' },
  (ctx) => {
    const ffmpeg = () => ctx.config.media?.ffmpeg || process.env.PROCTOR_FFMPEG || 'ffmpeg'; const ffprobe = () => process.env.PROCTOR_FFPROBE || 'ffprobe';
    const clean = (rules, mime) => {
      const regions = rules.regions ?? []; const mute = rules.mute ?? [];
      if (!Array.isArray(regions) || !Array.isArray(mute)) throw badRequest('regions and mute must be lists', null, 'bad_rules'); if (regions.length > MAX_REGIONS || mute.length > MAX_RANGES) throw badRequest(`At most ${MAX_REGIONS} regions and ${MAX_RANGES} mute ranges`, null, 'too_many_rules');
      if (!regions.length && !mute.length) throw badRequest('Give at least one region or mute range', null, 'no_rules'); if (M.isImage(mime) && mute.length) throw badRequest('An image has no sound to mute', null, 'mute_on_image'); if (M.isAudio(mime) && regions.length) throw badRequest('An audio file has no picture to cover', null, 'region_on_audio');
      const r = regions.map((g) => { const x = Number(g.x), y = Number(g.y), w = Number(g.w), h = Number(g.h); if (![x, y, w, h].every(frac) || w <= 0 || h <= 0 || x + w > 1.0000001 || y + h > 1.0000001) throw badRequest('regions are fractions of the frame: {x,y,w,h} from 0 to 1, inside the frame', null, 'bad_region'); const out = { x, y, w, h }; if (g.fromMs !== undefined || g.toMs !== undefined) { const f = Number(g.fromMs), t = Number(g.toMs); if (M.isImage(mime)) throw badRequest('An image has no timeline', null, 'time_on_image'); if (!(Number.isFinite(f) && Number.isFinite(t) && f >= 0 && t > f && t <= 24 * 3600 * 1000)) throw badRequest('fromMs and toMs must satisfy 0 <= fromMs < toMs', null, 'bad_range'); out.fromMs = Math.round(f); out.toMs = Math.round(t); } return out; });
      const m = mute.map((g) => { const f = Number(g.fromMs), t = Number(g.toMs); if (!(Number.isFinite(f) && Number.isFinite(t) && f >= 0 && t > f && t <= 24 * 3600 * 1000)) throw badRequest('mute ranges need 0 <= fromMs < toMs', null, 'bad_range'); return { fromMs: Math.round(f), toMs: Math.round(t) }; });
      return { regions: r, mute: m };
    };
    /** Decodes the output and checks, for every rule, that it did what it says. Returns the checks and whether all passed. */
    const verify = async (src, out, mime, rules, native) => {
      const checks = []; const add = (name, pass, detail) => checks.push({ name, pass: !!pass, ...(detail ? { detail } : {}) });
      if (!native) { const a = await M.probe(src, mime, { bin: ffprobe() }); const b = await M.probe(out, mime, { bin: ffprobe() });
        if (!M.isAudio(mime)) add('size unchanged', a.width === b.width && a.height === b.height, `${a.width}x${a.height} -> ${b.width}x${b.height}`);
        if (a.durationSec && b.durationSec) add('duration kept', Math.abs(a.durationSec - b.durationSec) <= Math.max(0.25, a.durationSec * 0.03), `${a.durationSec}s -> ${b.durationSec}s`);
        add('audio kept', !a.hasAudio || b.hasAudio); add('metadata removed', Object.keys(b.tags).length === 0, Object.keys(b.tags).join(',') || undefined); }
      else { const hasChunks = (buf) => /tEXt|iTXt|zTXt|eXIf|tIME|iCCP/.test(buf.toString('latin1')); add('metadata removed', !hasChunks(out)); }
      for (const [i, g] of rules.regions.entries()) {
        const mid = g.fromMs !== undefined ? Math.round((g.fromMs + g.toMs) / 2) : 500; let inside; let viaNative = false; try { inside = await M.regionLuma(out, mime, g, mid, { bin: ffmpeg() }); } catch (e) { if (!(native && e.code === 'ffmpeg_unavailable')) throw e; inside = M.pngRegionLuma(out, g); viaNative = true; }
        add(`region ${i + 1} is black${g.fromMs !== undefined ? ' during its time range' : ''}`, inside.mean < 24 && inside.max < 48, `mean ${inside.mean.toFixed(1)}, max ${inside.max}${viaNative ? ' (checked with the built-in decoder: ffmpeg is not installed)' : ''}`);
        const before = g.fromMs !== undefined && g.fromMs > 700 ? Math.round(g.fromMs / 2) : null; const after = g.toMs !== undefined ? g.toMs + 400 : null; const probeT = before ?? after;
        if (probeT !== null && !M.isImage(mime)) { const s = await M.regionLuma(src, mime, g, probeT, { bin: ffmpeg() }).catch(() => null); if (s && s.mean >= 30) { const o = await M.regionLuma(out, mime, g, probeT, { bin: ffmpeg() }); add(`region ${i + 1} is left alone outside its time range`, o.mean >= s.mean * 0.5, `source ${s.mean.toFixed(0)}, output ${o.mean.toFixed(0)}`); } }
      }
      if (rules.regions.length) { const whole = await M.regionLuma(out, mime, { x: 0, y: 0, w: 1, h: 1 }, 100, { bin: ffmpeg(), margin: 0 }).catch((e) => (native && e.code === 'ffmpeg_unavailable' ? M.pngRegionLuma(out, { x: 0, y: 0, w: 1, h: 1 }, { margin: 0 }) : Promise.reject(e))); const total = rules.regions.reduce((a, g) => a + g.w * g.h, 0); if (total < 0.95) add('the rest of the picture is still there', whole.mean > 5, `mean ${whole.mean.toFixed(1)}`); }
      for (const [i, m] of rules.mute.entries()) { const lvl = await M.audioLevel(out, mime, m.fromMs + 80, Math.max(m.fromMs + 160, m.toMs - 80), { bin: ffmpeg() }); const srcLvl = await M.audioLevel(src, mime, m.fromMs + 80, Math.max(m.fromMs + 160, m.toMs - 80), { bin: ffmpeg() }); add(`mute ${i + 1} is silent`, lvl.peak <= 200, `peak ${lvl.peak}${srcLvl.peak <= 200 ? ' (the source was already quiet there)' : ''}`); }
      return { checks, ok: checks.every((c) => c.pass) };
    };
    const storeDerivative = async (original, bytes, by) => {
      const km = ctx.svc.evidenceCrypto.newKeyMaterial(); const id = crypto.randomUUID(); const sha = M.sha(bytes);
      await ctx.db.query(`INSERT INTO proctoring_evidence (id, session_id, kind, source, mime, expected_bytes, received_bytes, declared_sha256, storage_key, enc_key_id, wrapped_dek, state, captured_at, event_id, policy_hash, retention_class, retention_until, created_at) VALUES ($1,$2,$3,'redaction',$4,$5,0,$6,$7,$8,$9,'uploading',$10,NULL,$11,$12,$13,$14)`, [id, original.session_id, original.kind, original.mime, bytes.length, sha, `${original.session_id}/${id}`, km.keyId, km.wrappedDek, iso(Date.parse(original.captured_at)), original.policy_hash, original.retention_class, original.retention_until, nowIso(ctx)]);
      for (let off = 0; off < bytes.length; off += MAX_CHUNK) ctx.svc.evidenceCrypto.writeChunk(km.dek, original.session_id, id, off, bytes.subarray(off, Math.min(bytes.length, off + MAX_CHUNK)));
      await ctx.db.tx(async () => { await ctx.db.query("UPDATE proctoring_evidence SET received_bytes=$1, state='sealed', sha256=$2, size_bytes=$1 WHERE id=$3 AND state='uploading'", [bytes.length, sha, id]); });
      await ctx.record(original.session_id, { type: 'evidence_sealed', payload: { evidenceId: id, kind: original.kind, sha256: sha, sizeBytes: bytes.length, redactedFrom: original.id } });
      await ctx.svc.b6Quarantine?.screenSealed(id).catch(() => {}); void by; return { id, sha256: sha };
    };
    const record = (p, sessionId, ev, extra) => put(ctx, 'b9_media_redactions', { session_id: sessionId, source_evidence_id: ev.id, derived_evidence_id: null, method: 'none', rules: {}, verification: {}, source_sha256: ev.sha256 || 'unknown', output_sha256: null, status: 'refused', reason: null, requested_by: p.userRef, at: nowIso(ctx), ...extra });
    return {
      clean, verify,
      /** Redacts one stored image, video or audio item into a NEW sealed evidence item. The original is never changed. If the proof step fails, nothing is stored. */
      async redact(p, sessionId, { evidenceId, regions, mute } = {}) {
        need(ctx, p, 'redaction.manage'); if (!evidenceId) throw badRequest('evidenceId required', null, 'evidence_required'); await ctx.svc.rbac.authorize(p, 'evidence.view', { sessionId });
        const ev = await ctx.svc.evidenceRegistry.get(evidenceId); if (ev.session_id !== sessionId) throw badRequest('That evidence belongs to another session', null, 'wrong_session'); if (ev.state !== 'sealed') throw conflict(`Evidence is ${ev.state}`, 'not_sealed');
        if (ev.source === 'redaction') throw conflict('That item is already a redacted copy; redact the original instead', 'already_redacted_copy');
        if (!/^(image|video|audio)\//.test(ev.mime)) throw badRequest('Text and JSON evidence is redacted through the text redaction service', null, 'not_media');
        if (Number(ev.size_bytes) > MAX_INPUT) throw badRequest('That file is too large to redact here', null, 'too_large'); const rules = clean({ regions, mute }, ev.mime);
        const rulesDto = { regions: rules.regions, mute: rules.mute };
        const native = ev.mime === 'image/png'; const tool = native ? { available: true } : await M.ffmpegAvailable(ffmpeg());
        if (!tool.available) { await record(p, sessionId, ev, { rules: rulesDto, method: 'ffmpeg', status: 'refused', reason: 'ffmpeg_unavailable' }); throw new (await import('../../kernel/errors.js')).AppError(503, 'ffmpeg_unavailable', 'This server cannot redact that file type because ffmpeg is not installed. Nothing was changed.', {}); }
        const read = await ctx.svc.evidenceAccess.read(p, evidenceId, { purpose: PURPOSE, action: 'view' }); const src = read.bytes; let out; let method = native ? 'png-native' : 'ffmpeg';
        try { if (native) { try { out = M.redactPng(src, rules.regions).bytes; } catch (e) { if (e.code !== 'unsupported_png') throw e; method = 'ffmpeg'; out = await M.ffmpegRedact(src, ev.mime, rules, { bin: ffmpeg() }); } } else out = await M.ffmpegRedact(src, ev.mime, rules, { bin: ffmpeg() }); }
        catch (e) { const reason = e.code || 'failed'; await record(p, sessionId, ev, { rules: rulesDto, method, status: 'failed', reason: `${reason}: ${String(e.message).slice(0, 160)}` }); throw badRequest(`The file could not be redacted (${reason}). Nothing was stored.`, null, 'redaction_failed'); }
        let proof; try { proof = await verify(src, out, ev.mime, rules, method === 'png-native'); } catch (e) { proof = { ok: false, checks: [{ name: 'verification ran', pass: false, detail: String(e.message).slice(0, 160) }] }; }
        if (!proof.ok) { await record(p, sessionId, ev, { rules: rulesDto, method, verification: proof, status: 'failed', reason: 'verification_failed' }); await audit(ctx, p, 'evidence.media_redact_failed', 'evidence', evidenceId, { failed: proof.checks.filter((c) => !c.pass).map((c) => c.name) }); throw conflict('The redacted file did not pass its own checks, so it was discarded.', 'verification_failed', { checks: proof.checks }); }
        const derived = await storeDerivative(ev, out, p.userRef); const id = await record(p, sessionId, ev, { derived_evidence_id: derived.id, method, rules: rulesDto, verification: proof, output_sha256: derived.sha256, status: 'completed', reason: null });
        await audit(ctx, p, 'evidence.media_redact', 'evidence', evidenceId, { redactionId: id, derivedEvidenceId: derived.id, regions: rules.regions.length, mute: rules.mute.length, method });
        return { id, status: 'completed', method, sourceEvidenceId: evidenceId, derivedEvidenceId: derived.id, sourceSha256: ev.sha256, outputSha256: derived.sha256, sizeBytes: out.length, verification: proof, note: 'Share the new item. The original is unchanged and still under its retention and access rules.' };
      },
      async forEvidence(p, evidenceId) { need(ctx, p, 'redaction.manage'); const ev = await ctx.svc.evidenceRegistry.get(evidenceId); await ctx.svc.rbac.authorize(p, 'evidence.view', { sessionId: ev.session_id }); const list = await rows(ctx, 'SELECT id,source_evidence_id,derived_evidence_id,method,status,reason,source_sha256,output_sha256,requested_by,at FROM b9_media_redactions WHERE source_evidence_id=$1 OR derived_evidence_id=$1 ORDER BY at DESC', [evidenceId]); return { evidenceId, isRedactedCopy: ev.source === 'redaction', items: list }; },
      async get(p, id) { need(ctx, p, 'redaction.manage'); const r = await one(ctx, 'SELECT * FROM b9_media_redactions WHERE id=$1', [id]); if (!r) throw notFound('No such redaction'); await ctx.svc.rbac.authorize(p, 'evidence.view', { sessionId: r.session_id }); return { id: r.id, status: r.status, reason: r.reason, method: r.method, sourceEvidenceId: r.source_evidence_id, derivedEvidenceId: r.derived_evidence_id, rules: pj(r.rules, {}), verification: pj(r.verification, {}), sourceSha256: r.source_sha256, outputSha256: r.output_sha256, requestedBy: r.requested_by, at: r.at }; },
      async capabilities(p) { need(ctx, p, 'redaction.manage'); const f = await M.ffmpegAvailable(ffmpeg()); return { png: 'native', others: f.available ? { via: f.version } : { via: null, note: 'ffmpeg is not installed: only PNG can be redacted' }, mimes: { 'image/png': 'native', 'image/jpeg': f.available, 'image/webp': f.available, 'video/webm': f.available, 'video/mp4': f.available, 'audio/webm': f.available, 'audio/ogg': f.available, 'audio/mp4': f.available }, limits: { regions: MAX_REGIONS, muteRanges: MAX_RANGES, maxInputMB: MAX_INPUT / 1048576 } }; },
    };
  },
);
