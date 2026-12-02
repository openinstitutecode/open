// MEASUR Proctoring frontend, Batch G1: a status wall for administrators. Large, calm tiles for the health of each dependency and
// the load on each pool. It refreshes itself, can go full screen on a spare monitor, and says what is wrong in words, never in colour alone.
import { h, route, api, fmt, poll } from './g1-core.js';
import { pageHead, card, chip, banner, button, viewState, progress, stat, empty } from './g1-ui.js';

const ADMIN = ['admin'];
const TONE = { unconfigured: 'info', ok: 'ok', degraded: 'warn', down: 'bad', unknown: 'info' };
const WORDS = { unconfigured: 'Not set up', ok: 'Working', degraded: 'Slow or partly working', down: 'Not working', unknown: 'Not known' };

function depTile(d) {
  const tone = TONE[d.status] || 'info';
  const detail = Object.entries(d.detail || {}).slice(0, 4).map(([k, v]) => `${fmt.words(k.replace(/([a-z])([A-Z])/g, '$1 $2'))}: ${typeof v === 'number' ? v : String(v)}`);
  return h('article', { class: `wall-card wall-${tone}`, 'aria-label': `${fmt.words(d.name)}: ${WORDS[d.status] || d.status}` },
    h('h3', {}, fmt.words(d.name)),
    h('p', { class: 'wall-state' }, WORDS[d.status] || fmt.words(d.status)),
    h('p', { class: 'small' }, `${d.mandatory ? 'Needed' : 'Optional'} · ${fmt.words(d.category)}${d.latencyMs != null ? ` · ${d.latencyMs} ms` : ''}`),
    detail.length ? h('p', { class: 'small muted' }, detail.join(' · ')) : null);
}

/* ───── FE-ADM-070 status wall ───── */
route('/admin/wall', {
  title: 'Status wall', roles: ADMIN, code: 'FE-ADM-070',
  nav: { group: 'Operations', label: 'Status wall', icon: 'eye', order: 1, groupOrder: 4 },
  render(ctx) {
    const root = h('div', { class: 'admin-wall stack stack-5' });
    const body = h('div', {});
    const stamp = h('span', { class: 'small muted', 'aria-live': 'off' }, '');
    const view = viewState(body, async () => {
      const [deps, res] = await Promise.all([api.get('/v1/admin/dependencies', { signal: ctx.signal, quiet: true }), api.get('/v1/admin/resources', { signal: ctx.signal, quiet: true })]);
      stamp.textContent = `Updated ${new Date().toLocaleTimeString()}`;
      return { deps, res };
    }, ({ deps, res }) => {
      const list = deps.dependencies || [];
      const bad = list.filter((d) => d.mandatory && d.status !== 'ok' && d.status !== 'unconfigured');
      const optionalBad = list.filter((d) => !d.mandatory && !['ok', 'unconfigured'].includes(d.status));
      const notSetUp = list.filter((d) => d.status === 'unconfigured');
      const pools = Object.entries(res.pools || {});
      const mem = res.memory || {};
      return h('div', { class: 'stack stack-5' },
        bad.length ? banner({ kind: 'bad', title: `${bad.length} required part${bad.length > 1 ? 's are' : ' is'} not fully working`, body: bad.map((d) => fmt.words(d.name)).join(', ') })
          : optionalBad.length ? banner({ kind: 'warn', title: 'Everything needed is working', body: `Optional parts with problems: ${optionalBad.map((d) => fmt.words(d.name)).join(', ')}.` })
            : banner({ kind: 'ok', title: 'Everything that is set up is working', body: notSetUp.length ? `Not set up yet (optional): ${notSetUp.map((d) => fmt.words(d.name)).join(', ')}.` : 'Nothing needs you right now.' }),
        h('div', { class: 'wall-grid-admin' }, list.map(depTile)),
        h('div', { class: 'grid grid-2' },
          card({ title: 'Busy-ness of each pool', subtitle: 'How much of each limit is in use now', body: h('div', { class: 'stack stack-3' }, pools.map(([name, p]) => progress({ value: p.current, max: p.max, label: `${fmt.words(name)}: ${p.current} of ${p.max} (most so far ${p.peak}${p.rejected ? `, ${p.rejected} turned away` : ''})`, tone: p.rejected ? 'bad' : p.current / p.max > 0.8 ? 'warn' : 'ok' }))) }),
          card({ title: 'Memory', body: h('div', { class: 'stack stack-3' }, progress({ value: mem.rssMb || 0, max: mem.limitMb || 1, label: `${mem.rssMb || 0} MB of ${mem.limitMb || 0} MB`, tone: mem.ok ? 'ok' : 'bad' }), h('p', { class: 'small muted' }, `Working memory in use: ${res.heapMb ?? '—'} MB`)) })));
    }, { signal: ctx.signal, isEmpty: () => false });
    poll(() => view.reload(), 15000, { signal: ctx.signal, immediate: false });
    const full = button({ label: 'Full screen', variant: 'ghost', onClick: async () => { try { if (document.fullscreenElement) await document.exitFullscreen(); else await root.requestFullscreen(); } catch { /* some browsers refuse */ } } });
    root.append(pageHead({ title: 'Status wall', lede: 'Refreshes every fifteen seconds.', actions: [stamp, full] }), body);
    return root;
  },
});
