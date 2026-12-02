import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { conflict, forbidden, notFound } from '../../kernel/errors.js';
import { iso, j, pj } from '../../kernel/util.js';
import { auditAs, need } from './_util.js';

const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
const MAGIC = { 'image/jpeg': [[0xff, 0xd8, 0xff]], 'image/png': [[0x89, 0x50, 0x4e, 0x47]], 'image/webp': [[0x52, 0x49, 0x46, 0x46]], 'video/webm': [[0x1a, 0x45, 0xdf, 0xa3]], 'audio/webm': [[0x1a, 0x45, 0xdf, 0xa3]], 'application/pdf': [[0x25, 0x50, 0x44, 0x46]] };
const EXECUTABLE = [[0x4d, 0x5a], [0x7f, 0x45, 0x4c, 0x46], [0x23, 0x21], [0xca, 0xfe, 0xba, 0xbe], [0x50, 0x4b, 0x03, 0x04]];
const startsWith = (buf, sig) => sig.every((b, i) => buf[i] === b);

export default defineService(
  { code: 'PRO-B6-EVD-008', key: 'b6Quarantine', name: 'Evidence Quarantine Workflow', status: 'built' },
  (ctx) => ({
    /** Built-in checks. `hold` reasons quarantine the item; `warn` reasons are recorded and hold only in strict mode (PROCTOR_QUARANTINE_STRICT=1). */
    inspect(bytes, mime) {
      const hold = []; const warn = []; const head = Buffer.from(bytes.subarray(0, 16));
      if (bytes.includes(Buffer.from(EICAR))) hold.push('antivirus_test_signature');
      if (EXECUTABLE.some((s) => startsWith(head, s)) && !/zip|octet/.test(mime)) hold.push('executable_content_in_media');
      const sigs = MAGIC[mime]; if (sigs && !sigs.some((s) => startsWith(head, s))) warn.push('content_does_not_match_declared_type');
      return { hold, warn };
    },
    /** External scanner (PROCTOR_SCANNER_URL): the item stays quarantined if the scanner cannot be reached, never released by default. */
    async scan(bytes, meta) {
      if (ctx.b6Scan) return ctx.b6Scan(bytes, meta); const url = process.env.PROCTOR_SCANNER_URL; if (!url) return { available: false };
      try { const res = await (ctx.fetchImpl || globalThis.fetch)(url, { method: 'POST', headers: { 'content-type': 'application/octet-stream', 'x-evidence-id': meta.id }, body: bytes, signal: AbortSignal.timeout(20000) }); if (!res.ok) return { available: false, error: `HTTP ${res.status}` }; const b = await res.json(); return { available: true, clean: b.clean === true, signature: b.signature || null }; }
      catch (e) { return { available: false, error: String(e.message).slice(0, 100) }; }
    },
    /** Runs right after sealing. Clean items are released at once; anything suspicious (or unscannable when a scanner is required) waits for a human decision. */
    async screenSealed(evidenceId) {
      const r = (await ctx.db.query('SELECT * FROM proctoring_evidence WHERE id=$1', [evidenceId])).rows[0]; if (!r || r.state !== 'sealed') return { screened: false };
      const dek = ctx.svc.evidenceCrypto.unwrapDek(r.wrapped_dek, r.enc_key_id); const bytes = ctx.svc.evidenceCrypto.readAll(dek, r.session_id, r.id, Number(r.size_bytes));
      const own = this.inspect(bytes, r.mime); const ext = await this.scan(bytes, { id: r.id, mime: r.mime }); const strict = process.env.PROCTOR_QUARANTINE_STRICT === '1';
      const reasons = [...own.hold, ...(strict ? own.warn : [])]; if (ext.available && ext.clean === false) reasons.push(`scanner:${ext.signature || 'positive'}`);
      if (!ext.available && process.env.PROCTOR_SCANNER_REQUIRED === '1') reasons.push('scanner_unavailable');
      const checks = { builtin: own, scanner: ext.available ? { clean: ext.clean, signature: ext.signature || null } : { available: false, error: ext.error || null }, sha256: crypto.createHash('sha256').update(bytes).digest('hex') };
      if (!reasons.length) return { screened: true, held: false, warnings: own.warn };
      await ctx.db.query("INSERT INTO b6_quarantine (evidence_id,state,reasons,checks,entered_at) VALUES ($1,'quarantined',$2,$3,$4) ON CONFLICT (evidence_id) DO NOTHING", [r.id, j(reasons), j(checks), iso(ctx.clock.now())]);
      await ctx.record(r.session_id, { type: 'integrity_failure', payload: { evidenceId: r.id, quarantined: true, reasons } }).catch(() => {}); await ctx.svc.opsAlerts?.raise('evidence_quarantined', r.id, { reasons }).catch(() => {}); return { screened: true, held: true, reasons };
    },
    async isHeld(evidenceId) { const r = (await ctx.db.query('SELECT state FROM b6_quarantine WHERE evidence_id=$1', [evidenceId])).rows[0]; return !!r && r.state !== 'released'; },
    /** Throws unless the item may enter trusted processing (viewing, export, AI, redaction). Called from evidence access. */
    async assertTrusted(evidenceId) { const r = (await ctx.db.query('SELECT state FROM b6_quarantine WHERE evidence_id=$1', [evidenceId])).rows[0]; if (r && r.state !== 'released') throw forbidden(`Evidence is ${r.state}`, 'evidence_quarantined'); },
    async decide(principal, evidenceId, { release, note }) {
      need(ctx, principal, 'security.manage'); const r = (await ctx.db.query('SELECT * FROM b6_quarantine WHERE evidence_id=$1', [evidenceId])).rows[0]; if (!r) throw notFound('evidence is not in quarantine');
      if (r.state !== 'quarantined') throw conflict(`already ${r.state}`, 'already_decided'); const state = release ? 'released' : 'rejected';
      await ctx.db.query('UPDATE b6_quarantine SET state=$1, decided_by=$2, decided_at=$3 WHERE evidence_id=$4', [state, principal.userRef, iso(ctx.clock.now()), evidenceId]); await auditAs(ctx, principal, `quarantine.${state}`, 'evidence', evidenceId, { note: String(note || '').slice(0, 200) }); return { evidenceId, state };
    },
    async list(state = 'quarantined') { return (await ctx.db.query('SELECT evidence_id, state, reasons, entered_at, decided_by, decided_at FROM b6_quarantine WHERE state=$1 ORDER BY entered_at DESC LIMIT 200', [state])).rows.map((x) => ({ ...x, reasons: pj(x.reasons, []) })); },
  }),
);
