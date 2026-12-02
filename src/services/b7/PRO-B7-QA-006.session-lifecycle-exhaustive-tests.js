import { defineService } from '../../kernel/define.js';
import { need } from './_util.js';

export default defineService(
  { code: 'PRO-B7-QA-006', key: 'b7LifecycleTests', name: 'Session Lifecycle Exhaustive Tests', status: 'built' },
  (ctx) => ({
    /** Every ordered pair of states, checked two ways: the declared rule table says legal/illegal, and the enforcing function (assert) agrees. Also finds states you cannot leave that are not terminal, states you cannot reach, and legal moves out of a terminal state. */
    async run(principal, { terminal: terminalOverride = null } = {}) {
      need(ctx, principal, 'qa.verify'); const g = await ctx.svc.b5SessionStates.graph(); const graph = g.transitions; const terminal = terminalOverride || g.terminal; const states = [...new Set([...Object.keys(graph), ...Object.values(graph).flat()])].sort(); const problems = []; let pairs = 0, legal = 0, illegal = 0;
      for (const a of states) for (const b of states) { if (a === b) continue; pairs++; const declared = (graph[a] || []).includes(b); let enforced = true; try { await ctx.svc.b5SessionStates.assert(a, b); } catch { enforced = false; } if (declared !== enforced) problems.push({ kind: 'rule_vs_enforcement_disagree', from: a, to: b, declared, enforced }); declared ? legal++ : illegal++; }
      const inbound = new Set(Object.values(graph).flat()); const initial = states.filter((st) => !inbound.has(st)); const reachable = new Set(initial.length ? initial : ['waiting']); let grew = true; while (grew) { grew = false; for (const s of [...reachable]) for (const t of graph[s] || []) if (!reachable.has(t)) { reachable.add(t); grew = true; } }
      for (const s of states) { if (!reachable.has(s)) problems.push({ kind: 'unreachable_state', state: s }); if (!(graph[s] || []).length && !terminal.includes(s)) problems.push({ kind: 'dead_end_non_terminal', state: s }); if (terminal.includes(s) && (graph[s] || []).some((t) => !terminal.includes(t))) problems.push({ kind: 'leaves_terminal_state', state: s, to: graph[s].filter((t) => !terminal.includes(t)) }); }
      return { states: states.length, pairsChecked: pairs, legal, illegal, problems, ok: problems.length === 0 };
    },
  }),
);
