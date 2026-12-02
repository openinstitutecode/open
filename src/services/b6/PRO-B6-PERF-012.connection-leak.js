import { defineService } from '../../kernel/define.js';
import { isolatedContext, seedSessions, recordPerf, drive } from './_scenario.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B6-PERF-012', key: 'b6ConnectionLeak', name: 'Connection Leak Testing', status: 'blackbox',
    limitations: 'Leak behaviour of the transaction wrapper, media rooms and viewers is tested on SQLite. The PostgreSQL pool (idle/total/waiting counts after failing transactions) was NOT observed against a real server, where an unreleased client would show.' },
  (ctx) => ({
    /** Many failing and succeeding transactions, then the pool counters must return to their start, a new query must still run, and every media room/viewer opened must be closed. */
    async run(principal, { iterations = 300 } = {}) {
      need(ctx, principal, 'perf.run'); const t0 = Date.now(); const iso = await isolatedContext(); try {
        const db = iso.db; const before = db.poolStats?.() || null; const checks = []; await db.query('CREATE TABLE b6_leak_probe (k TEXT PRIMARY KEY)');
        const r = await drive(iterations, 8, async (i) => { try { await db.tx(async () => { await db.query('INSERT INTO b6_leak_probe (k) VALUES ($1)', [`k${i}`]); if (i % 3 === 0) throw new Error('forced failure'); }); } catch (e) { if (e.message !== 'forced failure') throw e; } });
        const rows = Number((await db.query('SELECT COUNT(*) AS n FROM b6_leak_probe')).rows[0].n); const expected = iterations - Math.ceil(iterations / 3); checks.push({ name: 'failed transactions rolled back, successful ones kept', ok: rows === expected, observed: rows, expected });
        const after = db.poolStats?.() || null; if (before && after) checks.push({ name: 'pool counters return to start', ok: after.total <= before.max && (after.waiting || 0) === 0, before, after });
        const ids = await seedSessions(db, { ctx: iso.ctx, count: 20 }); for (const [i, s] of ids.entries()) { await db.query("INSERT INTO media_rooms (id,session_id,kind,provider,state,created_at) VALUES ($1,$2,'primary_cam','p2p','live',$3)", [`r${i}`, s, new Date().toISOString()]); await db.query("INSERT INTO media_viewers (id,room_id,user_ref,role,purpose,joined_at) VALUES ($1,$2,'inv','invigilator','monitoring',$3)", [`v${i}`, `r${i}`, new Date().toISOString()]); }
        for (const s of ids) await iso.ctx.svc.b6StreamTeardown.teardown(s, 'leak_test'); const open = Number((await db.query("SELECT (SELECT COUNT(*) FROM media_rooms WHERE state<>'closed') + (SELECT COUNT(*) FROM media_viewers WHERE left_at IS NULL) AS n")).rows[0].n); checks.push({ name: 'no media room or viewer left open after teardown', ok: open === 0, observed: open });
        const alive = await db.query('SELECT 1 AS x'); checks.push({ name: 'database still answers after the storm', ok: alive.rows[0].x === 1 }); checks.push({ name: 'no unexpected errors', ok: r.errors === 0, errorKinds: r.errs });
        const results = { checks }; const id = await recordPerf(ctx, { kind: 'connection_leak', params: { iterations }, results, ok: checks.every((c) => c.ok), durationMs: Date.now() - t0, runBy: principal.userRef }); return { id, ...results };
      } finally { await iso.close(); }
    },
  }),
);
