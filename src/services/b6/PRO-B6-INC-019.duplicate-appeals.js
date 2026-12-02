import crypto from 'node:crypto';
import { defineService } from '../../kernel/define.js';
import { conflict } from '../../kernel/errors.js';
import { iso, sha256, uuid } from '../../kernel/util.js';

const STOP = new Set('the a an and or of to in on for is was were be been i my me we our it this that with as at by from not no have had has but so if then than'.split(' '));
export const tokens = (t) => [...new Set(String(t).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)))];
export const jaccard = (a, b) => { const A = new Set(a), B = new Set(b); if (!A.size && !B.size) return 1; let i = 0; for (const x of A) if (B.has(x)) i++; return i / (A.size + B.size - i); };

export default defineService(
  { code: 'PRO-B6-INC-019', key: 'b6AppealDuplicates', name: 'Duplicate Appeal Detection', status: 'built' },
  (ctx) => ({
    fingerprint(text) { return sha256(tokens(text).sort().join(' ')); },
    /** exact = same wording after normalising; near = mostly the same words and nothing material added; correction = materially new content (always allowed). */
    classify(text, previous) {
      const fp = this.fingerprint(text); const t = tokens(text); let best = { sim: 0, id: null }; for (const p of previous) { if (p.fingerprint === fp) return { classification: 'exact_duplicate', duplicateOf: p.id, similarity: 1 }; const sim = jaccard(t, tokens(p.text || '')); if (sim > best.sim) best = { sim, id: p.id }; }
      return best.sim >= 0.85 ? { classification: 'near_duplicate', duplicateOf: best.id, similarity: Math.round(best.sim * 100) / 100 } : { classification: previous.length ? 'correction' : 'original', duplicateOf: null, similarity: Math.round(best.sim * 100) / 100 };
    },
    async _previous(incidentId) {
      const hist = (await ctx.db.query("SELECT id, rationale FROM proctoring_incident_reviews WHERE incident_id=$1 AND kind='appeal' ORDER BY created_at", [incidentId])).rows; return hist.map((h) => ({ id: h.id, text: h.rationale, fingerprint: this.fingerprint(h.rationale || '') }));
    },
    async register(incidentId, studentRef, text, classification, duplicateOf = null) { const id = uuid(); await ctx.db.query('INSERT INTO b6_appeal_fingerprints (id,incident_id,student_ref,fingerprint,duplicate_of,classification,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7)', [id, incidentId, studentRef, this.fingerprint(text), duplicateOf, classification, iso(ctx.clock.now())]); return id; },
    /** A candidate who re-sends the same appeal (double click, retry) gets the existing appeal back; one who adds new material has it attached as a correction. Nothing is rejected as "duplicate" when it contains new information. */
    async resubmission(principal, inc, grounds) {
      if (!principal.roles.includes('candidate') || inc.student_ref !== principal.studentRef) return null; if (!grounds || grounds.trim().length < 20) return null;
      const c = this.classify(grounds, await this._previous(inc.id)); await this.register(inc.id, principal.studentRef, grounds, c.classification, c.duplicateOf);
      if (c.classification === 'exact_duplicate' || c.classification === 'near_duplicate') return { id: inc.id, status: 'appealed', duplicate: true, classification: c.classification, message: 'This appeal was already received. Nothing further is needed.' };
      await ctx.svc.caseAudit.add(inc.id, { kind: 'appeal', actor: principal.userRef, role: 'candidate', rationale: grounds, data: { correction: true } }); return { id: inc.id, status: 'appealed', duplicate: false, classification: 'correction', message: 'Your additional information was added to the appeal.' };
    },
    async forIncident(incidentId) { return (await ctx.db.query('SELECT classification, duplicate_of, created_at FROM b6_appeal_fingerprints WHERE incident_id=$1 ORDER BY created_at', [incidentId])).rows; },
  }),
);
