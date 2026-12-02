// MEASUR Proctoring frontend, Batch G3: the live board. FE-DSK-201 density, 202 filters, 203 sorting, 204 keyboard movement,
// 205 saved views, 206 new red tile cue, 246 pop-out window and 247 full screen.
import { h, route, api, fmt, mount, poll, local, setQuery } from './g1-core.js';
import {
  pageHead,
  card,
  button,
  banner,
  empty,
  menu,
  segmented,
  switchControl,
  searchBox,
  promptDialog,
  confirmDialog,
  icon,
  chip,
  toast,
  toastError,
  tag,
} from './g1-ui.js';
import {
  withLoading,
  D,
  sessionHref,
  bandChip,
  connectionChip,
  stateWord,
  BAND_WORDS,
  BAND_KIND,
  plural,
  deskPrefs,
  loadDeskPrefs,
  saveDeskPrefs,
  applyDensity,
  playCue,
  flashScreen,
  gridKeys,
  minutesWords,
} from './g3-kit.js';

const BANDS = ['critical', 'attention', 'normal'];
const STATES = ['waiting', 'admitted', 'active', 'paused', 'locked', 'disconnected'];
const CONNECTIONS = ['ok', 'trouble', 'lost'];
const SORTS = [
  { value: 'priority', label: 'Most in need first' },
  { value: 'time_left', label: 'Least time left' },
  { value: 'candidate', label: 'Candidate reference' },
];

/** What a board view holds: the same keys the server saves in a view. */
const emptyFilter = () => ({
  examId: '',
  band: [],
  state: [],
  connection: [],
  search: '',
  pinned: false,
});
const toQuery = (f, sort) => ({
  examId: f.examId || undefined,
  band: f.band.length ? f.band.join(',') : undefined,
  state: f.state.length ? f.state.join(',') : undefined,
  connection: f.connection.length ? f.connection.join(',') : undefined,
  search: f.search || undefined,
  pinned: f.pinned ? '1' : undefined,
  sort: sort.key,
  dir: sort.dir,
  limit: 500,
});
const fromConfig = (c = {}) => ({
  filter: {
    examId: c.examId || '',
    band: c.band ? String(c.band).split(',') : [],
    state: c.state ? String(c.state).split(',') : [],
    connection: c.connection ? String(c.connection).split(',') : [],
    search: c.search || '',
    pinned: false,
  },
  sort: { key: c.sort || 'priority', dir: c.dir || 'asc' },
  density: c.density || null,
});
const toConfig = (f, sort, density) => ({
  examId: f.examId,
  band: f.band,
  state: f.state,
  connection: f.connection,
  search: f.search,
  sort: sort.key,
  dir: sort.dir,
  density,
});

/* ───────── one tile ───────── */
function tile(t) {
  const a = t.alerts || {};
  const why = t.why?.length ? t.why : t.band === 'normal' ? ['Nothing needs you here'] : [];
  const el = h(
    'a',
    {
      class: ['session-tile', 'g3-tile', `tile-${t.band}`],
      href: sessionHref(t.sessionId),
      dataset: { tile: '1', sessionId: t.sessionId, band: t.band },
      'aria-label': `${t.studentRef}, ${BAND_WORDS[t.band]}, ${stateWord(t.state)}${t.why?.length ? `: ${t.why.join(', ')}` : ''}`,
    },
    h(
      'div',
      { class: 'cluster between' },
      h('strong', { class: 'tile-ref' }, t.studentRef),
      bandChip(t.band),
    ),
    h(
      'div',
      { class: 'cluster cluster-2 small' },
      h('span', {}, stateWord(t.state)),
      t.remainingMs !== null && t.remainingMs !== undefined
        ? h('span', { class: 'num' }, `${fmt.duration(t.remainingMs)} left`)
        : null,
    ),
    h(
      'ul',
      { class: 'g3-why small' },
      why.map((w) => h('li', {}, w)),
    ),
    h(
      'div',
      { class: 'cluster cluster-2 g3-tile-foot' },
      t.connectionClass && t.connectionClass !== 'ok' ? connectionChip(t.connectionClass) : null,
      t.pendingPause ? chip('warn', 'Asked to pause') : null,
      t.pinned ? chip('info', t.pinNote ? `Watching: ${t.pinNote}` : 'Watching') : null,
      a.critical ? chip('bad', `${a.critical} critical`) : null,
      t.openAlerts && !a.critical ? tag(plural(t.openAlerts, 'open alert')) : null,
    ),
  );
  return el;
}

