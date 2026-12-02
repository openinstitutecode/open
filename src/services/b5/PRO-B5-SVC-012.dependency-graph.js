import { defineService } from '../../kernel/define.js';
import { UNITS } from '../../lib/service-manifest.js';

export default defineService(
  { code: 'PRO-B5-SVC-012', key: 'b5DependencyGraph', name: 'Service Dependency Graph', status: 'built' },
  () => ({
    /** Machine-readable graph: nodes, edges (mandatory flag), cycles, and a dependency-first start order over mandatory edges. */
    graph() {
      const nodes = UNITS.map((u) => ({ id: u.id, kind: u.kind, name: u.name }));
      const edges = UNITS.flatMap((u) => [...u.mandatory.map((to) => ({ from: u.id, to, mandatory: true })), ...u.optional.map((to) => ({ from: u.id, to, mandatory: false }))]);
      const ids = new Set(nodes.map((n) => n.id)); const dangling = edges.filter((e) => !ids.has(e.to)).map((e) => `${e.from}->${e.to}`);
      const adj = new Map(nodes.map((n) => [n.id, edges.filter((e) => e.from === n.id && ids.has(e.to)).map((e) => e.to)]));
      const cycles = []; const state = new Map();
      const dfs = (n, stack) => { state.set(n, 1); for (const m of adj.get(n)) { if (state.get(m) === 1) cycles.push([...stack.slice(stack.indexOf(m)), n, m].join(' -> ')); else if (!state.get(m)) dfs(m, [...stack, n]); } state.set(n, 2); };
      for (const n of ids) if (!state.get(n)) dfs(n, []);
      const indeg = new Map(nodes.map((n) => [n.id, 0])); const mand = edges.filter((e) => e.mandatory && ids.has(e.to));
      for (const e of mand) indeg.set(e.from, indeg.get(e.from) + 1);
      const order = []; const q = [...indeg].filter(([, d]) => d === 0).map(([n]) => n).sort();
      while (q.length) { const n = q.shift(); order.push(n); for (const e of mand.filter((x) => x.to === n)) { indeg.set(e.from, indeg.get(e.from) - 1); if (indeg.get(e.from) === 0) q.push(e.from); } }
      return { nodes, edges, dangling, cycles, startOrder: order.length === nodes.length ? order : null };
    },
  }),
);
