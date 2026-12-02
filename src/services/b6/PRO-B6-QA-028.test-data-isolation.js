import { defineService } from '../../kernel/define.js';
import { sha256 } from '../../kernel/util.js';
import { badRequest } from '../../kernel/errors.js';
import { need, recordRun } from './_util.js';

const DROP = new Set(['answers', 'response', 'responses', 'payload_text', 'wrapped_dek', 'enc_key_id', 'email', 'phone', 'name', 'full_name', 'photo', 'image', 'biometric']);
const PSEUDO = new Set(['student_ref', 'user_ref', 'actor', 'invigilator', 'requester', 'approver', 'owner', 'grantee', 'created_by']);

export default defineService(
  { code: 'PRO-B6-QA-028', key: 'b6QaTestData', name: 'Test Data Isolation Tooling', status: 'built' },
  (ctx) => ({
    /** Turns production rows into something safe to put in a test fixture: identifiers become stable pseudonyms (same input, same output, so joins still work), free text and personal fields are dropped, timestamps are shifted by a fixed random offset. */
    anonymise(rows, { salt = 'fixture', shiftDays = 0 } = {}) {
      return rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => !DROP.has(k.toLowerCase())).map(([k, v]) => [k, PSEUDO.has(k) && v ? `anon-${sha256(`${salt}:${v}`).slice(0, 10)}` : /(_at|^at)$/.test(k) && v && shiftDays ? new Date(Date.parse(v) + shiftDays * 86400000).toISOString() : typeof v === 'string' && v.length > 300 ? '[trimmed]' : v])));
    },
    /** Refuses fixtures that still carry personal data. */
    assertClean(fixture) { const hits = ctx.svc.b6TestDataIsolation.scanText(JSON.stringify(fixture)); return { ok: hits.length === 0, hits }; },
    /** Exports a safe sample of a table for building a test, and proves the sample passes the scanner. */
    async sample(principal, table, { limit = 50 } = {}) {
      need(ctx, principal, 'qa.verify'); const allow = ['proctoring_sessions', 'proctoring_events', 'proctoring_incidents', 'portal_exams']; if (!allow.includes(table)) throw badRequest(`table not exportable as a fixture (allowed: ${allow.join(', ')})`);
      const rows = this.anonymise((await ctx.db.query(`SELECT * FROM ${table} LIMIT ${Math.min(Math.max(1, limit), 500)}`)).rows, { shiftDays: 1000 }); const c = this.assertClean(rows); await recordRun(ctx, 'qa.fixture_export', c.hits.map((h) => ({ kind: h.rule, detail: table })), principal.userRef); return { rows: c.ok ? rows : [], clean: c.ok, withheldBecause: c.ok ? null : c.hits.map((h) => h.rule) };
    },
  }),
);