/* ───────── the board itself ───────── */
export function boardView(ctx, { popout = false } = {}) {
  let filter = emptyFilter();
  let sort = { ...deskPrefs.get('sort') };
  let views = [];
  let activeView = null;
  let lastData = null;

  const live = h('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });
  const alertHost = h('div', {});
  const filterHost = h('div', { class: 'g3-filters' });
  const body = h('div', { class: 'stack stack-4' });
  const stamp = h('span', { class: 'small muted', role: 'status' });
  const viewBtn = button({ label: 'Views', icon: 'layers', onClick: (e, el) => openViewMenu(el) });

  /* data: the first paint, every poll and every filter change go through the one loading wrapper */
  let view = null;
  const fetchBoard = async () => {
    const res = await api.get(`${D}/board`, {
      query: toQuery(filter, sort),
      signal: ctx.signal,
      quiet: true,
    });
    stamp.textContent = `Updated ${fmt.time(Date.now())}`;
    return res;
  };
  const renderBoard = (res) => {
    lastData = res;
    paintFilters();
    return boardNode(res);
  };
  const load = () => view?.reload();

  function setFilter(patch) {
    filter = { ...filter, ...patch };
    activeView = null;
    load();
  }

  const toggleIn = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  /* filters */
  function paintFilters() {
    const f = lastData?.facets || { exams: [], bands: [], states: [], connections: [] };
    const count = (list, id) => list.find((x) => x.id === id)?.count ?? 0;
    const examSelect = h(
      'select',
      {
        class: 'select',
        'aria-label': 'Exam',
        onChange: (e) => setFilter({ examId: e.target.value }),
      },
      h('option', { value: '' }, 'All exams'),
      f.exams.map((x) =>
        h('option', { value: x.id, selected: filter.examId === x.id }, `${x.id} (${x.count})`),
      ),
    );
    const stateSelect = h(
      'select',
      {
        class: 'select',
        'aria-label': 'State',
        onChange: (e) => setFilter({ state: e.target.value ? [e.target.value] : [] }),
      },
      h('option', { value: '' }, 'Any state'),
      STATES.map((s) =>
        h(
          'option',
          { value: s, selected: filter.state[0] === s },
          `${stateWord(s)} (${count(f.states, s)})`,
        ),
      ),
    );
    const connSelect = h(
      'select',
      {
        class: 'select',
        'aria-label': 'Connection',
        onChange: (e) => setFilter({ connection: e.target.value ? [e.target.value] : [] }),
      },
      h('option', { value: '' }, 'Any connection'),
      CONNECTIONS.map((c) =>
        h(
          'option',
          { value: c, selected: filter.connection[0] === c },
          `${{ ok: 'Connected', trouble: 'A feed lost', lost: 'Connection lost' }[c]} (${count(f.connections, c)})`,
        ),
      ),
    );
    const sortSelect = h(
      'select',
      {
        class: 'select',
        'aria-label': 'Order',
        onChange: (e) => {
          sort = { ...sort, key: e.target.value };
          saveDeskPrefs({ sort });
          activeView = null;
          load();
        },
      },
      SORTS.map((s) => h('option', { value: s.value, selected: sort.key === s.value }, s.label)),
    );
    const dirBtn = button({
      label: sort.dir === 'asc' ? 'Ascending' : 'Descending',
      icon: sort.dir === 'asc' ? 'arrow-up' : 'arrow-down',
      size: 'sm',
      ariaLabel: `Order is ${sort.dir === 'asc' ? 'ascending' : 'descending'}. Press to reverse.`,
      onClick: () => {
        sort = { ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' };
        saveDeskPrefs({ sort });
        activeView = null;
        load();
      },
    });
    const bandButtons = BANDS.map((b) => {
      const on = filter.band.includes(b);
      return button({
        label: `${BAND_WORDS[b]} (${count(f.bands, b)})`,
        size: 'sm',
        variant: on ? 'primary' : 'secondary',
        'aria-pressed': String(on),
        onClick: () => setFilter({ band: toggleIn(filter.band, b) }),
      });
    });
    const search = searchBox({
      placeholder: 'Candidate reference',
      value: filter.search,
      label: 'Find a candidate',
      onInput: (v) => setFilter({ search: v }),
    });
    search.input.dataset.boardSearch = '1';
    const clear = button({
      label: 'Clear filters',
      size: 'sm',
      variant: 'tertiary',
      icon: 'x',
      disabled:
        !filter.examId &&
        !filter.band.length &&
        !filter.state.length &&
        !filter.connection.length &&
        !filter.search &&
        !filter.pinned,
      onClick: () => setFilter(emptyFilter()),
    });
    const pinnedBtn = button({
      label: `Only ones I am watching (${f.pinned ?? 0})`,
      size: 'sm',
      variant: filter.pinned ? 'primary' : 'secondary',
      'aria-pressed': String(filter.pinned),
      onClick: () => setFilter({ pinned: !filter.pinned }),
    });
    mount(
      filterHost,
      h(
        'div',
        { class: 'cluster g3-filter-row' },
        examSelect,
        stateSelect,
        connSelect,
        search,
        pinnedBtn,
      ),
      h(
        'div',
        { class: 'cluster g3-filter-row' },
        h(
          'div',
          { class: 'cluster cluster-2', role: 'group', 'aria-label': 'Needs attention' },
          bandButtons,
        ),
        sortSelect,
        dirBtn,
        clear,
        stamp,
      ),
    );
  }

  /* tiles */
  function boardNode(d) {
    const items = d.items || [];
    if (!d.total) {
      return empty({
        icon: 'users',
        title: 'No live sessions',
        message: 'When candidates start, they appear here without you needing to refresh.',
      });
    }
    if (!items.length) {
      return empty({
        icon: 'filter',
        title: 'Nothing matches these filters',
        message: `${plural(d.hiddenByFilters, 'session is', 'sessions are')} hidden by them.`,
        action: button({ label: 'Clear filters', onClick: () => setFilter(emptyFilter()) }),
      });
    }
    const grouped = sort.key === 'priority';
    const grid = (list) =>
      h(
        'div',
        { class: ['grid', 'g3-grid'], dataset: { density: deskPrefs.get('density') } },
        list.map(tile),
      );
    live.textContent = `${items.length} of ${d.total} sessions shown. ${items.filter((t) => t.band === 'critical').length} need you now.`;
    return h(
      'div',
      { class: 'stack stack-4' },
      d.hiddenByFilters
        ? h(
            'p',
            { class: 'small muted' },
            `${plural(d.hiddenByFilters, 'session is', 'sessions are')} hidden by your filters.`,
          )
        : null,
      grouped
        ? BANDS.map((b) => {
            const list = items.filter((t) => t.band === b);
            return list.length
              ? h(
                  'section',
                  { class: 'stack stack-3' },
                  h(
                    'h3',
                    { class: 'cluster cluster-2' },
                    BAND_WORDS[b],
                    h('span', { class: 'chip chip-neutral num' }, String(list.length)),
                  ),
                  grid(list),
                )
              : null;
          })
        : grid(items),
    );
  }

  /* saved views */
  async function loadViews() {
    try {
      views = (await api.get(`${D}/views`, { signal: ctx.signal, quiet: true })).items;
    } catch {
      views = [];
    }
    viewBtn.setLabel(
      activeView ? `View: ${views.find((v) => v.id === activeView)?.name || 'Views'}` : 'Views',
    );
  }

  function setView(v) {
    const c = fromConfig(v.config);
    filter = c.filter;
    sort = c.sort;
    if (c.density && c.density !== deskPrefs.get('density')) saveDeskPrefs({ density: c.density });
    activeView = v.id;
    viewBtn.setLabel(`View: ${v.name}`);
  }
  function applyView(v) {
    setView(v);
    load();
  }

  async function saveCurrent() {
    const name = await promptDialog({
      title: 'Save this view',
      label: 'Name',
      hint: 'It keeps these filters, the order and the density.',
      confirmLabel: 'Save view',
      minLength: 2,
    });
    if (!name) return;
    try {
      const v = await api.post(`${D}/views`, {
        name,
        config: toConfig(filter, sort, deskPrefs.get('density')),
      });
      toast(`Saved "${v.name}"`);
      activeView = v.id;
      await loadViews();
    } catch (e) {
      toastError(e);
    }
  }

  function openViewMenu(anchor) {
    const items = views.map((v) => ({
      label: `${v.name}${v.isDefault ? ' (opens first)' : ''}`,
      icon: v.id === activeView ? 'check' : 'layers',
      onClick: () => applyView(v),
    }));
    const current = views.find((v) => v.id === activeView);
    const more = [
      { separator: true },
      { label: 'Save this view…', icon: 'plus', onClick: saveCurrent },
    ];
    if (current) {
      more.push(
        {
          label: 'Update it to match what I see',
          icon: 'refresh',
          onClick: async () => {
            try {
              await api.put(`${D}/views/${current.id}`, {
                config: toConfig(filter, sort, deskPrefs.get('density')),
              });
              toast('View updated');
              await loadViews();
            } catch (e) {
              toastError(e);
            }
          },
        },
        current.isDefault
          ? {
              label: 'Stop opening it first',
              icon: 'x',
              onClick: async () => {
                await api.del(`${D}/views-default`);
                await loadViews();
              },
            }
          : {
              label: 'Open this one first',
              icon: 'pin',
              onClick: async () => {
                await api.post(`${D}/views/${current.id}/default`);
                await loadViews();
                toast('This view opens first from now on');
              },
            },
        {
          label: 'Rename…',
          icon: 'edit',
          onClick: async () => {
            const n = await promptDialog({
              title: 'Rename view',
              label: 'Name',
              initial: current.name,
              minLength: 2,
            });
            if (n) {
              try {
                await api.post(`${D}/views/${current.id}/rename`, { name: n });
                await loadViews();
              } catch (e) {
                toastError(e);
              }
            }
          },
        },
        {
          label: 'Delete',
          icon: 'trash',
          danger: true,
          onClick: async () => {
            if (
              await confirmDialog({
                title: `Delete "${current.name}"?`,
                consequence: 'Only the saved view is removed. No session is affected.',
                confirmLabel: 'Delete view',
                danger: true,
              })
            ) {
              await api.del(`${D}/views/${current.id}`);
              activeView = null;
              await loadViews();
            }
          },
        },
      );
    }
    menu(
      anchor,
      items.length
        ? [...items, ...more]
        : [{ label: 'You have no saved views yet', disabled: true }, ...more],
    );
  }

  /* new red tiles: announced once each, with sound and flash only if the person chose them */
  async function checkAttention() {
    try {
      const a = await api.get(`${D}/attention`, { signal: ctx.signal, quiet: true });
      if (!a.newCritical.length) return;
      const names = a.newCritical.map((t) => t.studentRef).join(', ');
      live.textContent = `New: ${plural(a.newCritical.length, 'session needs', 'sessions need')} you now: ${names}.`;
      mount(
        alertHost,
        banner({
          kind: 'bad',
          title: `${plural(a.newCritical.length, 'session needs', 'sessions need')} you now`,
          body: a.newCritical
            .map((t) => `${t.studentRef}${t.why.length ? ` (${t.why.join(', ')})` : ''}`)
            .join('; '),
          actions: [
            button({
              label: 'Open the first',
              variant: 'primary',
              onClick: () => {
                location.hash = sessionHref(a.newCritical[0].sessionId);
              },
            }),
            button({ label: 'Dismiss', onClick: () => mount(alertHost) }),
          ],
        }),
      );
      if (a.cue.flash) flashScreen();
      if (a.cue.sound) {
        const heard = await playCue();
        if (!heard)
          toast(
            'The browser blocked the sound. Press any key on this page once, then it can play.',
            { kind: 'warn' },
          );
      }
    } catch {
      /* the next poll tries again */
    }
  }

  /* header controls */
  const densityControl = segmented({
    label: 'Tile size',
    value: deskPrefs.get('density'),
    options: [
      { value: 'compact', label: 'Compact' },
      { value: 'comfortable', label: 'Comfortable' },
      { value: 'large', label: 'Large' },
    ],
    onChange: (v) => {
      saveDeskPrefs({ density: v });
      if (lastData) view?.reload();
    },
  });
  const soundControl = switchControl({
    label: 'Sound for new red tiles',
    checked: deskPrefs.get('sound'),
    onChange: async (on) => {
      await saveDeskPrefs({ sound: on });
      if (on && !(await playCue()))
        toast('Press any key on this page to allow sound.', { kind: 'warn' });
    },
  });
  const flashControl = switchControl({
    label: 'Flash for new red tiles',
    checked: deskPrefs.get('flash'),
    onChange: (on) => saveDeskPrefs({ flash: on }),
  });

  const fsBtn = button({
    label: 'Full screen',
    icon: 'maximize',
    onClick: () => toggleFullscreen(),
  });
  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      toast('This browser did not allow full screen.', { kind: 'warn' });
    }
  }
  const onFs = () => {
    fsBtn.setLabel(document.fullscreenElement ? 'Leave full screen' : 'Full screen');
    document.body.classList.toggle('g3-wall', !!document.fullscreenElement);
  };
  document.addEventListener('fullscreenchange', onFs);
  ctx.signal?.addEventListener(
    'abort',
    () => {
      document.removeEventListener('fullscreenchange', onFs);
      document.body.classList.remove('g3-wall', 'g3-popout');
    },
    { once: true },
  );

  const popBtn = button({
    label: 'Open in its own window',
    icon: 'external',
    onClick: () => {
      const w = window.open('#/desk/board-popout', 'g3-board', 'popup=yes,width=1180,height=820');
      if (!w)
        toast('The browser blocked the new window. Allow pop-ups for this site and try again.', {
          kind: 'warn',
        });
    },
  });

  /* keyboard */
  const stopGrid = gridKeys(body);
  const onKey = (ev) => {
    if (ev.target.closest('input, textarea, select') || ev.ctrlKey || ev.metaKey || ev.altKey)
      return;
    if (ev.key === '/') {
      ev.preventDefault();
      filterHost.querySelector('[data-board-search]')?.focus();
    }
    if (ev.key === 'v') {
      ev.preventDefault();
      viewBtn.click();
    }
    if (ev.key === 'f') {
      ev.preventDefault();
      toggleFullscreen();
    }
  };
  document.addEventListener('keydown', onKey);
  ctx.signal?.addEventListener(
    'abort',
    () => {
      stopGrid();
      document.removeEventListener('keydown', onKey);
    },
    { once: true },
  );

  /* start */
  (async () => {
    await loadDeskPrefs({ signal: ctx.signal });
    applyDensity();
    sort = { ...deskPrefs.get('sort') };
    densityControl.setValue(deskPrefs.get('density'));
    await loadViews();
    const def = views.find((v) => v.id === deskPrefs.get('defaultView') || v.isDefault);
    if (def && !popout) setView(def);
    view = withLoading(body, fetchBoard, renderBoard, { signal: ctx.signal, skeletonLines: 3 });
    poll(() => load(), 10000, { signal: ctx.signal, immediate: false });
    poll(checkAttention, 8000, { signal: ctx.signal });
  })();

  const controls = h(
    'div',
    { class: 'cluster g3-board-controls' },
    viewBtn,
    densityControl,
    popout ? null : popBtn,
    fsBtn,
  );
  const toggles = h('div', { class: 'cluster' }, soundControl, flashControl);
  return h(
    'div',
    { class: 'stack stack-4' },
    pageHead({
      title: popout ? 'Live board (own window)' : 'Live board',
      lede: 'Each tile says in words why it is where it is. Arrow keys move between tiles, Enter opens one, / finds a candidate, v opens your views and f toggles full screen.',
      actions: controls,
    }),
    toggles,
    live,
    alertHost,
    filterHost,
    body,
  );
}

route('/desk/board', {
  title: 'Live board',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-201',
  replaces: true,
  nav: { group: 'Live desk', label: 'Live board', icon: 'grid', order: 2 },
  render: (ctx) => boardView(ctx),
});

route('/desk/board-popout', {
  title: 'Live board',
  roles: ['invigilator', 'supervisor'],
  code: 'FE-DSK-246',
  render(ctx) {
    document.body.classList.add('g3-popout');
    return boardView(ctx, { popout: true });
  },
});
