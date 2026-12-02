// MEASUR Proctoring frontend, Batch G1: everything a person can open, on one page. Built from the pages that are actually loaded
// for their role, grouped the way the menu groups them, so nothing is hidden and the list can never go out of date.
import { h, route, routes, auth, fmt, download, toCsv } from './g1-core.js';
import { pageHead, card, chip, banner, button, table, empty, searchBox, stat } from './g1-ui.js';

const ALL = ['candidate', 'invigilator', 'supervisor', 'reviewer', 'exam_officer', 'support', 'registrar', 'admin'];

const visibleTo = (r, roles) => r.public || !r.roles.length || r.roles.some((x) => roles.includes(x));
const openable = (r) => !r.pattern.includes(':');

/* ───── FE-HLP-003 every page I can open ───── */
route('/help/pages', {
  title: 'All my pages', roles: ALL, code: 'FE-HLP-003',
  nav: { group: 'Account', label: 'All my pages', icon: 'list', order: 96 },
  render() {
    const roles = auth.roles();
    const mine = routes().filter((r) => visibleTo(r, roles));
    const groups = new Map();
    for (const r of mine) {
      const g = r.nav?.group || (r.public ? 'Open to everyone' : 'Reached from other pages');
      (groups.get(g) || groups.set(g, []).get(g)).push(r);
    }
    const host = h('div', { class: 'stack stack-4' });
    let needle = '';
    const draw = () => {
      const n = needle.trim().toLowerCase();
      const blocks = [];
      for (const [g, list] of groups) {
        const rows = list.filter((r) => !n || (r.title || '').toLowerCase().includes(n) || r.pattern.toLowerCase().includes(n))
          .sort((a, b) => (a.nav?.order || 99) - (b.nav?.order || 99) || String(a.title).localeCompare(String(b.title)));
        if (!rows.length) continue;
        blocks.push(card({ title: g, subtitle: `${rows.length} page${rows.length === 1 ? '' : 's'}`, body: h('ul', { class: 'stack stack-2 sitemap-list' }, rows.map((r) => h('li', { class: 'row-between' },
          openable(r) ? h('a', { href: `#${r.pattern}` }, r.title) : h('span', {}, r.title, ' ', chip('info', 'Opens from a list'))))) }));
      }
      host.replaceChildren(...(blocks.length ? blocks : [empty({ icon: 'search', title: 'No page matches', message: 'Try a shorter word.' })]));
    };
    draw();
    const exportIt = button({ label: 'Download as a file (CSV)', variant: 'ghost', onClick: () => download('my-pages.csv', toCsv(mine.map((r) => ({ title: r.title, address: `#${r.pattern}`, group: r.nav?.group || '' })), [{ key: 'title', label: 'Page' }, { key: 'address', label: 'Address' }, { key: 'group', label: 'Group' }]), 'text/csv;charset=utf-8') });
    return h('div', { class: 'stack stack-5' },
      pageHead({ title: 'All my pages', lede: 'Every page your role can open.', actions: [exportIt] }),
      h('div', { class: 'grid grid-3' }, stat({ label: 'Pages for me', value: mine.length }), stat({ label: 'You can open directly', value: mine.filter(openable).length }), stat({ label: 'Groups', value: groups.size })),
      searchBox({ label: 'Find a page', placeholder: 'Find a page', onInput: (v) => { needle = v || ''; draw(); } }), host);
  },
});
